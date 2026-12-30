# components/ — 화면 조각

루트: [../AGENTS.md](../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

페이지가 조립하는 React 컴포넌트. 비즈니스 판단은 하지 않는다. **UI 작업 전 [DESIGN.md](../DESIGN.md)를 읽는다.**

## 하위 문서
- [ui/AGENTS.md](./ui/AGENTS.md) — 공통 프리미티브
- [pose-editor/AGENTS.md](./pose-editor/AGENTS.md) — 3D 편집기
- [payments/AGENTS.md](./payments/AGENTS.md) — 결제 버튼
- [account/AGENTS.md](./account/AGENTS.md) — 마이페이지 패널
- [home/AGENTS.md](./home/AGENTS.md) — 홈·피드
- [characters/AGENTS.md](./characters/AGENTS.md) — 캐릭터
- [my-styles/AGENTS.md](./my-styles/AGENTS.md) — 내 그림체 만들기·관리
- [legal/AGENTS.md](./legal/AGENTS.md) — 약관 렌더러·동의
- [profile/AGENTS.md](./profile/AGENTS.md) — 작가 공개 프로필·아바타·프로필 설정

## 이 문서가 직접 담당하는 파일
`app-services`(www를 제외한 앱의 탭 간 로그인·분석·동의·토스트), `nav`(헤더. 메뉴 항목은 여기 `TABS` 한 곳), `mobile-nav`(768px 미만에서 쓰는 햄버거 메뉴), `footer`(www 랜딩 전용: 사업자 정보·정책 링크), `profile-menu`, `service-survey`(오른쪽 아래 만족도 조사 카드. 홈에서만 저절로 열리고 생성 중·다른 창·쿠키 안내가 있으면 열지 않는다. 프로필 메뉴 "의견 보내기"는 `OPEN_SURVEY_EVENT`로 연다), `workspace-layout`, `generation-provider`(생성 진행 전역 상태, `useGeneration()`), `query-provider`, `session-sync`(다른 탭에서 로그아웃하면 로그인이 필요한 화면만 로그인으로 이동, 공개 화면은 유지), `analytics-provider`, `google-tag`(GTM `GTM-T3LKFQ59` → GA4, 운영 도메인에서만·통계 동의 규칙 적용), `cookie-consent`, `result-thumb`(내 결과물 목록 이미지 — 썸네일이 없으면 원본에서 만들어 저장, `lib/server/AGENTS.md` "결과 썸네일"), `result-detail-dialog`(내 작품 상세 창 하나: 머리말·닫기, PC는 그림|정보 2단·모바일은 1단 내부 스크롤. 정보 열은 행동(작업실에서 이어하기·원본 내려받기·캐릭터 보기) → 제목 → 추가 지시 → 평가 → 공개 범위 블록을 구분선으로 나눈다. 저장 로직은 `app/(app)/gallery/page.tsx`), `extra-prompt`(추가 지시 상자: 4줄로 접고 전체 복사. 홈 상세와 내 작품 상세가 함께 쓰며, 작품마다 `key`를 줘 항상 접힌 채 시작한다. 추가 지시가 없으면 부르는 쪽에서 렌더하지 않는다), `result-title-form`(내 작품 상세의 제목 입력. 테두리 없이 상세 창 구획에 들어간다), `result-feedback`(결과 평가 "마음에 들어요 / 아쉬워요": 사진 분석 팝업, 작업실 결과 툴바, 내 작품 상세. 누르면 바로 저장, 다시 누르면 취소, 실패하면 이전 값으로 되돌리고 토스트. 서버가 허용한 결과에만 보인다. "아쉬워요"는 이유 하나를 더 받는다. 작업실의 작은 평가 창 `ResultRatingPopup`은 서버가 정한 그림에만 뜨고 그림을 막지 않는다. 값은 `queryKeys.generationFeedback` 하나를 함께 쓴다. 기본은 테두리 카드, 상세 창처럼 구분선을 직접 그리는 곳은 `className`으로 구획 모양을 넘긴다).

- 내 결과물을 목록에 보여 줄 때는 `<img src={result_url}>` 대신 `ResultThumb`를 쓴다. 원본은 크게 보기에서만.

## 규칙
- 서버 데이터는 TanStack Query(`lib/data/queries.ts`). 잔액·플랜 표시는 편의일 뿐 최종 판단은 서버.
- 에러 문구 `lib/ui/friendly-error.ts`, 다이얼로그 포커스 `lib/ui/use-dialog-focus.ts`.
- 브라우저 `alert`/`confirm` 금지. 토스트는 `@/lib/ui/toast`(sonner를 감싸 번역까지 한다).
- 화면에 보이는 글자는 `const t = useT()`의 `t("한국어 문장")`으로 쓰고 en·ja 번역을 함께 넣는다 → [lib/i18n](../lib/i18n/AGENTS.md).
