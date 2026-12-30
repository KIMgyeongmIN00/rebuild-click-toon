# app/(app)/ — 서비스 화면

루트: [../../AGENTS.md](../../AGENTS.md) — 공통 규칙은 루트, 이 문서는 이 폴더에만 적용되는 규칙이다.

`layout.tsx`가 QueryProvider·GenerationProvider·WorkspaceLayout(Nav)로 감싼다. 앱에는 푸터가 없다(2026-12-27, 사업자 정보와 정책 링크 묶음은 www 랜딩 푸터에, 이용약관·개인정보 처리방침·사업자 정보 링크는 프로필 메뉴 맨 아래에 있다. 비로그인도 본다). UI는 [DESIGN.md](../../DESIGN.md)를 따른다.

## 하위 문서
- [workshop/AGENTS.md](./workshop/AGENTS.md) — 포즈 작업실(핵심 화면)
- [pricing/AGENTS.md](./pricing/AGENTS.md) — 요금제·결제 진입점
- [charge/AGENTS.md](./charge/AGENTS.md) — 결제 팝업 복귀
- [policy/AGENTS.md](./policy/AGENTS.md) — 법정 고지
- [admin/AGENTS.md](./admin/AGENTS.md) — 관리자

## 이 문서가 직접 담당하는 곳
| 경로 | 하는 일 | 관련 |
| --- | --- | --- |
| `page.tsx` (`/`) | 홈: 피드·JSON-LD(FAQ는 www 랜딩). 방문마다 서버에서 만든다(SSR), 첫 피드는 `lib/server/home-feed.ts`. 내 좋아요가 들어가므로 캐시하지 않는다. `loading.tsx`를 두면 첫 사진이 약 1초 늦어진다 | `components/home`, `lib/home`, `lib/pose` |
| `characters/` (`new`, `[id]`) | 캐릭터 목록·등록·상세, AI 컨셉아트 | `components/characters`, `app/api/generate` |
| `gallery/` | 내 결과물. 상세 창은 `components/result-detail-dialog.tsx`(페이지는 저장·내려받기 처리만). 상세에서 제목 입력(공개한 작품은 피드·인기·프로필에도 이 제목으로 보임, 저장하면 피드·인기·프로필 쿼리를 무효화)(0018 전 DB에서는 숨김), 결과 평가(작업실 결과와 같은 값, 0021 전이나 컨셉·시연은 숨김) | `lib/data`, `components/result-detail-dialog.tsx`, `components/result-title-form.tsx`, `lib/generation/title.ts` |
| `me/` | 마이페이지: 플랜·크레딧·사용·결제 내역·공개 프로필(닉네임·사진)·탈퇴 | `components/account`, `components/profile` |
| `feed/[id]/` | 공개 결과물·자세 공유 링크(noindex) | `lib/server` |
| `creators/[id]/` | 작가 공개 프로필: 닉네임·사진·공개 작품(noindex, 비로그인 공개, `id`는 랜덤 `public_id`) | `components/profile`, `lib/server/creators.ts` |
| `studio/new-rig/` | 신규 리그 실험 작업실 | `components/pose-editor` |

## 규칙
- 서버 컴포넌트가 기본. 상호작용이 필요한 부분만 `"use client"` 컴포넌트로.
- 로그인 사용자 데이터는 `lib/data/queries.ts`의 쿼리 키를 재사용한다.
- 페이지 제목은 `metadata`, 형식 `"<이름> | 클릭툰"`. 공개 페이지는 `alternates.canonical`.
- 돈·크레딧 문구는 `lib/quota.ts`의 `balanceLabel`, `priceNote` 재사용.

## 같이 바꿀 것
- 메뉴 위치: `components/nav.tsx`(모바일 햄버거는 `components/mobile-nav.tsx`), `components/profile-menu.tsx`.
