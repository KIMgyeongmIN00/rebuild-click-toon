# 클릭툰 리빌드 문서

기존 Vercel 서비스와 이니시스 심사를 유지하면서 별도 프로젝트를 설계하기 위한 문서입니다. 이 문서들은 현황과 제안, 결정이 필요한 항목을 구분하며 실제 인프라 변경이나 기능 구현을 의미하지 않습니다.

| 문서 | 내용 |
| --- | --- |
| [리빌드 개요](rebuild/archive/planning-index.md) | 기존 서비스와 신규 프로젝트의 경계, 진행 순서, 주요 결정 |
| [대표자 기획 설문지](rebuild/archive/representative-planning-questionnaire.md) | 디자인·모바일·결제·운영 등 서비스 출시를 위한 의사결정 질문 |
| [확정 기획](rebuild/archive/confirmed-product-decisions.md) | 대표자 답변으로 확정된 정책, 개발 요구사항과 남은 결정 |
| [11월 8일 리빌드 실행 계획](rebuild/archive/rebuild-execution-plan-2026-11-08.md) | 기능 이전·신규 리그·이미지 기반 포즈 동기화와 일정·검증 |
| [기능·데이터 결정 카드](rebuild/feature-and-data-cards.md) | 현재 기능과 데이터의 책임, 의존성, 재구축 시 결정 사항 |
| [디자인 시스템 구성안](rebuild/archive/design-system-architecture.md) | 토큰, 컴포넌트와 공통 props, 디자인 결정 항목 |
| [디자인 도구와 AI 스킬](rebuild/archive/design-tools-and-agent-skills.md) | Anime.js·Motion·Bklit UI의 활용 범위와 도입 기준 |
| [인프라 연결 체크리스트](rebuild/archive/infrastructure-checklist.md) | Supabase, Cloudflare, Trigger.dev, Google Analytics 연결 및 분리 |
| [백엔드 라우팅 구성안](rebuild/archive/backend-routing.md) | Next.js App Router와 NestJS 비교 및 경계 설계 |
| [추가 기능 체크리스트](rebuild/archive/future-features.md) | 캔버스 엔진, 창작마당과 AI 작업 컨벤션의 후속 검토 |

기존 문서는 요청에 따라 이 문서들로 교체했습니다. 구현과 배포는 별도의 결정과 작업이 필요합니다.
