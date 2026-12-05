[루트 AGENTS.md](../../../../AGENTS.md) · [피드 README](README.md) · [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md#qa-09-내-작품-카드와-상세에서-원본-다운로드)

# QA-09 내 작품 카드와 상세에서 원본 다운로드

## 문제

내 작품(`/gallery`)에서는 결과 이미지를 파일로 받을 방법이 없었다. 카드 전체가 상세(크게 보기)를 여는 버튼 하나였고, 상세에도 내려받기가 없었다. 작업실 결과 위에서만 내려받을 수 있어서, 예전 결과를 받으려면 작업실로 돌아가야 했다.

## 원인 분석

- [gallery/page.tsx](../../../../app/(app)/gallery/page.tsx)의 카드는 `<button>` 하나가 이미지·이름·공개 배지를 모두 감쌌다. 이 안에 버튼을 하나 더 넣으면 HTML에서 허용하지 않는 중첩 버튼이 되고, 클릭이 상세 열기로 번진다.
- 작업실의 내려받기는 [result-toolbar.tsx](../../../../components/pose-editor/workshop/result-toolbar.tsx)의 `downloadAsPng(url, filename)`이었다. 이미지를 받아 캔버스에 다시 그려 PNG로 저장하고, 실패하면 원본 링크를 그대로 저장한다. 파일 이름은 작업실 페이지 안의 `resultFileName()`이 `캐릭터이름-번호.png` 형식으로 만든다(번호는 브라우저 `localStorage` `clicktoon:download-count:<이름>`).
- 목록 API(`GET /api/generations`)의 `result_url`은 1시간짜리 서명 URL이다. 목록을 오래 열어 두면 만료된다. 이 URL로 받으면 스토리지 오류 응답이 내려오고, 작업실 방식은 이때 오류 본문을 파일로 저장하게 된다.
- 상세 API(`GET /api/generations/:id`)는 서버에서 소유자를 확인한 뒤 원본 서명 URL을 새로 발급한다. 남의 작품이나 완료되지 않은 작품이면 404나 `result_url: null`을 준다.

## 해결 방안

- **공용 helper** [lib/ui/download-image.ts](../../../../lib/ui/download-image.ts)를 새로 만들었다.
  - `downloadAsPng`: 작업실 함수를 동작을 바꾸지 않고 옮겼다. `result-toolbar.tsx`는 이 함수를 다시 내보내기만 하므로 작업실 코드는 그대로다.
  - `downloadBaseName(names)`, `nextDownloadFileName(base, storage)`: 작업실과 같은 파일 이름 규칙이다. 이름을 `_`로 잇고 파일 시스템 금지 문자를 지운 뒤 40자로 자른다. 이름이 비면 `클릭툰`을 쓰고, 같은 `localStorage` 키로 번호를 센다. 삭제된 캐릭터에 표시되는 `(삭제됨)`은 파일 이름에 넣지 않는다.
  - `downloadGenerationResult(id, filename)`: 누를 때마다 상세 API로 서명 URL을 새로 받는다. 소유자 확인은 서버가 하므로 목록 URL이 만료돼도 받을 수 있다. 응답을 확인해서 원본이 없거나(404, `null`, 스토리지 400·404) 만료됐으면 `missing`, 네트워크·서버 오류나 이미지가 아닌 응답이면 `failed`를 돌려준다. 두 경우 모두 파일을 저장하지 않는다. PNG로 다시 그리지 못하는 이미지는 받은 원본 바이트를 그대로 저장한다.
- **카드** 바깥을 `relative` 컨테이너로 감쌌다. 상세를 여는 카드 버튼과 내려받기 아이콘 버튼은 형제로 둔다. 아이콘 버튼은 오른쪽 위에 `absolute`로 놓고, 공개 배지는 왼쪽 위에 그대로 둔다. 키보드 순서는 카드 버튼 다음 아이콘 버튼이다. `aria-label`은 `<캐릭터이름> 원본 내려받기`로 했다. 클릭은 `stopPropagation`하고, 받는 동안에는 비활성 상태에서도 `pointer-events`를 유지해 아래 카드로 클릭이 새지 않게 했다. 모양은 `Button` secondary를 썼다. 40×40px(`h-10 w-10`), `rounded-md`, `surface` 반투명 배경이고 lucide `Download` 아이콘이다.
- **상세(크게 보기)** 정보 줄 아래에 `원본 내려받기` 버튼(`Button` secondary `size="lg"`, 높이 40px, 아이콘 앞 `ps-3 pe-4`)을 넣었다. 받는 동안에는 `내려받는 중…`으로 바뀌고 비활성이 된다.
- **오류 안내**는 기존 sonner 토스트로 한다. `missing`이면 "원본 이미지를 찾을 수 없어요. 새로고침 후 다시 시도해 주세요.", `failed`면 "이미지를 내려받지 못했어요. 잠시 후 다시 시도해 주세요."를 띄운다.
- 새 API 라우트나 DB 변경은 없다. 브라우저는 Supabase에 쓰지 않는다.

## 측정 방법과 성과

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 타입 | `npx tsc --noEmit` | 통과(`.next/` 생성 타입의 기존 오류 외 없음) |
| 린트 | `npm run lint` | 통과 |
| 단위 테스트 | `npm test` | 230개 중 226개 통과. 실패 4개는 `localhost:1059` 개발 서버가 필요한 브라우저 테스트다. 같은 4개를 `TEST_BASE_URL=http://localhost:1062`로 따로 돌려 4/4 통과했다 |
| 새 테스트 | `scripts/test-download-image.cjs` 7개 | 파일 이름 규칙(중복 이름, 금지 문자, 40자, `(삭제됨)`·빈 이름 → `클릭툰`), 이름별 번호와 작업실과 같은 키, 저장소 차단 시 1부터 시작, 상세 API 호출 경로, `null`·404·만료(스토리지 400) → `missing`, 500·오프라인·HTML 응답 → `failed`를 모두 통과 |
| 브라우저 | `next dev --webpack -p 1062`, 시스템 Chrome 헤드리스(Playwright). `/gallery`는 로그인 보호 경로여서, 커밋하지 않는 임시 공개 경로에서 갤러리 페이지를 다시 내보냈다. `/api/generations`, `/api/generations/:id`, 스토리지 응답은 가짜로 바꿔 끼웠다. 1280px와 390px에서 확인했다 | 두 폭 모두 아래 결과가 같았다 |

브라우저에서 확인한 내용(1280px, 390px):

- 버튼 안 버튼·링크 중첩 0개. 카드 아이콘 버튼 40×40px, 상세 버튼 높이 40px.
- 카드 아이콘 클릭 시 `카일-1.png`를 받고 상세는 열리지 않는다(dialog 0). 받은 파일의 첫 바이트는 PNG 시그니처(`89504e47…`)다. 원본은 JPEG였고 PNG로 다시 그려졌다.
- 키보드로 카드 버튼에서 Tab을 누르면 `카일 원본 내려받기`로 이동하고, Enter로 `카일-2.png`를 받는다. 이때도 상세는 열리지 않는다.
- `(삭제됨)` 카드는 `클릭툰-1.png`로 받는다.
- 만료(스토리지 400)와 없는 원본(상세 API 404)은 각각 토스트를 띄운다. 파일은 저장되지 않고 상세도 열리지 않는다.
- 상세의 `원본 내려받기`는 `카일-3.png`로 받는다. 번호는 카드에서 받은 것과 이어진다.
- 내려받을 때마다 `/api/generations/:id`를 한 번 호출해 서명 URL을 새로 받는다.

확인하지 못한 것:

- 실제 로그인 계정과 운영 스토리지(Supabase 서명 URL, CORS)로 받는 경로. 작업실이 같은 서명 URL을 `fetch`하고 있어 같은 조건이라고 보지만, 이번에 직접 실행하지는 않았다.
- iOS Safari·Android Chrome의 실제 저장 동작(`a[download]`와 blob URL). 헤드리스 Chrome에서만 확인했다.
- 작업실 내려받기의 회귀. 함수 본문을 그대로 옮기고 다시 내보내기만 했으며, 타입 검사와 기존 작업실 브라우저 테스트 4개 통과까지만 확인했다.

## 남은 일

- 작업실 `app/(app)/workshop/page.tsx`의 `resultFileName()`에 같은 이름 규칙이 아직 따로 있다. 이번 작업 범위에서 그 파일은 고치지 않았다. 다음에 작업실을 고칠 때 `downloadBaseName`·`nextDownloadFileName`으로 바꾸면 규칙이 한곳에 모인다.
- PNG로 다시 그리지 못해 원본 바이트를 저장할 때 원본이 PNG가 아니어도 확장자는 `.png`다. 원본 확장자는 모델 응답 형식을 따른다(`lib/generation/run.ts`). 브라우저가 읽을 수 있는 이미지는 PNG로 다시 그려지므로, 이 경우는 디코딩에 실패한 이미지에서만 생긴다.
- 내려받기가 끝났다는 토스트는 띄우지 않는다. 작업실과 맞춘 것으로, 브라우저의 다운로드 표시로 대신한다.
- 백로그 QA-09 체크와 피드 README 문서 목록 추가는 공용 색인을 관리하는 쪽에서 반영한다.
