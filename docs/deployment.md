# GCP Cloud Run 배포 절차

이 절차는 Firebase 프로젝트와 같은 GCP 프로젝트에 공개 Cloud Run 프록시를 배포한다. `/healthz`는 인증 없이 확인할 수 있지만, `/api/*`는 Firebase ID 토큰과 설정된 소유자 UID를 모두 요구한다.

Cloud Run은 Direct VPC egress에서 모든 outbound traffic을 전용 VPC로 보내고, Cloud NAT가 예약 IP 하나로 NAT한다. 따라서 Toss Securities에는 Terraform output의 `static_egress_ip`만 등록한다. Cloud Run은 Direct VPC subnet에서 IP를 블록 단위로 예약하므로 `/26` subnet을 사용한다. [Cloud Run Direct VPC egress](https://cloud.google.com/run/docs/configuring/vpc-direct-vpc), [Cloud Run static outbound IP](https://cloud.google.com/run/docs/configuring/static-outbound-ip)

## 1. 사전 준비

- Firebase와 동일한 GCP 프로젝트에서 결제 계정을 연결한다.
- [Terraform 1.15.8](https://developer.hashicorp.com/terraform/install)를 설치한다.
- Google Cloud CLI에서 배포할 사용자로 로그인하고 프로젝트를 선택한다.

  ```bash
  gcloud auth login
  gcloud config set project <GCP_PROJECT_ID>
  ```

- 해당 계정에는 API 활성화, Artifact Registry, Cloud Run, VPC/Cloud NAT, Secret Manager, IAM 서비스 계정·정책을 관리할 권한이 필요하다.
- Toss에서 `client_id`, `client_secret`을 발급한다. 값은 채팅, Git, `terraform.tfvars`, Terraform state에 넣지 않는다.

## 2. Terraform bootstrap

```bash
cp infra/terraform.tfvars.example infra/terraform.tfvars
```

`infra/terraform.tfvars`에 다음만 입력한다.

- `project_id`: Firebase 프로젝트 ID
- `allowed_origins`: 최종 Vercel URL의 origin과 로컬 검증용 `http://localhost:5173`을 넣는다. 로컬 검증을 끝낸 뒤에는 `localhost`를 제거한다. 아직 Vercel URL이 없으면 배포를 진행하지 않는다.
- `image`: 임시 image 주소로 두고, image push 이후 실제 tag 또는 digest로 교체한다.

초기에는 Artifact Registry, 실행 서비스 계정, secret 컨테이너만 만든다. `-target`은 bootstrap에만 쓰고 이후에는 절대 사용하지 않는다.

```bash
terraform -chdir=infra init
terraform -chdir=infra apply \
  -target=google_artifact_registry_repository.proxy \
  -target=google_secret_manager_secret.proxy \
  -target=google_service_account.proxy
```

## 3. secret 값을 Terraform 밖에서 주입

다음 명령은 stdin을 사용하므로 secret 값이 쉘 history나 Terraform state에 기록되지 않는다.

```bash
printf %s "<Firebase UID>" | gcloud secrets versions add stock-portfolio-owner-uid --data-file=-
printf %s "<Toss client_id>" | gcloud secrets versions add stock-portfolio-toss-client-id --data-file=-
printf %s "<Toss client_secret>" | gcloud secrets versions add stock-portfolio-toss-client-secret --data-file=-
```

## 4. container build / push

Artifact Registry 인증을 설정하고, immutable tag로 이미지를 push한다. 아래 `<TAG>`에는 Git commit SHA처럼 재현 가능한 값을 사용한다.

```bash
gcloud auth configure-docker asia-northeast3-docker.pkg.dev
docker build -t asia-northeast3-docker.pkg.dev/<GCP_PROJECT_ID>/stock-portfolio/proxy:<TAG> .
docker push asia-northeast3-docker.pkg.dev/<GCP_PROJECT_ID>/stock-portfolio/proxy:<TAG>
```

`infra/terraform.tfvars`의 `image`를 동일한 주소로 바꾼다. 태그 대신 image digest를 넣으면 더 강하게 고정할 수 있다.

## 5. 전체 plan 검토와 apply

```bash
terraform -chdir=infra plan -out=tfplan
terraform -chdir=infra show tfplan
terraform -chdir=infra apply tfplan
```

`plan`에서 예상하지 못한 replace/delete가 있으면 apply하지 않는다. Cloud Run 서비스는 `deletion_protection = true`로 설정되어 있어 Terraform destroy나 교체 전에 명시적 검토가 필요하다.

## 6. Toss 허용 IP 등록과 검증

```bash
terraform -chdir=infra output static_egress_ip
terraform -chdir=infra output -raw cloud_run_service_url
```

첫 output의 IP를 Toss Securities 콘솔의 허용 IP에 등록한다. 이후 다음을 확인한다.

```bash
curl -i "$(terraform -chdir=infra output -raw cloud_run_service_url)/healthz"
curl -i "$(terraform -chdir=infra output -raw cloud_run_service_url)/api/stocks?symbols=005930"
```

첫 응답은 `200`, 두 번째 응답은 token 없이 `401`이어야 한다. Toss 허용 IP 반영 후 실제 로그인한 브라우저에서 Firebase ID token을 보낸 API 요청으로 삼성전자와 Apple 조회를 확인한다.

## 7. web 연결

로컬 end-to-end 확인에는 `web/.env.local`의 값을 Cloud Run URL로 바꾼다.

```env
VITE_PROXY_BASE_URL=https://<CLOUD_RUN_HOST>
```

Vite를 재시작한 뒤 로그인하고 종목 조회 기능이 추가되는 Task 7~10에서 실제 요청을 확인한다. 프로덕션에서는 같은 값을 Vercel 환경변수에 넣고, Firebase Authentication Authorized domains에 Vercel 도메인을 추가한다.

## 운영 메모

- Toss OAuth token cache와 rate limiter는 Cloud Run 인스턴스 메모리에 있다. `max_instance_count = 1`로 고정했지만 새 revision 배포나 인스턴스 재기동 때는 cache가 사라진다.
- upstream이 401을 반환하면 클라이언트는 cache를 폐기하고 한 번만 token을 재발급·재시도한다. 배포 전환 중의 짧은 401은 이 복구에 의존한다.
- Cloud Run startup probe는 `/healthz`를 확인한다. 첫 Toss 호출은 cold start와 upstream 연결 지연을 고려해 이미 구현된 timeout/retry budget 안에서 처리한다.
- 공개 Cloud Run URL은 네트워크 접근만 공개한다. 민감한 market API는 애플리케이션의 Firebase ID token 검증, verified email, 고정 owner UID 검사를 통과해야 한다.
