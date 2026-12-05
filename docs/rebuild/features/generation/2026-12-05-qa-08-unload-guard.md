# QA-08 이미지 생성 요청 중 브라우저 이탈 확인

2026-12-05 · 브랜치 `fix/qa-08-unload-guard`(QA-04 브랜치 위에 쌓음) · 관련: [QA 백로그](../../common/2026-12-05-ai-qa-backlog.md) QA-08, [QA-04 앱 확인 창](2026-12-05-qa-04-app-confirm-dialog.md)

## 문제

생성 버튼을 누른 직후, 서버가 작업을 접수해 작업 ID를 돌려주기 전에 탭을 닫거나 새로고침하면 아무 경고 없이 페이지가 사라졌다. 이 구간의 요청은 서버에 도착했는지(차감·접수됐는지) 사용자가 알 수 없고, 돌아와도 복구할 작업 ID가 없다. 작업 ID를 받은 뒤에는 전역 Provider가 복구하므로 문제가 없다.

## 원인 분석

| 원인 | 근거 |
| --- | --- |
| 앱 어디에도 `beforeunload` 리스너가 없다. | 수정 전 `grep -rn beforeunload app components lib` 0건 |
| 작업 ID를 받기 전 상태(`requesting`)는 작업실 페이지의 메모리에만 있다. 캡처 업로드와 `/api/generate` 응답을 기다리는 동안이다. | `app/(app)/workshop/page.tsx` 185행 `requesting`, 979–1029행(생성), 1036–1065행(품질 재시도) |
| 작업 ID는 `GenerationProvider.start()`가 받는다. 기존에는 `setActive` 뒤 렌더 후 effect에서 localStorage에 썼다. `start()` 직후 새로고침하면 저장 전일 수 있었다. | `components/generation-provider.tsx` 수정 전 67행 effect, 111–115행 `start` |
| 접수 후에는 저장된 작업 ID로 새로고침 뒤에도 복구한다. | 같은 파일 66행 `setActive(readStored())` |

## 해결 방안

### 정책(결정)

| 구간 | 이탈 확인 | 이유 |
| --- | --- | --- |
| 생성 버튼 → 캡처 → 프레임 밖 확인 창 | 없음 | 아직 아무것도 보내지 않았다. 떠나도 잃는 것이 없다. |
| 요청 전송 → 작업 ID 수신(`requesting`) | **켬** | 접수 여부를 잃을 수 있는 유일한 구간이다. |
| 작업 ID 수신 후(대기·생성 중) | 없음 | 작업은 서버에서 계속되고, 작업 ID가 저장돼 다시 열면 복구·알림된다. 1~2분 동안 계속 경고하면 사용자를 붙잡기만 한다. |
| 성공·실패·화면 이탈(언마운트) | 끔 | `requesting`이 false가 되거나 effect 정리에서 리스너를 지운다. |

앱 안 이동(Next 라우팅)은 막지 않는다. 접수 전 요청은 이동해도 진행되고, 접수되면 전역 Provider가 이어받는다.

### 구현

- `lib/ui/unload-guard.ts`: React와 무관한 `preventUnload`(표준 `preventDefault` + 옛 브라우저용 `returnValue = ""`)와 `attachUnloadGuard(target)`(켜고 끄는 함수 반환).
- `lib/ui/use-unload-guard.ts`: `useUnloadGuard(active)` — `active`인 동안만 `window`에 붙이고, false가 되거나 언마운트되면 뗀다.
- `app/(app)/workshop/page.tsx`: `useUnloadGuard(requesting)`. 생성과 품질 재시도 모두 `requesting`을 쓰므로 둘 다 보호된다.
- `components/generation-provider.tsx` `start()`: 작업 ID를 **즉시** localStorage에 쓰고 상태를 바꾼다. 작업실은 `start()`가 끝나면 곧바로 `requesting`을 내려 보호를 끄는데, 그 사이에 새로고침해도 작업을 찾게 하려는 것이다.

### 브라우저 한계(모바일)

- 경고 문구는 브라우저가 정하며 바꿀 수 없다.
- 사용자가 페이지와 상호작용한 적이 없으면 뜨지 않는다. 생성 버튼을 눌렀으므로 보통은 조건을 만족한다.
- 모바일, 특히 iOS Safari에서는 `beforeunload`가 호출되지 않거나 무시될 수 있다. 앱 전환 후 시스템이 탭을 종료하는 경우도 막지 못한다([MDN 사용 참고](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event#usage_notes)).
- 그래서 이 확인은 보조 수단이다. 접수 후 복구(저장된 작업 ID)가 주된 보호이고, 접수 전 이탈로 결과를 모르게 된 경우는 서버 쪽 기록(내 작품·사용량)으로 확인한다.

## 측정 방법과 성과

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 리스너 켜기·끄기 | `node --test scripts/test-unload-guard.cjs` — 붙이면 `beforeunload`가 `defaultPrevented`·`returnValue = ""`, 떼면 그대로 통과 | 통과 |
| 보호 구간 | 같은 테스트 — 작업실이 `useUnloadGuard(requesting)`를 쓰고, Provider `start()`가 `setActive`보다 먼저 저장 | 통과(3/3) |
| 타입·린트 | `npx tsc --noEmit`(`.next/types/` 기존 오류 제외), `npm run lint` | 오류 없음 |
| 전체 테스트 | `npm test` | 252개 중 248 통과. 실패 4개(`test-guest-editor`, `test-pose-control-panel`, `test-ultimate-handle-ui`, `test-ultimate-pose-storage`)는 `localhost:1059` 개발 서버가 필요한 브라우저 테스트로, 서버 없이 실행해 접속 실패 |

**검증하지 못한 것:** 이 작업 트리에는 env 파일이 없어 실제 브라우저에서 경고창을 띄워 보지 못했다. 생성 요청은 유료 호출이라 실행하지 않았다.

## 남은 일

- 수동 검수(유료 호출 승인 후 또는 시연 모드): 생성 직후 새로고침 → 경고창, 작업 ID 수신 후 새로고침 → 경고 없이 대기 화면 복구, 요청 실패(예: 이용 한도) 후 새로고침 → 경고 없음, 앱 안 이동 → 경고 없음. PC Chrome·Safari, Android Chrome, iOS Safari 각각. 네트워크를 느리게(DevTools throttling) 해야 접수 전 구간을 잡기 쉽다.
- 접수 후에도 경고할지는 정책으로 "하지 않음"으로 정했다. 사용자 피드백으로 바뀌면 `useUnloadGuard(requesting || generating)`으로 넓힌다.
- 접수 전에 탭을 닫아 결과를 모르게 된 경우를 재진입 때 알려 줄지(예: 최근 생성 목록 확인 안내)는 별도로 정한다.
