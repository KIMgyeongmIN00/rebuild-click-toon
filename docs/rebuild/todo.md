# 남은 확인·작업

11월 요청서 A·B 반영, 생성 상태 전역 관리, Trigger.dev 삭제 이후 아직 확인하지 못한 것과 남은 작업이다.

우선순위와 진행 상태를 영역별로 요약한다. 각 항목을 열면 세부 체크박스, 기록일과 판단 근거를 볼 수 있다. [전체 문서 색인](README.md)

| 영역 | 상태 | 남음 / 완료 |
| --- | --- | ---: |
| [이미지 생성·작업실·창작마당 QA](common/2026-12-05-ai-qa-backlog.md#qa-항목) | 12개 구현을 병합하고 운영 DB `0011`·`0012`를 적용했다. 생성 전 분석 켜기, 처리방침 문구, 실기기 검수가 남았다. | 3 / 14 |
| [작은 후속 작업](features/feed/2026-12-07-small-followups.md) | 인기 순위·프로필 사진·탈퇴 정리·작가 커서·원가표 후속을 반영했다. 운영에는 0014를 적용했다. | 0 / 6 |
| [인기 포즈 집계와 갱신 주기](common/2026-12-05-ai-qa-backlog.md#인기-포즈-집계와-갱신-주기) | 실시간·오늘·주간의 집계 기간과 앱 재조회 간격을 확정한다. | 1 / 0 |
| [우선순위](features/seo/todo-details.md#우선순위) | 검색엔진 사이트 인증·사이트맵 제출과 브랜드 도메인 랜딩이 최우선이다. | 2 / 0 |
| [성능 측정·아키텍처](common/todo-details.md#성능-측정아키텍처) | 실사용 성능 측정, 큐 발행 보장과 재시도 중복 방지를 검토한다. | 4 / 1 |
| [화면 테스트](common/todo-details.md#화면-테스트-로컬-qstash_devtrue) | 로그인 후 장면 복원은 확인했고 2인 자세·피드·갤러리 등 화면 검증이 남았다. | 8 / 1 |
| [운영](common/todo-details.md#운영) | 운영 자원 측정과 미사용 Worker 시크릿 정리가 남았다. | 2 / 0 |
| [이미지 전송량](features/feed/todo-details.md#이미지-전송량) | 원본을 R2로 옮기고 Supabase 원본 1,116개를 삭제했다. 운영 Worker는 R2만 읽는다. 로그인 쓰기 흐름(사진·캐릭터·자세 썸네일)은 확인했다. 남은 것은 WebP 표시용 사본(결정됨), 삭제 사진의 엣지 캐시 결정, `max-age` 불일치 원인이다. | 3 / 1 |
| [R2 이전·이미지 RAG](features/rag/README.md#상태) | R2 전환과 Supabase 원본 삭제를 마쳤다. 벡터 771개를 확인했다. RAG 실제 품질 측정과 [신규 작품 자동 색인](features/rag/automatic-indexing-plan.md)이 남았다. 운영 서비스에서 RAG가 활성화되어 있다(2026-12-09 사용자 확인). | 1 / 5 |
| [사진 포즈 예시 RAG](features/photo-pose/2026-12-08-pose-example-rag-plan.md) | 이미지 의미와 유사한 검수 포즈값을 검색해 추정에 전달하는 경로를 설계·구현하고 품질·비용을 검증한다. | 6 / 0 |
| [운영 규칙과 실행 조건 중앙화](common/2026-12-08-policy-centralization.md#중앙화-계획) | 정책 출처를 전수 조사하고 서버 판단을 유지하며 영역별로 정리한다. | 7 / 0 |
| [AI 호출 통합 로그](features/generation/2026-12-08-ai-call-tracking.md) | Supabase 공통 장부와 관리자 조회를 구현했다. 0017 운영 적용과 Worker 배포 후 새 호출 기록을 확인한다. | 2 / 1 |
| [SEO·AEO](features/seo/todo-details.md#seoaeo) | 앱의 기본 검색 설정은 적용했고 도메인 연결과 구조화 데이터 후속 작업이 남았다. | 4 / 0 |
| [PayApp 결제](features/payments/todo-details.md#payapp-결제) | 정기결제 도입 시점·상호 표기·결제수단 표시를 확인한다. | 3 / 0 |
| [이용권 정보 위치](features/payments/todo-details.md#이용권-정보-위치) | 옛 결제 코드를 정리했고 DB와 화면의 플랜·크레딧 기준을 맞춰야 한다. | 6 / 1 |
| [개인정보 처리방침 문구](features/feed/todo-details.md#개인정보-처리방침-문구) | 사용자 대기. 공개 프로필·공개 이미지 경로·수집·보관 기간 문구를 사용자가 정리해 전달하면 반영한다. | 1 / 0 |
| [서버·프론트 책임 분리 점검](common/todo-details.md#서버프론트-책임-분리-점검) | 서버가 판단할 값과 화면 표시용 값을 조사한다. | 4 / 0 |
| [코드 내부 주석 정리](common/todo-details.md#코드-내부-주석-정리) | 미해결 작업과 오래된 코드 주석의 정리 기준을 정한다. | 3 / 0 |
| [보안 점검](common/todo-details.md#보안-점검) | API 소유권·DB 권한·스토리지·공개 응답 등을 점검한다. | 8 / 0 |
| [이미지 모델 교체와 미사용 모델 정리](features/generation/todo-details.md#이미지-모델-교체와-미사용-모델-정리) | 미사용 Gemini 대체 모델을 지운다. `gpt-image-2`는 공식 문서에서 deprecated다. `gpt-image-2.6-sunburst`·`flare`(공식 문서 확인, 표준 단가 동일)를 커스텀 크기 확인 뒤 각 1회 테스트하고 모델별 원가를 표준 단가로 정리한다. | 0 / 5 |
| [생성 품질](features/generation/todo-details.md#생성-품질) | 뒷모습·강조 선화·스타일 예시 일치를 추가 확인한다. 출력 해상도 선택은 가장 낮은 우선순위로 둔다. | 4 / 0 |
| [남은 개선](common/todo-details.md#남은-개선) | 컨셉 생성 상태·지갑 캐시·2인 자세·피드·화면 비율의 후속 작업이 남았다. | 5 / 0 |
