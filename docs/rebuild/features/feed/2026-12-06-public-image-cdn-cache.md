# 공개 그림 CDN 캐시 (2026-12-06)

## 현행 공개 철회 기준

적은 날: 2026-12-18

Worker가 저장된 200 사본을 읽거나 조건부 304를 보내기 전에 공개 상태를 확인한다. 이미지 포함 공개 자세에 연결된 작품은 소유자도 일치해야 한다. 내부 사본의 보관 기한은 3,600초이고 외부 200·304는 `private, max-age=300, must-revalidate`다. 철회 뒤 Worker에 닿은 요청은 404다. 이미 받은 브라우저 사본은 최대 300초 동안 재사용할 수 있다. Worker 앞에서 캐시를 강제하는 규칙은 사용하지 않는다. [합성 검증과 운영 확인 절차](../../common/sprint-CH.md)를 참고한다.

아래는 2026-12-06의 도입 기록이다. 당시의 외부 캐시 헤더와 선택적 캐시 규칙은 현재 적용 기준에서 제외했다.

## 원인
`/api/public-images/{saved|result}/{id}`는 확장자가 없는 주소라 Cloudflare가 기본으로 캐시하지 않는다. 또 응답이 `max-age=300`뿐이라 브라우저만 5분 쓰고, 다른 방문자는 매번 Worker → DB 확인 → Storage 다운로드를 거쳤다. 피드·인기·작가 프로필이 이 그림을 24개씩 부르므로 CDN 적중이 없다는 점이 가장 큰 비용이었다.

## 해결
라우트가 Workers Cache API(`caches.default`)를 직접 쓴다(코드로 가능, 대시보드 변경 없음). `@opennextjs/cloudflare` 1.20.16도 같은 전역 `caches.default`를 쓰고, 운영은 커스텀 도메인(`app.clicktoon.site`)이라 동작한다.

1. 키는 `kind`+`id` 경로뿐이다(쿼리·쿠키·사용자 id 없음).
2. 적중하면 공개 여부 확인과 Storage 호출 없이 바로 답한다. `If-None-Match`가 ETag와 같으면 304.
3. 미적중이면 지금처럼 공개 확인 → Storage 스트림 → 200만 `after()`로 엣지에 저장한다. 404·304는 저장하지 않는다.
4. `caches`가 없는 곳(`next dev`)에서는 엣지 단계를 건너뛴다.

## 헤더 (`lib/feed/public-images.ts`의 상수)
| 응답 | Cache-Control |
| --- | --- |
| 200·304 | `public, max-age=300, s-maxage=3600, stale-while-revalidate=60` (`PUBLIC_IMAGE_CACHE_CONTROL`) |
| 404 | `private, no-store` (`PUBLIC_IMAGE_ERROR_CACHE_CONTROL`) |

`immutable`은 쓰지 않는다. 그림 바이트는 id마다 바뀌지 않지만 공개 여부는 바뀌기 때문이다. ETag·304, 허용 타입(webp/png/jpeg), `nosniff`, CSP는 그대로다. 응답이 요청 헤더에 따라 달라지지 않으므로 `Vary`는 없다.

## 트레이드오프
엣지 사본은 신선한 동안 공개 확인 없이 나간다.
- 비공개로 바꾼 그림은 엣지 사본이 남은 동안(최대 `s-maxage` 3600초 + stale 60초) 주소를 아는 사람에게 계속 보일 수 있다. 브라우저 사본은 최대 5분이다. 목록·상세 API는 바로 숨기므로 주소를 이미 가진 경우에만 해당한다.
- 다시 공개한 그림은 이전에 엣지에 없었다면 즉시 보인다. 404는 저장하지 않기 때문이다.
- 퍼지는 하지 않는다. 지연은 위 시간이다.
- 1시간으로 정한 이유: 그림 요청이 피드 1화면당 24개라 적중률이 가장 큰 이득이고, 비공개 직후 노출은 "주소를 아는 사람이 한 시간 안에 접근"으로 제한된다. 더 엄격히 하려면 `PUBLIC_IMAGE_EDGE_MAX_AGE`를 줄인다(예: 600).
- 엣지는 데이터센터별 캐시라 사본이 지역마다 따로 쌓인다. 한 곳에서 막혀도 다른 곳 사본이 같은 시간 남는다.
- `stale-while-revalidate`는 브라우저·일반 CDN 힌트이고, Cache API 사본에는 효과가 없다. 노출 최대치에 60초가 더해진다고 본다.

## 측정
- 로컬(`next dev`, 포트 1074): 공개 result 그림 200 `public, max-age=300, s-maxage=3600, stale-while-revalidate=60`, ETag 있음, `If-None-Match` 304 확인, 없는 id는 404 `private, no-store`. 로컬에는 `caches.default`가 없어 엣지 적중은 단위 테스트의 가짜 캐시로만 확인했다(`scripts/test-public-image-privacy.cjs`).
- 운영 CDN 적중률·지연은 여기서 접근할 수 없어 측정하지 못했다. 배포 후 같은 주소를 두 번 받아 두 번째 응답이 Storage 호출 없이 빠른지(Workers Logs의 subrequest 수) 확인해야 한다.

## 사용자 승인 필요 항목 (이 작업에서는 하지 않음)
코드만으로 충분하므로 Cloudflare 설정 변경은 필수가 아니다. 선택으로, Worker 앞단(Cloudflare 캐시 단계)에서도 막고 싶다면 다음 Cache Rule을 사용자가 승인해 추가한다.
1. Cloudflare 대시보드 → `clicktoon.site` → Caching → Cache Rules → Create rule.
2. 표현식: `starts_with(http.request.uri.path, "/api/public-images/")`.
3. Cache eligibility: Eligible for cache. Edge TTL: "Use cache-control header if present, bypass cache if not". Browser TTL: Respect origin.
4. 쿼리 문자열은 캐시 키에서 무시하도록 한다(`Cache key → Ignore query string`).
이 규칙을 켜면 Worker 실행 자체도 줄지만, Cache API 사본과 별개의 층이라 비공개 노출 시간이 `s-maxage`만큼 한 번 더 겹칠 수 있다. 켜기 전에 판단이 필요하다. 배포도 사용자가 요청할 때만 한다.
