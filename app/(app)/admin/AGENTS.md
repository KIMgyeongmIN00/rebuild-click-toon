# app/(app)/admin/ — 관리자 화면

루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`policy/`(운영 정책 값 변경과 이력, 0031. 항목은 `fields.ts`, 허용 범위는 DB), `generations/`(생성 작업: 서비스 상태, 실패 이유, 멈춘 단계, 발송 시도, 크레딧 반환. 판정은 `lib/generation/diagnosis.ts`, 비용은 `ai_call_events`), `payments/`(주문·환불), [ai-usage/](ai-usage/AGENTS.md)(AI 호출 비용·토큰·입출력 메타데이터), `feedback/`(결과 평가를 대상(생성·사진 분석) × 검색 사용 여부별 건수·비율로, `result_feedback_summary`. 사용자 정보 없음, 평가 30건 미만은 "표본 적음"), `images/`(저장소의 모든 이미지를 최신순 25장씩 무한 스크롤로 보고 원본 파일로 내려받기. 여러 장은 하나씩 차례로 받는다. "전체 받기"는 고른 폴더에 바로 쓰고 이미 있는 파일은 건너뛴다(`lib/ui/save-to-folder.ts`, 컴퓨터의 Chrome·Edge만). 종류·커서·파일 이름은 `lib/storage/stored-images.ts`, 목록은 `lib/server/stored-images.ts`).

메뉴는 `layout.tsx`의 `admin-nav.tsx`. 새 화면은 여기에 추가한다. 패널 전체를 별도 사이트로 떼어 낼 예정이다.

## 규칙
- 생성 작업 화면은 프롬프트, 이미지 경로, 회원 정보를 조회하지 않는다. 오류 원문은 `redact`를 거쳐 앞부분만 보인다.
- 이미지 화면은 회원의 비공개 이미지까지 보여 준다. 응답과 파일 이름에 소유자·캐릭터 ID·저장 경로를 넣지 않는다. 목록 그림을 Cloudflare Images로 줄이지 않는다(공개 피드와 월 한도를 함께 쓴다). 이미 있는 작은 그림을 쓰고, 없으면 원본을 보인다.
- 각 페이지가 직접 `isAdmin(user)`(`lib/auth`)로 막는다. 새 관리자 페이지에도 반드시 넣는다.
- 환불 실행은 `app/api/admin/payments/[orderId]/refund`. 버튼은 만들 수 있지만 **실제 환불 실행은 사용자가** 한다.
- 다른 사용자 정보는 필요한 만큼만 표시(이메일 전체 노출 최소화).
