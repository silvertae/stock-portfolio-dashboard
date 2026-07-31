# GCP proxy infrastructure

Terraform `1.15.x`와 Google provider `7.30.0`으로 다음 리소스를 만든다.

- Docker Artifact Registry
- Cloud Run Direct VPC egress용 전용 VPC와 `/26` subnet
- 고정 외부 IP 하나를 사용하는 Cloud Router / Cloud NAT
- Cloud Run 실행 전용 서비스 계정과 secret 단위 `Secret Accessor` 권한
- secret 메타데이터만 관리하는 Secret Manager 리소스
- 공개 `/healthz`와 Firebase ID 토큰으로 보호되는 `/api/*`를 제공하는 Cloud Run 서비스

Terraform은 secret **값** 또는 secret version을 관리하지 않는다. `terraform.tfstate`에 Toss 자격증명이나 Firebase UID가 남지 않도록, 값은 `gcloud secrets versions add`로만 주입한다.

실행 순서는 [../docs/deployment.md](../docs/deployment.md)를 따른다.
