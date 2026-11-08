# 기존 기능·DB 아키텍처 카드

기준은 로컬 코드이며 실제 운영 환경 설정이나 외부 서비스 상태를 보증하지 않는다. 카드는 이관 후보이지 구현 확정이나 전체 리팩터링 지시가 아니다. 각 카드의 선택: **유지 / 변경 / 분리 / 보류 / 제외**. 기존 서비스는 건드리지 않는다.

## 전체 관계

```text
사용자 → Next 화면·3D 편집 → API 라우터 → 도메인 서비스 → Supabase DB/Storage
                                      ├→ AI 작업 발행 → Trigger.dev → AI 제공자
                                      │                         └→ 서명 콜백 → 작업 결과
                                      ├→ 결제 인증/승인 → 결제 주문·이용권
                                      └→ 이벤트 → Mixpanel / 향후 GA
```

## 기능 카드

### F01 인증과 사용자

- **현재**: Supabase 이메일/비밀번호·Google 로그인, 세션 콜백, 페이지 proxy. 로그인 전 일부 화면 사용 가능. `app/login`, `app/auth/callback`, `proxy.ts`, `lib/supabase/`.
- **입력 → 출력**: 인증 자격·OAuth → 사용자 ID와 세션. **데이터**: Supabase Auth 사용자, 쿠키, 사용자 소유 레코드.
- **연결**: 전체 소유권·결제·생성. API마다 사용자 검증이 필요하며 proxy만으로 권한을 보장하지 않는다.
- **결정**: 신규 계정만 허용할지 기존 회원 이전할지, Google OAuth 동의 화면·리디렉션, 심사 테스트 계정 분리. 세션/이메일/개인정보 동시 운영 정책.

### F02 비회원 로컬 작업과 동기화

- **현재**: 로컬 캐릭터·대기 작업 보관 및 로그인 후 동기화. `lib/local/`, `lib/pose/storage.ts`.
- **데이터**: 브라우저 로컬 데이터와 서버 캐릭터. **연결**: 인증, 캐릭터, 포즈.
- **결정**: 비회원 지원 범위, 서로 다른 두 도메인 간 로컬 데이터 분리·이동, 충돌 해결 및 유실 안내.

### F03 3D 포즈 캔버스

- **현재**: Three.js/React Three Fiber 기반 마네킹·다인 장면, 관절·위치·카메라·조명·프리셋·캡처. `components/pose-editor/`, `types/pose.ts`.
- **입력 → 출력**: 인물·관절·카메라 입력 → 포즈 상태 JSON 및 렌더 이미지. **데이터**: 로컬 포즈, 생성 작업 입력.
- **결정**: 별도 엔진 추상화 경계·버전 호환성, 렌더 데이터 계약, 모바일 지원. Unity/자체 엔진 고도화는 후순위 카드 참조.

### F04 캐릭터와 이미지 자산

- **현재**: 캐릭터 생성·수정·삭제, 참조 이미지, 컨셉 생성/채택. `app/api/characters/`, `components/characters/`.
- **데이터**: `characters`, `character_assets`, private `refs` Storage. **연결**: 인증, 생성, 갤러리.
- **결정**: 자산 버전과 소유권, 삭제 전 참조 관계, 파일 크기·콘텐츠 제한, 새 프로젝트 데이터 이관 범위.

### F05 AI 작업·모델 공급자

- **현재**: 포즈 이미지와 컨셉 이미지 요청, Google/OpenAI 어댑터, 큐, Trigger.dev, HMAC 콜백, 데모/스텁 대안. `app/api/generate/`, `lib/providers/`, `lib/jobs/`, `trigger/`.
- **상태**: queued → processing → done/failed. **데이터**: `generations`, `generation_characters`, `job_outbox`, `renders`/`results`.
- **결정**: 모델 선택·요금, 큐 전송과 중복 방지·재처리·타임아웃, 결과 보관 기간, 콜백 검증, 실패 복구와 사용량 차감 기준. outbox 존재만으로 자동 재전송이 완성됐다고 가정하지 않는다.

### F06 갤러리와 결과

- **현재**: 사용자 결과 열람·삭제, 비공개 Storage와 서명 URL. `app/(app)/gallery/`, `app/api/generations/`, `lib/storage/presign.ts`.
- **연결**: AI 작업, 캐릭터, 인증. **결정**: 저장 기간, 접근 범위, 파일과 DB 삭제 일관성, 다운로드와 공유 범위. 현재 갤러리는 커뮤니티 창작마당이 아니다.

### F07 이용 횟수와 원장

- **현재**: 무료 포즈 2회·컨셉 1회 이후 공통 지갑 1회 차감, 실패 복구 경로, 특정 테스트 계정 예외. `lib/quota.ts`, `app/api/quota/`, `app/api/wallet/`, `0011_review_plan_uses.sql`.
- **데이터**: `wallets`, `credit_ledger`, `generations`. 원자적 생성·차감 RPC와 원장 멱등 제약을 사용한다.
- **결정**: 플랜별 이용 기간·이월·초기화·공통/분리 횟수, 무료 우선순위, 오류 시 재지급, 취소/환불 회수 및 정산. 현 레거시는 월별 초기화·자동 회수 없음.

### F08 결제·구독

- **현재**: KG이니시스 심사용 일회성 테스트, 세 플랜·승인 후 횟수 지급. 이전 Toss API도 저장소에 남아 있다. `app/api/payments/`, `lib/payments/`.
- **데이터**: `payment_orders`, `credit_ledger`, 지갑. **주의**: 테스트 카드도 실제 승인될 수 있고 취소 시 횟수가 자동 회수되지 않는다. 자동 구독 아님.
- **결정**: 새 프로젝트 결제 비활성 기본 여부, PG 계약·가맹점·콜백, 일회성/정기결제, 이중 결제 방지, 환불·복구. 레거시 심사 시스템과 주문·웹훅·키를 섞지 않는다.

### F09 행동 분석

- **현재**: 이벤트 중앙 목록·클라이언트/서버 Mixpanel. `lib/analytics/`.
- **데이터**: 이벤트와 사용자 식별값. **결정**: 기존 클릭툰 Mixpanel 프로젝트 재사용 시 레거시/신규·환경 구분, GA 이벤트 중복 방지, 수집 고지·동의와 개인정보 최소화. 현재 기본값은 Vercel production 조건에 의존하므로 Cloudflare에서 별도 수정·검증이 필요하다.

현재 이벤트 계약과 각 사용 위치의 단일 기준은 `lib/analytics/events.ts`다. 리빌드 시 누락 여부를 검토할 이벤트는 다음과 같다.

- 방문·인증: `page_viewed`, `login_started`, `login_completed`, `logout_completed`
- 캐릭터: `character_creation_started`, `character_step_completed`, `character_created`, `character_selected`
- 포즈 편집: `pose_preset_applied`, `pose_edited`, `figure_added`, `figure_removed`, `pose_capture_downloaded`
- 생성·한도: `generation_requested`, `generation_queued`, `generation_succeeded`, `generation_failed`, `generation_request_failed`, `generation_retry_requested`, `quota_limit_reached`
- 결제 관련 잔존 코드: `checkout_started`, `payment_succeeded`, `payment_failed`

신규 베타에서는 주문 생성 API를 차단하므로 `checkout_started` 호출 코드는 남아 있어도 정상적인 신규 결제 흐름에서 발생하지 않는다. 기존 주문의 처리를 보존하기 위해 승인 API의 `payment_succeeded`, `payment_failed` 호출은 유지하며, 신규 결제 허용을 의미하지 않는다. 베타 결제 화면에는 결제 실행 코드가 없으므로 과거 `checkout_failed` 이벤트는 현재 계약에서 제거했다. 이후 결제 기능을 다시 구현할 때 실제 호출 위치와 실패·취소 기준을 정해 이벤트를 재설계한다. 이 이벤트들은 이니시스 콜백의 전체 성공·실패를 추적한다는 뜻이 아니다.

### F10 데모·관리자·정책

- **현재**: 시연 모드와 관리자 토글, 푸터·환불 정책. `app/api/admin/demo/`, `lib/demo*`, `components/footer.tsx`, `app/(app)/policy/`.
- **결정**: 심사 전용 기능을 새 프로젝트에 포함할지, 테스트 사용자·권한 분리, 사업자 표시·정책 내용 검증. 운영자가 접근할 수 있는 관리 기능과 단순 데모 토글을 혼동하지 않는다.

### F11 디자인 시스템과 공통 프레임

- **현재**: 토큰·Button/Input/Textarea/Label/Card, 내비게이션·푸터·화면별 UI. `app/globals.css`, `components/ui/`, `components/nav.tsx`.
- **결정**: [디자인 시스템 구성안](./design-system-architecture.md)의 토큰·컴포넌트·기존 화면 이행 범위.

## 데이터 카드: 현재 스키마 → 재설계 후보

| 현재 자산 | 관계·책임 | 검토할 재설계 결정 |
| --- | --- | --- |
| `auth.users` | 인증 ID의 원천 | 새 Auth 사용자/ID 유지 여부, OAuth·세션·계정 이전 |
| `characters`, `character_assets` | 소유자별 캐릭터와 이미지 | 자산 버전, 종류, 대표 이미지, 삭제 정책 |
| `generations`, `generation_characters` | 작업 상태·결과, 다인 장면 | 상태 전이, 인물 순서, 포즈 스키마 버전, 외부 모델 기록 |
| `job_outbox` | 작업 전달 기록 | 실제 전달 보장, 재시도·중복 처리, worker 격리 |
| `wallets`, `credit_ledger` | 잔액 및 이용 기록 | 잔액 재계산·원장 불변성, 상품별 횟수와 환불 귀속 |
| `payment_orders` | 주문·승인 상태 | 결제 공급자, PG transaction ID·멱등성, 부분 취소·정기결제 모델 |
| `refs`, `renders`, `results` | 이미지 파일 private bucket | DB 행과 실제 파일 별도 이전·삭제, 서명 URL과 보관 기간 |

공통 기준: 사용자 데이터 소유자·외래키·인덱스·RLS, 서버 측 소유권 검사, 민감 필드·보존기간, 백업·복구·감사 로그·동시성·마이그레이션/롤백을 표별로 확정한다. `security definer` RPC는 최소 권한을 유지하고 브라우저에 service-role 키를 노출하지 않는다. 현재의 RPC·트리거·Storage 정책은 테이블 목록만으로 복제되지 않는다.

## 카드 결정 기록 양식

각 기능마다 아래를 채운 후 설계 확정한다.

```text
카드 ID / 담당 / 결정일:
결정: 유지 | 변경 | 분리 | 보류 | 제외
사용자 행동과 성공 조건:
입력·출력 / 상태 전이 / 데이터 소유자:
DB·Storage·외부 연동 / 권한·개인정보:
오류·재시도·중복·복구 / 수용 테스트:
레거시와의 호환·이전 범위 / 보류 사유:
```
