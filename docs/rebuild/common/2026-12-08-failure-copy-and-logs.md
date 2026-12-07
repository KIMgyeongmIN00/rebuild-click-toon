# 실패 안내 문구와 개발 로그

2026-12-08

## 원인

- 사용자 문구가 API 라우트와 화면에 흩어져 있었고 말투가 섞여 있었다(`~습니다`, `~어요`, 영어).
- 일부 화면은 서버의 `error` 값을 그대로 보여 줘서 `unauthorized` 같은 개발용 문자열이 보일 수 있었다.
- 사진 자세 분석 실패와 생성 전 분석 실패의 원인이 로그에 남지 않았다.

## 기준

| 대상 | 위치 | 규칙 |
| --- | --- | --- |
| 사용자 문구 | `lib/ui/friendly-error.ts` | API와 화면이 같은 목록을 쓴다. 해요체로 무슨 일이 있었고 무엇을 하면 되는지 말한다. |
| 서버 응답을 화면에 보일 때 | `serverMessage(status, body, fallback)` | 목록에 있는 문구만 보여 준다. 그 밖의 값은 `fallback`, 401은 로그인 안내. |
| 개발 로그 | `lib/server/log.ts`의 `logFailure(scope, error, ids)` | `[scope]`와 연결 ID, 오류 이름·메시지·상태·코드·요청 ID·호출 위치. 키·토큰·이메일·이미지 데이터·URL 쿼리·DB 접속 문자열은 가린다. |

예외: 관리자 화면과 QStash·리퍼 콜백은 운영자와 기계가 읽으므로 원문을 둔다. 닉네임 규칙 문구는 `lib/feed/creator.ts`에 있다. 결제 알림(`payapp/feedback`) 로그는 기존 형식을 유지한다. `scripts/test-friendly-error.cjs`가 라우트와 화면에 한글 실패 문구를 직접 쓰는 것을 막는다.

## 실패를 찾는 순서

Cloudflare Workers 로그에서 `[scope]`로 찾는다.

| 증상 | scope | 함께 남는 값 |
| --- | --- | --- |
| 사진 자세 분석 실패 | `reference-pose analysis failed` | `traceId`, `model`, `stage`(observe·estimate·solve) |
| 이미지 생성 실패 | `jobs run generation failed` | `generationId`, `retried`, `finalAttempt` |
| 생성 전 분석 미사용 | `[generation] pre-analysis` | `outcome`, `reason`, `overrides` |
| 장부 기록 실패 | `ai call audit write failed` | `operation`, `eventId`, DB 코드 |

`traceId`·`generationId`는 `/admin/ai-usage`에서 같은 값으로 조회한다.

## 함께 고친 것

- 캐릭터 설정 값이 잘못되면 500이 아니라 400과 안내 문구를 준다.
- 호출별 기록을 위해 SDK 자체 재시도를 끄면서 타임아웃·409 재시도가 사라진 것을 `withRetry`에 되돌렸다(3회). 429·5xx·연결 오류의 최대 시도는 9회에서 3회가 됐다. 비용과 대기 시간을 줄이는 쪽으로 유지한다.
