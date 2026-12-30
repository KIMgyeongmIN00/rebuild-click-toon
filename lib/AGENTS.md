루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# lib/ — 도메인 로직 · 외부 연동

React에 묶이지 않은 코드. 서버 전용 파일은 맨 위 주석에 `Server only`라고 쓰고 클라이언트에서 import하지 않는다.

## 하위 문서

- [observability/](./observability/AGENTS.md) — Sentry 활성 조건·허용 필드·오류 보고
- [generation/](./generation/AGENTS.md) — 생성 실행·상태 전이·사용량
- [providers/](./providers/AGENTS.md) — 이미지 모델 어댑터·프롬프트
- [rag/](./rag/AGENTS.md) — 시각 요약·텍스트 임베딩·참고 검색
- [jobs/](./jobs/AGENTS.md) — QStash 큐·서명 검증·시연
- [payments/](./payments/AGENTS.md) — 결제·요금제·크레딧 규칙
- [pose/](./pose/AGENTS.md) — 리그·포즈 계산·사진→포즈·그림 스타일·저장 자세
- [legal/](./legal/AGENTS.md) — 사업자 정보·동의
- [supabase/](./supabase/AGENTS.md) — DB 클라이언트·세션
- [auth/](./auth/AGENTS.md) — 관리자 판단
- [data/](./data/AGENTS.md) — 화면 공유 쿼리
- [ui/](./ui/AGENTS.md) — 에러 문구·UI 훅
- [local/](./local/AGENTS.md) — 비로그인 로컬 저장
- [feed/](./feed/AGENTS.md) — 공개 피드 타입
- [i18n/](./i18n/AGENTS.md) — 화면 언어(한국어·영어·일본어)와 번역문
- [server/](./server/AGENTS.md) — 서버 읽기·검증
- [home/](./home/AGENTS.md) — 홈 예시
- [characters/](./characters/AGENTS.md) — 시작용 캐릭터
- [analytics/](./analytics/AGENTS.md) — Mixpanel
- [seo/](./seo/AGENTS.md) — 사이트 메타
- [storage/](./storage/AGENTS.md) — R2 이미지 바인딩(Supabase Storage 미사용)
- [image/](./image/AGENTS.md) — 썸네일

## 이 문서가 직접 담당하는 파일
| 파일 | 하는 일 |
| --- | --- |
| `quota.ts` | 표시용 계산: `CreditStatus`, `generationsLeft`, `balanceLabel`, `priceNote`. 규칙은 `payments/AGENTS.md` |
| `drawing-styles.ts` | 내 그림체의 한도와 화면·서버가 같이 쓰는 형태. 서버 읽기는 `server/drawing-styles.ts` |
| `service-policy.ts` | 비회원에게 보이는 정책의 형태와 기본값. 서버 읽기는 `server/service-policy.ts` |
| `demo.ts`, `demo-shared.ts`, `demo-client.ts` | 시연 모드: 서명 httpOnly 쿠키로 서버가 판정, 클라이언트 값은 배지 표시용 |
| `distortion.ts` | 캡처 이미지 렌즈 왜곡 |
| `utils.ts` | `cn()` |
