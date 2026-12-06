[피드·갤러리 README](README.md) · 앞선 작업: [인기 차트 공개 저장 자세·스켈레톤](2026-12-05-popular-chart-saved-skeleton.md)

# 기본 포즈는 서버 상태와 함께 보인다 (2026-12-06)

## 문제

인기 차트의 기본(추천) 구도가 서버 순위보다 먼저 보인다는 요청이었다. 코드를 보면 홈 인기 차트(`components/home/popular-poses.tsx`)는 이미 `chartPhase`로 응답 전에 스켈레톤을 그리고 있었다. 남은 결함은 두 가지였다.

1. `chartRows`가 상태를 모른다. 호출하는 쪽이 빈 배열을 넘기면 로딩 중에도 추천 구도 10개를 만든다. 화면 쪽 분기에만 기대고 있었다.
2. 요청이 실패해도 "아직 이 기간에 좋아요를 받은 공개 자세가 없어…"라는 빈 응답용 안내가 나온다. 실패인지 비어 있는지 구분되지 않는다. 결과 탭은 실패해도 "공개 결과가 없어요"로 보인다.

작업실 자세 탭(`components/pose-editor/workshop/pose-tab.tsx`)은 바꾸지 않았다. 프리셋은 서버가 채우는 빈자리가 아니라 목록의 본체이고, 서버 상태에 기대는 부분은 ★내 자세뿐이라 같은 결함이 아니다.

## 해결

- `components/home/popular-rows.ts`
  - `chartStatus(hydrated, query)`: `loading`(수화 전·응답 전) / `ready`(항목이 있거나 빈 응답, 재조회 실패 시 마지막 순위 유지) / `error`(실패, 캐시 없음).
  - `chartRows(entries, kind, resultInfo, status = "ready")`: `loading`이면 행을 만들지 않는다. `ready`는 순위 행 뒤에 빈자리만 기본 구도로 채운다(순위 행을 밀어내지 않고 순위를 받지 않는다). `error`는 기본 구도만 낸다. 순위 규칙의 단일 출처는 이 함수다.
  - `chartNote(status, kind, measured, rowCount)`: 안내 문구. 오류는 "순위를 불러오지 못해 기본 구도를 보여 드려요."(결과 탭은 기본 구도가 없어 "순위를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.").
- `components/home/popular-poses.tsx`: 상태를 `chartRows`에 넘기고 안내를 `chartNote`로 그린다. 스켈레톤은 기존 `ChartSkeleton`(큰 카드 + 40px 행 10개)이라 레이아웃이 움직이지 않는다.
- 공개 응답은 바뀌지 않는다. `user_id`·`character_id` 등 새 필드는 없다.

## 검증

- `scripts/test-popular-chart.cjs`에 순수 로직 테스트 추가: loading은 빈 행(항목을 넘겨도), ready는 순위 행 먼저·기본 구도는 빈자리만(순위 없음), error는 기본 구도만, `chartStatus`·`chartNote` 분기.
- `npx tsc --noEmit` 오류 없음, `npm run lint` 통과, `npm test` 328건 통과.
- 포트 1072 개발 서버의 서버 HTML에 스켈레톤 문구만 있고 추천 구도 문구는 없었다. 오류·모의 응답의 브라우저 확인은 하지 않았다.
