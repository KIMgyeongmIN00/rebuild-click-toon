# app/(app)/ — 서비스 화면

상위: [../AGENTS.md](../AGENTS.md) · 루트: [../../AGENTS.md](../../AGENTS.md) · 디자인: [../../DESIGN.md](../../DESIGN.md)

`layout.tsx`가 QueryProvider·GenerationProvider·WorkspaceLayout(Nav, Footer)로 감싼다. 페이지 파일은 데이터 로딩과 조립만 하고, 화면 조각은 `components/`에 둔다.

## 화면 목록

| 경로 | 하는 일 | 함께 볼 곳 |
| --- | --- | --- |
| `page.tsx` (`/`) | 홈: 피드·인기 포즈·FAQ, JSON-LD | `components/home`, `lib/home`, `lib/pose/home-compositions.ts` |
| `workshop/` | **핵심 화면.** 포즈·캐릭터·생성 설정, 결과 | `components/pose-editor/AGENTS.md` |
| `characters/` (`new`, `[id]`) | 캐릭터 목록·등록·상세, AI 컨셉아트 | `components/characters`, `lib/generation/AGENTS.md` |
| `gallery/` | 내 결과물 | `lib/data/queries.ts` |
| `me/` | 마이페이지: 플랜·크레딧·사용·결제 내역·탈퇴 | `components/account`, `lib/payments/AGENTS.md` |
| `pricing/` | 요금제와 결제 버튼 — **결제 진입점은 여기 하나** | `components/payments`, `lib/payments/AGENTS.md` |
| `charge/` | `/charge`는 `/pricing`으로 리다이렉트. `success`·`fail`은 결제 팝업 복귀 화면 | `lib/payments/AGENTS.md` |
| `feed/[id]/` | 공개 결과물·자세 공유 링크(noindex) | `lib/server/feed.ts` |
| `policy/` (terms, privacy, refund, cookies, photo) | 법정 고지, 비로그인 공개 | `lib/legal/AGENTS.md` |
| `admin/` (generations, payments) | 관리자 화면, 각 페이지에서 `isAdmin` 게이트(새 관리자 페이지도 반드시) | `app/api/AGENTS.md` |
| `studio/new-rig/` | 신규 리그 실험 작업실(기존 작업실과 별개) | `components/pose-editor/AGENTS.md` |

## 규칙

- 서버 컴포넌트가 기본. 상호작용이 필요한 부분만 `"use client"` 컴포넌트로 분리한다.
- 로그인 사용자 데이터는 `lib/data/queries.ts`의 쿼리 키를 재사용한다(같은 데이터를 페이지마다 따로 fetch하지 않는다).
- 페이지 제목은 `metadata`로, 형식은 `"<이름> | 클릭툰"`. 공개 페이지는 `alternates.canonical`을 단다.
- 사용자에게 돈·크레딧을 보여 주는 문구는 `lib/quota.ts`(`balanceLabel`, `PRICE_NOTE`)를 재사용한다.
- 결제·잔액 상태가 필요한 페이지는 `force-dynamic`.

## 같이 바꿀 것

- 새 공개 페이지: `proxy.ts`의 `PUBLIC_PREFIXES`, `app/sitemap.ts`.
- 메뉴 위치가 바뀌면 `components/nav.tsx`, `components/profile-menu.tsx`, `components/footer.tsx`.
