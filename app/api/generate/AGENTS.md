루트: [../../../AGENTS.md](../../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

# app/api/generate/ — 생성 요청

포즈 이미지(`generate/route.ts`)와 AI 컨셉아트(`../characters/from-concept/route.ts`)가 같은 규칙을 따른다.

## 규칙
- 로그인 필수. 입력(장면, 캐릭터 ID, 스타일, 배경, 추가 프롬프트)은 `types/pose.ts` 스키마로 검증하고, 캐릭터는 본인 것이거나 담아 둔 공유 캐릭터인지 서버에서 확인(`lib/server/character-access.ts`, 0038). 캐릭터 그림(컨셉아트)은 만든 사람만.
- 차감·동시 생성 1건·시간당 한도는 `enqueue_metered_generation` RPC가 한 번에 판단한다. 라우트에서 잔액을 계산해 막지 않는다.
- RPC 성공 후 QStash로 작업을 보낸다(`lib/jobs`). 보내기가 실패하면 outbox/reap이 처리하도록 두고, 크레딧은 실패 처리 시 `credit_refund`로 돌아간다.
- 포즈 렌더는 이미지 저장소 어댑터로 저장하고, RPC에서 거절되었거나 기존 작업과 중복된 렌더만 정리한다.
- 응답은 생성 ID. 진행 상태는 화면이 `generations/[id]`로 조회한다.
- 시연 모드(`lib/demo.ts`)는 서명 쿠키로만 판단.

## 같이 바꿀 것
- 실행 쪽: `lib/generation/AGENTS.md`, 프롬프트: `lib/providers/AGENTS.md`.
