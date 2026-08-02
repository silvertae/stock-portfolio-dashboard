# 주식 포트폴리오 대시보드 - 구현 계획

## 1. 문제 정의

혼자 쓰는 주식 포트폴리오 대시보드를 만든다. 국내·미국 종목을 검색해 와치리스트에 담고,
종목별 캔들 차트를 1D/1M/1Y로 보고, 목표 비중을 조절해 도넛 차트로 포트폴리오를 설계한다.
데이터는 토스증권 Open API에서 가져온다.

**범위 제외**: 실제 주문 실행, 다중 사용자, 실시간 스트리밍(API가 REST 전용)

## 2. 확정된 기술 결정

| 항목        | 결정                                                                         |
| ----------- | ---------------------------------------------------------------------------- |
| 프론트      | Vite + React + TypeScript, Vercel 배포                                       |
| 백엔드      | Node + TypeScript, Hono, Cloud Run 컨테이너                                  |
| 데이터 소스 | 시세·종목 검증은 토스증권 Open API, 검색 후보는 KRX/NASDAQ Trader            |
| 고정 IP     | Direct VPC egress + Cloud NAT(수동 모드, 예약 IP 1개)                        |
| 인증        | Firebase Auth Google 로그인, ID 토큰을 프론트·프록시가 공유                  |
| 저장소      | Firestore (와치리스트, 목표 비중)                                            |
| 종목 검색   | 자체 심볼 마스터 정적 JSON + 프론트 자동완성                                 |
| 포트폴리오  | 목표 비중 플래너 우선, 실보유 연동은 후속                                    |
| 차트        | 1D = 1분봉, 1M / 1Y = 일봉 / `lightweight-charts` + `recharts`               |
| 타입        | 토스 OpenAPI JSON에서 `openapi-typescript`로 생성                            |
| 화면 기준   | Figma `Stock Portfolio`의 1280px 데스크톱 프레임, 기능 범위는 본 계획이 우선 |

### 결정 배경

- **백엔드가 필요한 이유**: 토스 API는 `client_secret`으로 토큰을 발급받고, 브라우저 origin에
  CORS를 열어주지 않는다. 키 노출과 CORS 두 가지 때문에 프록시가 필수다.
- **Vercel Serverless를 프록시로 쓸 수 없는 이유**: 토스는 허용 IP 등록을 요구하는데
  Vercel 함수는 outbound IP가 고정이 아니다. 고정 IP는 Static IPs(프로젝트당 월 $100) 또는
  Secure Compute(Enterprise)에서만 제공된다.
- **Node + TypeScript를 고른 이유**: `packages/shared`로 프론트와 도메인 타입을 공유해
  응답 형태 변경을 컴파일 타임에 잡는다. 패키지 설치·스크립트 실행은 Bun으로 통일하고,
  테스트·정적 검증은 Vitest와 ESLint를 사용한다. Cloud Run 프록시의 프로덕션 런타임은 Node로 유지한다.
- **Hono를 고른 이유**: 의존성이 얇고 Web 표준 API 기반이라 런타임 이식성이 있다.
  단, Direct VPC egress + Cloud NAT의 네트워크 준비가 콜드스타트의 지배 요인이 될 수 있으므로
  애플리케이션 시작 속도만으로 전체 첫 요청 지연을 낙관하지 않는다.

## 3. 토스증권 Open API 조사 결과

Base URL `https://openapi.tossinvest.com`, OAuth 2.0 Client Credentials, REST 전용.

### 설계에 영향을 주는 제약

- **허용 IP 필수** — 미등록 IP는 403. 로컬 프론트까지 모든 Toss 실호출을 배포된 프록시로
  보내면 Cloud NAT 고정 IP 하나로 개발·운영을 함께 커버할 수 있다.
- **캔들은 `1m` / `1d` 뿐, 요청당 최대 200봉** — 주봉·월봉 없음. `before` / `nextBefore`로
  페이지네이션. `adjusted` 기본값은 `true`(수정주가).
- **종목명 검색 엔드포인트 없음** — `/api/v1/stocks?symbols=` 는 심볼을 알아야 조회된다.
- **Rate limit** — `MARKET_DATA` 10 TPS, `MARKET_DATA_CHART` 5 TPS, `STOCK` 5 TPS,
  `MARKET_INFO` 3 TPS, `ACCOUNT` 1 TPS, `AUTH` 5 TPS.
  이 값은 기본 설정값으로 취급하고, 실제 한도는 응답의 `X-RateLimit-*` 헤더로 확인한다.
  429 시 `Retry-After` 준수 + 지수 백오프 + jitter를 적용한다.
- **액세스 토큰은 클라이언트당 동시에 1개만 유효** — 재발급 시 이전 토큰은 즉시 무효화된다.
  인스턴스 내부 갱신은 single-flight로 직렬화하고, upstream 401은 토큰을 폐기한 뒤 한 번만 재시도한다.
  Cloud Run 다중 인스턴스·리비전 간 토큰 경쟁은 별도 대응이 필요한 배포 제약이다.
- **키 권한이 넓다** — 같은 자격증명으로 주문·조건주문까지 가능하다.
- **통화 혼재** — 미국 종목은 USD. 비중 계산 전에 `/api/v1/exchange-rate`로 KRW 환산이 필요하다.
- **계좌 계열은 헤더 추가** — `X-Tossinvest-Account: {accountSeq}` 필요.
- **Canonical OpenAPI JSON 공개** — 2026-07-30 현재 OpenAPI `3.1.0`, API 버전 `1.2.5`.
  문서 설명보다 JSON 자체를 source of truth로 삼아 타입 생성에 활용한다.

### 차트 구간 매핑

| 탭  | interval | 범위 정의                 | 수집 전략                                         |
| --- | -------- | ------------------------- | ------------------------------------------------- |
| 1D  | `1m`     | 가장 최근 거래 세션       | 세션 시작 전 봉이 나올 때까지 페이지 조회 후 필터 |
| 1M  | `1d`     | 조회 시점 기준 달력 1개월 | cutoff 이전 봉이 나올 때까지 조회 후 필터         |
| 1Y  | `1d`     | 조회 시점 기준 달력 1년   | cutoff 이전 봉이 나올 때까지 조회 후 필터         |

고정 봉 수로 범위를 대신하지 않는다. 휴장·조기 폐장·장중 조회와 국내/미국 시장 차이를 처리하기 위해
종목의 시장 정보와 `/api/v1/market-calendar/{country}`를 사용한다. 페이지 요청에는 직전 응답의
`nextBefore`를 그대로 전달하고, 서버에서 정렬·중복 제거·범위 필터를 수행한다.

### 참고 문서

- 가이드: https://developers.tossinvest.com/docs
- LLM 안내: https://developers.tossinvest.com/llms.txt
- 개요: https://openapi.tossinvest.com/openapi-docs/overview.md
- OpenAPI JSON: https://openapi.tossinvest.com/openapi-docs/latest/openapi.json

## 4. 아키텍처

```mermaid
graph LR
  subgraph Vercel
    W["React SPA<br/>Vite + TS"]
  end
  subgraph GCP["GCP 프로젝트"]
    CR["Cloud Run<br/>프록시 (Hono)"]
    NAT["Cloud NAT<br/>예약 고정 IP"]
    FS[("Firestore<br/>watchlist / targets")]
    SM["Secret Manager<br/>client_id / secret"]
    FA["Firebase Auth"]
  end
  T["토스증권 Open API"]

  W -->|"ID 토큰 + 조회 요청"| CR
  W -->|"Google 로그인"| FA
  W -->|"보안 규칙: OWNER_UID 일치"| FS
  CR -->|"ID 토큰 + OWNER_UID 검증"| FA
  CR --> SM
  CR -->|"Direct VPC egress"| NAT
  NAT -->|"허용 IP로 등록된 단일 IP"| T
```

시세·종목 데이터는 프록시를 통해서만 흐르고, 사용자 상태는 프론트가 Firestore와 직접 주고받는다.
프록시는 영속 상태를 갖지 않으며 토큰·레이트리미터·응답 캐시는 인스턴스 메모리에만 둔다.
따라서 캐시 유실은 정상 동작으로 보고 정확성에 영향을 주지 않게 구현한다.

Firebase 프로젝트는 GCP 프로젝트와 동일하므로, Google 로그인으로 받은 ID 토큰 하나를
Firestore 보안 규칙과 프록시 검증에 함께 사용한다. 단순히 로그인 여부나 이메일만 확인하지 않고,
프록시와 Firestore 규칙 모두 고정된 `OWNER_UID`와 일치할 때만 접근을 허용한다.

### 프록시 내부 파이프라인

```mermaid
graph TD
  A["요청 수신"] --> B["Firebase ID 토큰 검증<br/>+ OWNER_UID 일치"]
  B --> C["명시적 Hono 라우트<br/>Zod 입력 검증"]
  C --> D{"응답 캐시 히트?"}
  D -->|"hit"| E["캐시 반환"]
  D -->|"miss"| F["API 그룹별 토큰버킷<br/>레이트 리미터"]
  F --> G["single-flight 액세스 토큰<br/>만료 전 갱신"]
  G --> H["timeout이 있는 GET 요청"]
  H --> I{"401 / 429 / 5xx?"}
  I -->|"401"| L["토큰 폐기 후<br/>정확히 1회 재시도"]
  L --> H
  I -->|"429 / 5xx"| J["Retry-After + 제한된 백오프"]
  J --> H
  I -->|"no"| K["에러 envelope 정규화 후 반환"]
```

재시도는 멱등인 GET 요청에만 적용하고 최대 횟수와 전체 시간 예산을 둔다. 캐시 TTL은 데이터 성질에
맞춘다. 종료된 일봉은 길게(수 시간), 당일 봉과 현재가는 짧게(수십 초), 심볼 기본정보는 하루 단위로
하되 메모리 캐시이므로 인스턴스 재시작 시 사라져도 정상이다.

### 노출 경로

초기: `/api/prices`, `/api/candles`, `/api/stocks`, `/api/exchange-rate`, `/api/market-calendar/:country`
후속: `/api/holdings`, `/api/accounts`

각 경로는 별도의 Hono 핸들러로 구현한다. 클라이언트가 보낸 upstream 경로·헤더를 그대로 전달하는
범용 프록시는 만들지 않으며, 허용한 query만 검증한 뒤 토스 요청을 새로 구성한다.
주문·조건주문 경로는 애플리케이션 코드에 정의하지 않는다.

### 데이터 모델 (Firestore)

```
users/{uid}
  ├─ watchlist/{symbol}
  │    { symbol, name, market, currency, sortOrder, addedAt, updatedAt }
  └─ portfolio/current
       { totalBudgetKrw, allocations: [{ symbol, weightBps }], updatedAt }
```

비중은 부동소수점 퍼센트가 아니라 basis point 정수(`10000 = 100%`)로 저장한다.
`allocations` 합계는 `10000` 이하만 허용하고, 남는 몫은 도넛에서 '미배분(현금)' 조각으로 보여준다.
슬라이더 하나를 움직일 때 다른 값이 따라 흔들리는 UX를 피하려는 선택이다. 배열을 사용하는 이유는
`BRK.B` 같은 심볼을 Firestore map field path로 사용할 때 생기는 충돌을 피하기 위해서다.

Firestore 규칙은 `OWNER_UID` 일치, 허용 필드, 기본 타입과 크기 제한을 검사한다. 동적 배열 내부의
세부 비즈니스 검증은 프론트의 공유 Zod 스키마로 수행하며, 오직 소유자만 쓸 수 있다는 전제에서
서버 컴포넌트를 추가하지 않는다.

### 심볼 마스터 데이터 소스

- 국내: KRX 정보데이터시스템 상장종목 목록
- 미국: NASDAQ Trader 심볼 디렉터리(`nasdaqlisted.txt`, `otherlisted.txt`)
- 개발 시 `bun run update:symbols`로 `{symbol, name, market, currency}` 정적 JSON을 생성해 커밋
- Vercel 빌드는 외부 데이터 소스에 의존하지 않고 커밋된 JSON을 번들
- 토스 미지원 종목이 섞일 수 있으니 추가 확정 시 `/api/stocks`로 실존 검증

### 디렉터리 구조

```
~/Dev/stock-portfolio-dashboard/
├─ package.json                # Bun workspaces, dev, lint, typecheck, test, build, verify
├─ bun.lock                    # 정확한 의존성 버전 (커밋)
├─ tsconfig.base.json
├─ .gitignore                  # .env, dist, node_modules
├─ .env.example                # 키 이름만 커밋, 실제 값은 금지
├─ firebase.json
├─ firestore.rules
├─ firestore.indexes.json
├─ docs/                       # 비밀을 제외한 결정·운영·정리 절차
├─ infra/                      # Terraform: VPC, NAT, Cloud Run, IAM
├─ scripts/                    # 스펙/심볼 갱신, 배포·검증 보조
├─ packages/shared/
│  ├─ openapi/toss.json        # 검증한 canonical spec snapshot (커밋)
│  ├─ src/generated/toss.ts    # openapi-typescript 생성물 (커밋)
│  ├─ src/schemas/             # 실제 쓰는 필드만 좁힌 zod 스키마
│  └─ src/types/               # Candle, StockInfo, Price 도메인 타입
├─ proxy/
│  ├─ src/index.ts             # Hono 앱, /healthz
│  ├─ src/toss/                # 토큰, 레이트리밋, 재시도, 에러 매핑
│  └─ src/routes/
└─ web/
   ├─ public/data/symbols.json # 갱신 스크립트 산출물 (커밋)
   ├─ src/styles/tokens.css    # Figma raw 값을 semantic token으로 중앙화
   └─ src/
```

### Figma 디자인 핸드오프

- 파일: [Stock Portfolio](https://www.figma.com/design/Rq927dMpaivUxVd0MP0srF/Stock-Portfolio?node-id=1-2)
- 기준 노드: `1:2` — `포트폴리오 대시보드 (Binance Style)`
- 확인일: 2026-07-30
- 자연 크기: 1280 × 1024, 고정 sidebar 256px, top navigation 64px, content 폭 976px
- 현재 파일에는 로컬 component/component set, variable collection, paint/text/effect style이 없다.
  따라서 화면의 raw 값을 그대로 흩뿌리지 않고 앱 코드의 semantic token으로 먼저 추출한다.

Figma는 **시각적 기준**이고 이 문서는 **기능·데이터·보안 범위의 기준**이다. 둘이 충돌하면
이 문서의 MVP 범위가 우선하며, Figma의 암호화폐·주문 문구는 아래처럼 주식 포트폴리오 기능으로 치환한다.

| Figma 영역                                       | MVP에서의 해석                                             | 연결 태스크 |
| ------------------------------------------------ | ---------------------------------------------------------- | ----------- |
| Top navigation 검색창                            | 국내·미국 종목 자동완성과 watchlist 추가 진입점            | Task 7      |
| Avatar / Logout                                  | Firebase 소유자 상태와 로그아웃                            | Task 5      |
| Desktop sidebar                                  | Dashboard, Chart, Planner, Watchlist 섹션 내비게이션       | Task 5, 11  |
| Total Asset Value + line chart                   | 선택 종목 정보와 캔들 차트; 탭은 1D/1M/1Y만 유지           | Task 9      |
| Allocation donut                                 | 목표 비중과 미배분 현금 도넛                               | Task 10     |
| Top Gainers                                      | 사용자 watchlist 요약; 전체 시장 랭킹 기능은 추가하지 않음 | Task 8      |
| Recent Activity table                            | 종목별 현재가·목표 비중·배분금액·예상 주수 편집표          | Task 10     |
| Deposit / Withdraw / Trade Now / Markets / Trade | 제거; 별도 시장·주문·입출금 화면은 범위 밖                 | 해당 없음   |
| 암호화폐 로고                                    | 회사 로고 API가 없으므로 ticker/종목명 기반 텍스트 badge   | Task 7, 8   |

#### 코드 디자인 토큰 초안

Figma에서 관측한 값을 semantic 역할로 정리한 초기값이다. 구현 시 대비와 실제 렌더링을 확인한 뒤
토큰 파일 한 곳에서만 조정한다.

| 역할                         | 초기값                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------- |
| canvas                       | `#0B0E11`                                                                       |
| top navigation               | `#111417`                                                                       |
| surface/card                 | `#1E2329`                                                                       |
| border/subtle surface        | `#2B3139`                                                                       |
| primary/accent               | `#FCD535` / 강조 텍스트 `#F0B90B`                                               |
| text primary                 | `#EAECEF`                                                                       |
| text muted                   | `#707A8A`                                                                       |
| positive / negative          | `#0ECB81` / `#FFB4AB`                                                           |
| card radius / control radius | `12px` / `8px`                                                                  |
| spacing scale                | `4, 8, 12, 16, 24px` 중심                                                       |
| typography                   | Hanken Grotesk(일반 UI), IBM Plex Sans(숫자); 배포 가능한 font source 확인 필요 |

상승·하락, 성공·실패는 색상만으로 전달하지 않고 부호·아이콘·텍스트를 함께 쓴다.

#### 반응형 파생 규칙

Figma에는 데스크톱 프레임만 있으므로 모바일을 임의 축소하지 않고 다음 규칙으로 파생한다.

- `>= 1200px`: 256px sidebar + 12-column bento grid를 기준 프레임과 동일하게 사용한다.
- `768px ~ 1199px`: sidebar를 drawer로 접고, chart와 donut을 위아래로 배치하며 표는 가로 스크롤을 허용한다.
- `< 768px`: 단일 column, compact top bar, 섹션 anchor/drawer navigation, 표의 핵심 열 우선 또는 card row 표현을 사용한다.
- 차트 최소 높이, touch target 44px, focus ring, 긴 한글/영문 종목명 말줄임과 전체 이름 접근 경로를 검증한다.

## 5. 실행 원칙

- 태스크는 아래 선행 관계를 지키고, 각 태스크를 독립적으로 검토 가능한 변경 단위로 완료한다.
- 모든 변경은 요청 범위에 필요한 파일만 건드린다. 인접 코드의 임의 리팩터링은 하지 않는다.
- 의존성은 정확한 버전으로 선언하고 `bun.lock`, Node 버전, Bun 버전을 커밋한다.
- 비밀값은 `.env`, Git, 테스트 fixture, Terraform state에 넣지 않는다. `.env.example`에는 키 이름만 둔다.
- 외부 응답은 생성 타입만 신뢰하지 않고, 실제 사용하는 경계에서 Zod로 런타임 검증한다.
- 금액·가격·환율은 API 경계에서 decimal string을 유지하고 계산 시 명시적으로 변환한다.
- 각 태스크의 `완료 조건`을 모두 만족하기 전에는 완료로 표시하지 않는다.
- 공통 로컬 검증 명령은 `bun run verify` 하나로 묶으며 다음을 순서대로 실행한다.
  `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`.

### 선행 관계

```mermaid
graph LR
  T0["Task 0<br/>사전 검증"] --> T1["Task 1<br/>워크스페이스"]
  T1 --> T2["Task 2<br/>API 계약"]
  T2 --> T3["Task 3<br/>Toss 클라이언트"]
  T3 --> T4["Task 4<br/>명시적 프록시"]
  T1 --> T5["Task 5<br/>Firebase 셸"]
  T4 --> T6["Task 6<br/>GCP 배포"]
  T5 --> T6
  T6 --> T7["Task 7<br/>심볼 검색"]
  T5 --> T8["Task 8<br/>와치리스트"]
  T7 --> T8
  T4 --> T9["Task 9<br/>캔들 차트"]
  T8 --> T9
  T4 --> T10["Task 10<br/>플래너"]
  T8 --> T10
  T9 --> T11["Task 11<br/>통합 배포"]
  T10 --> T11
```

## 6. 실행 체크리스트

### Task 0: 외부 전제 검증과 결정 기록

코드를 만들기 전에 외부 계정과 비용 발생 조건을 확인한다. 비밀값 자체는 문서나 채팅에 기록하지 않는다.

- [ ] 토스 WTS에서 `client_id` / `client_secret`을 발급한다.
- [ ] 토스 허용 IP 등록 가능 개수와 현재 개발 IP 등록 가능 여부를 확인한다.
- [ ] GCP/Firebase 프로젝트 ID와 Cloud Run 리전을 확정한다.
- [x] Firebase Authentication의 Google 공급자를 활성화한다.
- [ ] Vercel 프로젝트와 사용할 프로덕션 도메인을 확정한다.
- [ ] 제품명과 UI 기본 언어(한국어/영어), 숫자·통화 표시 locale을 확정한다.
- [ ] KRX/NASDAQ Trader 원본을 자동 또는 수동으로 내려받을 수 있는지 확인한다.
- [ ] GCP 예산 알림 금액을 정하고 결제 계정에 예산 알림을 만든다.
- [x] Figma 파일과 기준 프레임 `1:2`를 읽고 구현 범위와 충돌하는 요소를 식별한다.
- [x] Figma 영역을 MVP 태스크에 매핑하고 desktop-only 디자인의 반응형 파생 규칙을 정한다.
- [ ] 위 결정 중 비밀이 아닌 값만 `docs/decisions.md`에 기록할 준비를 한다.

**완료 조건**

- [ ] 이후 태스크를 막는 계정·권한·데이터 소스 미확인 항목이 없다.
- [ ] 개발 IP를 등록할 수 없으면 로컬 Toss 실호출은 생략하고 Task 6의 Cloud Run 경유만 사용한다고 기록한다.

### Task 1: 저장소와 Bun 워크스페이스 부트스트랩

`web/`, `proxy/`, `packages/shared/`를 최소 구성으로 만든다. 생성 타입과 실제 기능은 아직 넣지 않는다.

- [x] Git 저장소와 `.gitignore`를 구성한다.
- [x] Node와 Bun 버전, `packageManager`, workspace를 고정한다.
- [x] Vite + React + TypeScript 웹 앱을 만든다.
- [x] Node + TypeScript + Hono 프록시와 공개 `/healthz`를 만든다.
- [x] 공유 패키지의 export 경계와 TypeScript project reference를 설정한다.
- [x] Vitest, Testing Library, ESLint, Prettier를 공통 스크립트로 연결한다.
- [x] 실제 값이 없는 `.env.example`과 환경변수 검증 진입점을 만든다.
- [x] `dev`, `lint`, `typecheck`, `test`, `build`, `verify` 스크립트를 만든다.

**테스트**

- [x] 공유 패키지를 web/proxy 양쪽에서 import할 수 있다.
- [x] `/healthz`가 `200`과 안정된 응답 스키마를 반환한다.

**완료 조건**

- [x] `bun run dev`에서 빈 React 화면과 프록시가 동시에 실행된다.
- [x] `bun ci` 상당의 frozen lockfile 설치 후 `bun run verify`가 통과한다.

### Task 2: Toss OpenAPI 스냅샷과 도메인 계약

canonical JSON과 앱의 도메인 DTO 사이에 명시적인 경계를 만든다.

- [x] `bun run update:toss-spec`이 canonical JSON을 내려받아 버전과 형식을 검증한다.
- [x] 검증한 `packages/shared/openapi/toss.json`과 버전·해시 메타데이터를 커밋한다.
- [x] `bun run gen:toss-types`는 네트워크가 아닌 커밋된 스냅샷에서 타입을 생성한다.
- [x] `StockInfo`, `Price`, `Candle`, `ExchangeRate`, `MarketCalendar`, 공통 에러 DTO를 정의한다.
- [x] Toss decimal 필드는 경계에서 string으로 유지한다.
- [x] 실제 사용하는 필드만 좁힌 Zod 응답 스키마와 프록시 요청 스키마를 정의한다.
- [x] spec 갱신 시 생성물 diff를 검토하는 절차를 문서화한다.

**테스트**

- [x] 정상 fixture 파싱이 성공한다.
- [x] 필수 필드 누락, 잘못된 decimal, 알 수 없는 interval 파싱이 실패한다.
- [x] 알려지지 않은 미래 enum 값에 대한 정책이 테스트로 고정되어 있다.

**완료 조건**

- [x] spec 스냅샷에서 생성 타입까지 오프라인 재생성이 가능하다.
- [x] `bun run verify`가 통과한다.

### Task 3: Toss API 클라이언트 코어

이 태스크는 HTTP 라우트와 분리된 순수 클라이언트 계층만 구현한다.

- [x] OAuth 토큰 발급과 만료 60초 전 선제 갱신을 구현한다.
- [x] 같은 인스턴스의 동시 토큰 갱신을 single-flight로 합친다.
- [x] upstream 401 시 캐시를 폐기하고 정확히 한 번만 재발급·재시도한다.
- [x] API 그룹별 인메모리 토큰버킷을 구현하고 실제 rate-limit 헤더를 관측한다.
- [x] 모든 upstream fetch에 timeout과 `AbortSignal`을 적용한다.
- [x] GET의 429/5xx/일시적 네트워크 오류만 제한된 횟수로 재시도한다.
- [x] `Retry-After`, 지수 백오프, jitter, 전체 시간 예산을 적용한다.
- [x] Toss 에러 envelope와 `X-Request-Id`를 내부 오류로 보존한다.
- [x] 로그에서 토큰, secret, Authorization 헤더를 항상 마스킹한다.

**테스트**

- [x] 토큰 재사용, 선제 갱신, 동시 갱신 병합이 fake timer로 검증된다.
- [x] 401은 한 번만 복구하고 반복 401은 그대로 실패한다.
- [x] 429의 `Retry-After`, 5xx 백오프, timeout, 최대 시도 횟수가 검증된다.
- [x] 비멱등 요청은 재시도할 수 없는 구조임이 검증된다.

**완료 조건**

- [x] mock 기반 테스트가 네트워크 없이 결정적으로 통과한다.
- [ ] Task 0에서 개발 IP를 허용했다면 삼성전자·애플 기본정보 실호출 smoke test도 통과한다.
      현재는 Task 0의 개발 IP 허용과 자격 증명이 미확정이므로 실행 대상이 아니다.

### Task 4: 명시적 프록시 API와 인증 경계

범용 reverse proxy 없이 앱이 필요한 조회 라우트만 구현한다.

- [x] `firebase-admin`으로 ID 토큰을 검증한다.
- [x] `email_verified`와 고정 `OWNER_UID` 일치를 요구한다.
- [x] `/api/stocks`, `/api/prices`, `/api/exchange-rate`를 명시적으로 구현한다.
- [x] 클라이언트 입력을 Zod로 검증하고 허용한 query만 upstream 요청에 사용한다.
- [x] 최대 200개 symbol, 허용 문자, 중복 제거, 정규화를 검증한다.
- [x] 안정된 내부 에러 envelope와 HTTP 상태 매핑을 정의한다.
- [x] exact origin 목록 기반 CORS를 적용한다. localhost와 프로덕션 origin만 기본 허용한다.
- [x] 기본정보 24시간, 가격 수십 초, 환율 60초 수준의 bounded 인메모리 캐시를 적용한다.
- [x] 인증 전용 미들웨어와 공개 `/healthz`의 경계를 분리한다.

**테스트**

- [x] 토큰 없음/위조 토큰은 401, 다른 UID는 403이다.
- [x] 잘못된 symbol/query는 upstream 호출 없이 400이다.
- [x] 정의하지 않은 주문·조건주문·임의 경로는 404이며 upstream 호출이 없다.
- [x] 캐시 hit에서는 upstream 호출과 rate-limit 토큰 소비가 없다.
- [x] 허용하지 않은 origin에는 CORS 응답 헤더가 없다.

**완료 조건**

- [x] 인증·입력·upstream·응답 DTO 경계가 각각 독립 테스트로 검증된다.
- [x] `bun run verify`가 통과한다.

### Task 5: Firebase 로그인 셸과 Firestore 보안 규칙

Toss 실호출과 무관하게 로그인과 사용자 데이터 보안 경계를 먼저 완성한다.

- [x] Firebase Auth Google 로그인/로그아웃 상태를 React에 연결한다.
- [x] 첫 소유자 로그인 후 Firebase UID를 확인하고 `OWNER_UID`를 확정한다.
- [x] TanStack Query와 프록시 API 클라이언트 셸을 구성한다.
- [x] Figma에서 추출한 색상·간격·radius·타이포를 semantic CSS token으로 중앙화한다.
- [x] Hanken Grotesk와 IBM Plex Sans의 배포 가능한 source와 weight를 확인하고 전역 폰트를 설정한다.
- [x] desktop top navigation, sidebar, content canvas를 재사용 가능한 layout component로 구현한다.
- [x] tablet/mobile에서는 sidebar drawer와 compact top bar로 전환한다.
- [x] Figma의 주문·입출금·지원 메뉴는 렌더링하지 않는다.
- [x] `Architect`는 `Portfolio Planner`, `Chart Analysis`는 `Chart`처럼 실제 MVP 용어로 바꾼다.
- [x] 프록시 요청에 최신 Firebase ID 토큰을 자동 첨부한다.
- [x] 앱 인증 401은 로그인 만료 상태로 변환하고 upstream 오류와 구분한다.
- [x] Firestore 규칙이 `request.auth.uid == "<OWNER_UID>" && request.auth.uid == uid`를 요구하게 한다.
- [x] watchlist/portfolio 문서의 허용 필드, 타입, 기본 크기 제한을 규칙에 넣는다.
- [x] Firebase Emulator Suite에서 규칙 테스트를 구성한다.

**테스트**

- [x] 로그인/로그아웃/토큰 갱신 상태 전환이 렌더 테스트로 검증된다.
- [x] 소유자는 읽기·쓰기가 가능하고 타 UID와 비로그인 사용자는 거부된다.
- [x] 허용하지 않은 필드와 잘못된 문서 타입은 거부된다.

**완료 조건**

- [x] 로컬에서 소유자 로그인과 보호 화면 진입이 동작한다.
- [x] Firestore 규칙 테스트와 `bun run verify`가 통과한다.

### Task 6: Terraform 기반 GCP 배포와 고정 IP

프록시의 첫 실제 vertical slice를 고정 IP 경로로 배포한다.

- [x] Terraform으로 Artifact Registry, VPC, 서브넷, Cloud Router, 예약 IP, Cloud NAT를 정의한다.
- [x] Cloud Run 전용 서비스 계정과 최소 IAM 권한을 정의한다.
- [x] Secret Manager secret 리소스만 Terraform으로 만들고 secret 값은 state 밖에서 주입한다.
- [x] Cloud Run에 Direct VPC egress `all-traffic`과 수동 NAT IP를 연결한다.
- [x] 서비스 레벨 `max-instances=1`, `min-instances=0`과 합리적인 request timeout을 설정한다.
- [x] 토큰 캐시가 다중 인스턴스에 안전하지 않으며 배포 중 일시적 401 복구에 의존함을 운영 문서에 기록한다.
- [x] 네트워크 준비 지연을 고려한 startup/readiness 또는 첫 호출 재시도 전략을 적용한다.
- [ ] 확보한 예약 IP를 토스 허용 IP에 등록한다.
- [x] Cloud Run URL은 공개하되 모든 `/api/*` 데이터 경로를 Firebase 인증으로 보호한다.

**검증**

- [ ] 컨테이너에서 확인한 외부 IP가 Terraform의 예약 IP와 일치한다.
- [ ] 인증 없는 `/healthz`는 200, 인증 없는 `/api/stocks`는 401이다.
- [ ] 소유자 ID 토큰으로 삼성전자·애플 기본정보와 가격 조회가 성공한다.
- [ ] `terraform plan`에 의도하지 않은 교체·삭제가 없다.

**완료 조건**

- [ ] 새 환경에서 문서대로 인프라를 재현할 수 있다.
- [ ] 배포 URL을 로컬 Vite proxy가 사용하고 로컬에서 end-to-end 조회가 된다.

### Task 7: 심볼 마스터와 검색 자동완성

외부 원본 갱신과 사용자 검색을 분리해 Vercel 빌드가 외부 사이트 가용성에 의존하지 않게 한다.

- [x] KRX와 NASDAQ Trader 원본 다운로드·파싱 스크립트를 구현한다.
- [x] 테스트 종목, 잘못된 행, 중복 symbol과 지원하지 않는 시장을 명시적으로 필터링한다.
- [x] `{symbol, name, englishName?, market, currency}` 최소 JSON과 갱신일을 생성한다.
- [x] 생성 결과를 정렬해 같은 입력에서 byte-stable한 산출물이 나오게 한다.
- [x] 한글명, 영문명, ticker 접두어, 대소문자, 초성 검색을 구현한다.
- [x] 정확한 ticker와 ticker prefix를 일반 부분 일치보다 우선한다.
- [x] desktop 검색은 Figma top navigation 검색창에, mobile 검색은 compact top bar/drawer에 배치한다.
- [x] 회사 로고 대신 ticker/종목명 기반 접근 가능한 텍스트 badge를 사용한다.
- [x] 후보 선택 시 `/api/stocks`로 Toss 지원 여부와 최신 이름을 검증한다.

**테스트**

- [x] 원본 fixture의 정상/깨진 행/중복/테스트 종목 필터가 검증된다.
- [x] 검색 우선순위와 초성·대소문자 처리가 검증된다.
- [x] Toss 미지원·상장폐지 종목의 사용자 오류 상태가 검증된다.

**완료 조건**

- [ ] `bun run update:symbols` 결과가 재현 가능하고 생성 JSON이 커밋된다.
- [ ] "삼성"과 "AAPL" 검색 후 검증된 종목정보·가격이 표시된다.

### Task 8: 와치리스트 CRUD와 현재가

- [ ] `users/{uid}/watchlist/{symbol}` 추가·삭제·순서 변경을 구현한다.
- [ ] `sortOrder` 변경은 작은 watchlist를 전제로 batch write로 원자적으로 저장한다.
- [ ] 문서 ID와 필드 symbol이 일치하게 하고 중복 추가를 방지한다.
- [ ] 전체 symbol을 정규화·중복 제거해 `/api/prices` 한 번으로 조회한다.
- [ ] 200개 상한을 UI와 요청 스키마 양쪽에서 강제한다.
- [ ] Figma의 `Top Gainers` card를 watchlist 요약 card로 치환하고 사용자 저장 순서를 유지한다.
- [ ] 등락은 색상 외에 부호와 텍스트를 함께 표시한다.
- [ ] 추가·삭제·재정렬에 낙관적 업데이트와 실패 rollback을 적용한다.
- [ ] TanStack Query key와 stale time을 가격 캐시 정책에 맞춘다.

**테스트**

- [ ] 추가/중복/삭제/재정렬/rollback 훅 동작이 검증된다.
- [ ] 다건 가격 요청이 한 번만 발생하고 query cache가 재사용된다.
- [ ] 200개 초과가 Firestore 쓰기와 upstream 호출 전에 차단된다.

**완료 조건**

- [ ] 새로고침과 다른 브라우저에서도 같은 순서의 watchlist가 보인다.
- [ ] 목록의 KRW/USD 현재가와 갱신 상태가 표시된다.

### Task 9: 세션 기반 캔들 차트

- [ ] 프록시에 `/api/market-calendar/:country`와 `/api/candles`를 명시적으로 구현한다.
- [ ] `range=1D|1M|1Y`를 서버에서 interval과 cutoff/거래 세션으로 변환한다.
- [ ] 1D는 가장 최근 거래 세션, 1M/1Y는 달력 기준 cutoff를 사용한다.
- [ ] `nextBefore`를 그대로 사용해 필요한 만큼만 페이지 조회한다.
- [ ] 최대 페이지 수와 전체 봉 수 guard를 두어 무한 조회를 막는다.
- [ ] 경계 중복 제거, 오름차순 정렬, cutoff 밖 봉 제거를 수행한다.
- [ ] `adjusted=true`를 서버 기본값으로 고정한다.
- [ ] 종료된 일봉, 당일 분봉에 서로 다른 캐시 TTL을 적용한다.
- [ ] `lightweight-charts`로 캔들·거래량과 1D/1M/1Y 탭을 구현한다.
- [ ] Figma chart card의 `1W` 탭은 제거하고 선택 종목명·통화·현재가·등락을 header에 표시한다.
- [ ] Figma의 line placeholder를 실제 candlestick + volume chart로 교체한다.
- [ ] 차트와 같은 데이터를 읽을 수 있는 표 형태 대안을 제공한다.

**테스트**

- [ ] inclusive 경계 중복, 역순 응답, 빈 페이지, null `nextBefore`가 검증된다.
- [ ] 휴장·조기 폐장·장중 조회와 KR/US 세션 fixture가 검증된다.
- [ ] 최대 페이지 guard와 upstream 오류 상태가 검증된다.

**완료 조건**

- [ ] watchlist 종목 선택 후 세 구간이 정의한 날짜 범위로 표시된다.
- [ ] 키보드로 탭과 데이터 표를 사용할 수 있다.

### Task 10: 포트폴리오 플래너와 도넛 차트

- [ ] `totalBudgetKrw`를 0 이상의 KRW 정수로 입력받는다.
- [ ] 종목별 비중을 `weightBps` 정수로 편집하고 합계 `10000` 초과를 막는다.
- [ ] 남은 `10000 - sum(weightBps)`를 미배분 현금으로 표시한다.
- [ ] KRW 가격은 그대로, USD 가격은 현재 참고 환율로 KRW 환산한다.
- [ ] 예상 매수 주수는 MVP에서 정수 주식만 지원하고 `floor(배분금액 / 환산주가)`로 계산한다.
- [ ] 환율 시각과 "예상 금액이며 실제 주문 환율과 다를 수 있음"을 표시한다.
- [ ] 계산은 공유 패키지의 순수 함수로 구현한다.
- [ ] `portfolio/current`를 Zod 검증 후 debounce 저장하고 실패 상태를 표시한다.
- [ ] Figma `Allocation` card를 Recharts 목표 비중·미배분 도넛으로 구현한다.
- [ ] Figma `Recent Activity` table을 종목별 현재가·비중·배분금액·예상 주수 편집표로 치환한다.
- [ ] mobile에서는 편집표의 핵심 열 우선 또는 card row 표현을 제공한다.

**테스트**

- [ ] 0%, 100%, 합계 초과, 미배분, KRW/USD 혼합 계산이 검증된다.
- [ ] basis point와 금액의 반올림 규칙, 정수 주수 floor가 검증된다.
- [ ] debounce 저장, 최신 변경 우선, 실패 후 재시도가 검증된다.

**완료 조건**

- [ ] 입력 즉시 도넛·금액·주수가 일관되게 갱신된다.
- [ ] 새로고침 후 동일한 예산과 비중이 복원된다.

### Task 11: 통합, 접근성, Vercel 프로덕션 배포

- [ ] 검색, watchlist, 차트, 플래너를 반응형 한 화면으로 통합한다.
- [ ] 로딩, 빈 상태, 인증 만료, 400, 403, 404, 429, 5xx 사용자 메시지를 정리한다.
- [ ] 모든 입력과 버튼에 label, focus state, 키보드 조작을 제공한다.
- [ ] 차트 색상만으로 상승/하락을 구분하지 않고 표 대안을 유지한다.
- [ ] 주요 흐름의 브라우저 통합 테스트를 만든다.
- [ ] 1280px desktop 화면을 Figma 기준 프레임과 시각 비교한다.
- [ ] 768px tablet과 390px mobile 파생 레이아웃의 screenshot 회귀 테스트를 만든다.
- [ ] Figma에 없는 loading/empty/error/auth-expired 상태도 같은 token과 card 문법으로 완성한다.
- [ ] Vercel 환경변수와 Firebase authorized domain을 설정한다.
- [ ] Cloud Run CORS에 정확한 프로덕션 origin을 추가한다.
- [ ] Preview origin은 기본 허용하지 않으며 필요 시 명시 목록으로만 추가한다.
- [ ] Cloud Run/Vercel 배포와 rollback 절차를 문서화한다.
- [ ] Cloud Logging에서 secret/토큰이 노출되지 않는지 확인한다.

**테스트**

- [ ] 로그인 → 검색 → 추가 → 현재가 → 차트 전환 → 비중 저장 흐름이 통과한다.
- [ ] 로그아웃과 타 UID 접근 차단이 프로덕션 구성에서 확인된다.
- [ ] 모바일/데스크톱 주요 viewport와 키보드-only smoke test가 통과한다.

**완료 조건**

- [ ] Vercel 프로덕션 URL에서 전체 MVP 흐름이 동작한다.
- [ ] `bun run verify`, 브라우저 통합 테스트, 프로덕션 smoke test가 모두 통과한다.
- [ ] 알려진 제한과 운영·정리 절차가 README에 기록된다.

## 7. MVP 완료 정의

다음 조건을 모두 만족하면 MVP를 완료한 것으로 본다.

- [ ] 소유자만 로그인해 앱과 Firestore 데이터에 접근할 수 있다.
- [ ] 국내·미국 종목을 검색해 검증 후 watchlist에 저장할 수 있다.
- [ ] watchlist의 현재가와 1D/1M/1Y 캔들 범위를 볼 수 있다.
- [ ] KRW 예산과 목표 비중으로 미배분 금액·예상 정수 주수를 계산하고 저장할 수 있다.
- [ ] Toss secret은 브라우저, Git, 로그, Terraform state에 노출되지 않는다.
- [ ] Toss 호출은 예약된 Cloud NAT IP에서만 나간다.
- [ ] 오류·로딩·빈 상태와 기본 접근성 대안이 준비되어 있다.
- [ ] Figma의 시각 언어를 유지하면서 주문·암호화폐 기능이 MVP 화면에 남아 있지 않다.
- [ ] 1280px 기준 화면과 tablet/mobile 파생 화면의 시각 검증이 통과한다.
- [ ] 로컬 검증과 프로덕션 end-to-end smoke test가 통과한다.

## 8. 비용 예상과 확인

| 항목                  | 단가                                                     | 월(720시간) 환산                        |
| --------------------- | -------------------------------------------------------- | --------------------------------------- |
| NAT가 쓰는 외부 IP    | $0.005/시간                                              | $3.60                                   |
| NAT 게이트웨이 가동   | $0.0014/시간 × NAT 사용 VM 수 (32대 초과 시 $0.044/시간) | $0.10 ~ $31.68                          |
| NAT 데이터 처리       | $0.045/GiB                                               | 개인 사용량에서는 매우 작을 것으로 예상 |
| Cloud Run / Firestore | 사용량과 무료 한도에 따라 변동                           | 초기에는 무료 한도 내 예상              |

문서는 게이트웨이 가동비를 "NAT 할당을 받은 VM 인스턴스 수" 기준으로 설명하지만 Cloud Run
Direct VPC egress의 실제 과금 단위를 명확히 산정하기 어렵다. 따라서 월 합계는 확정값으로 보지 않고
Task 6 배포 후 다음을 수행한다.

- [ ] 배포 직후 GCP 예산 알림과 비용 anomaly 알림을 확인한다.
- [ ] 배포 3~7일 후 SKU `Networking Cloud NAT gateway uptime`(`32E2-4EFC-EF9F`) 청구액을 확인한다.
- [ ] 확인한 실제 일 비용과 월 환산치를 `docs/operations.md`에 기록한다.

예약 IP를 NAT에서 떼고 방치하면 미사용 요율($0.01/시간)이 붙는다. 인프라를 정리할 때는
Cloud Run, NAT, Router, 예약 IP와 secret을 정확한 Terraform target이 아닌 전체 plan으로 검토한 뒤
함께 제거한다.

## 9. 수용한 제약과 남은 리스크

- **토큰과 다중 인스턴스** — MVP는 서비스 레벨 `max-instances=1`, 인스턴스 single-flight,
  401 1회 복구를 사용한다. Cloud Run이 배포·스파이크 중 일시적으로 한도를 넘을 수 있어 완전한
  무중단을 보장하지 않는다. 실제 장애가 관측되면 Firestore 기반 분산 토큰 조정을 후속으로 검토한다.
- **Direct VPC 콜드스타트** — 네트워크 준비에 30초 이상 걸릴 수 있다. 첫 요청 지연을 허용하고,
  timeout·retry와 운영 로그로 실제 값을 관측한다.
- **허용 IP 등록 개수** — 개발 IP를 함께 등록할 수 없으면 로컬 Toss 직접 호출을 포기하고
  배포된 Cloud Run 프록시만 사용한다.
- **심볼 커버리지** — KRX/NASDAQ Trader 목록과 Toss 지원 종목은 일치하지 않을 수 있다.
  정적 목록은 검색 후보일 뿐이며 watchlist 추가 전 Toss 실존 검증을 항상 수행한다.
- **심볼 원본 안정성** — 원본 형식·다운로드 방식·사용 조건이 바뀔 수 있다. Vercel 빌드 중
  다운로드하지 않고, 갱신 스크립트와 fixture 테스트로 변경을 발견한다.
- **환율과 예상 주수** — 환율은 참고용이며 예상 주수는 정수 주식 기준이다. 실제 주문 가능 금액과
  일치한다고 표현하지 않는다.
- **Cloud NAT 비용** — 서버리스 실제 과금은 배포 후 Billing 데이터로 확정한다.

## 10. MVP 이후 백로그

실보유 연동은 MVP 완료 후 별도 계획으로 다룬다.

- [ ] `/api/accounts`, `/api/holdings` 명시적 라우트와 `X-Tossinvest-Account` 처리를 설계한다.
- [ ] `ACCOUNT` 1 TPS에 맞는 캐시와 다중 계좌 선택 UX를 설계한다.
- [ ] 실제 보유 비중, 목표 대비 리밸런싱 금액·주수를 계산한다.
- [ ] 다통화 평가금액, 수수료, 세금, 소수점 거래 정책을 별도로 확정한다.
- [ ] 계좌 데이터의 로그·캐시·보존 정책과 추가 보안 검토를 수행한다.
