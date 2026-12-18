# 성능 최적화 사전 조사와 전후 측정

적은 날: 2026-12-16

먼저 **홈 구도 사용 횟수 조회에서 공유 작품 키를 제외할 수 있는지** 검증한다. [피드 API](../../../app/api/feed/route.ts)는 이미 공유 작품마다 `uses`를 반환하고 [화면](../../../components/home/composition-feed.tsx)은 이 숫자를 우선한다. 현재 별도 집계에도 같은 작품의 키를 붙인다. 이 중복을 줄이는 실험은 DB 변경 없이 로컬에서 재현할 수 있다.

## Before · 로컬 기준선

적은 날: 2026-12-16

코드 기준 `128dad55ed6004416366d9a4ef3a70749e7d3fec`, Node.js 23.6.0. 측정 대상 파일은 HEAD와 동일하다. 저장소의 [이전 성능 실험](performance-baseline-2026-11-30.md)은 당시의 결과로 보존한다. 아래 크기는 압축·헤더·네트워크를 제외한 바이트 수다. 실제 이용자 응답 시간, 운영 DB 부하와 비용은 아직 측정하지 않았다.

### 홈 구도 집계

[조회 함수](../../../lib/data/queries.ts)와 [GET 처리기](../../../app/api/compositions/counts/route.ts)를 연결했다. [등록 예시](../../../lib/home/example-feed.ts) 17장의 고유 구도 15개에 합성 공개 결과를 추가했다. 매번 한 번씩 실행했으며 네트워크와 DB는 메모리에서 대체했다. DB가 빈 배열을 반환하므로 사용 횟수는 모두 0이다.

| 누적 공유 결과 | 요청 키 수 | 경로와 쿼리 B | DB 조건 키 수 | 응답 JSON B |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 15 | 282 | 15 | 267 |
| 24 | 39 | 1,434 | 39 | 1,419 |
| 48 | 63 | 2,586 | 50 | 1,947 |
| 60 | 75 | 3,162 | 50 | 1,947 |

- 조회 키에 정렬된 구도 목록이 포함돼 페이지를 붙일 때마다 별도 캐시 항목이 생길 수 있다. 서버는 앞 50키만 조회한다. 60개 사례에서는 25키가 제외된다. 공유 작품은 피드 자체 수치가 있으므로 이 수치만으로 화면 누락 여부를 판단할 수 없다.
- 집계와 인기 조회는 60초 간격이다. [공유 캐시](../../../components/query-provider.tsx)는 30초 뒤 오래된 데이터로 보고 포커스 복귀 시 다시 조회한다. [조회 함수](../../../lib/data/queries.ts)의 `fetch`는 `no-store`를 사용한다. 응답의 캐시 시간만으로 실제 조회 횟수를 추정하지 않는다.
- **실험 목표**는 같은 예시 세트에서 공유 결과 수와 무관하게 15키, 경로 282 B, 빈 집계 응답 267 B를 유지하는 것이다. 이 목표는 0개 사례를 기준으로 정했다. 검색 결과가 없을 때의 추천용 `PRESET_KEYS`는 별도 조회다. 구형 응답에서 `uses`가 빠지는 경우만 필요한 키를 보완하는 방법도 비교한다.

재현은 저장소 루트에서 아래 명령으로 한다. 화면 전체를 렌더링하지 않고 현재 키 구성 규칙을 모사한다. 구현 후에는 키 구성 부분을 실제 변경 함수와 연결하고 브라우저 요청과도 대조한다.

```sh
node <<'JS'
const fs = require('node:fs'), ts = require('typescript')
const load = (path, modules = {}) => {
  const out = {}
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}
  }).outputText
  new Function('exports','require',js)(out,k=>modules[k] ?? {})
  return out
}
const { EXAMPLE_PICTURES } = load('lib/home/example-feed.ts')
const { compositionCountsQuery } = load('lib/data/queries.ts', {
  '@tanstack/react-query':require('@tanstack/react-query')
})
let size, selected
const db = {from:()=>db,select:()=>db,in:(_,keys)=>{selected=keys;return db},
            gt:()=>db,limit:()=>({data:[]})}
const {GET} = load('app/api/compositions/counts/route.ts',{
  'next/server':{NextResponse:{json:x=>x}},
  '@/lib/supabase/server':{serverSupabase:()=>db}
})
global.fetch = async path => {
  size = Buffer.byteLength(path)
  const body = await GET({nextUrl:new URL(path,'http://localhost')})
  return {ok:true,json:async()=>body}
}
const base = [...new Set(EXAMPLE_PICTURES.map(x=>x.key))]
;(async()=>{
  for (const n of [0,24,48,60]) {
    const keys = base.concat(Array.from({length:n},(_,i)=>
      'result:00000000-0000-4000-8000-'+String(i).padStart(12,'0')))
    const data = await compositionCountsQuery(keys).queryFn()
    console.log(n,keys.length,size,selected.length,Buffer.byteLength(JSON.stringify({counts:data})))
  }
})()
JS
```

### 정적 자산

`git ls-files -s`로 추적 여부를 확인하고 아래 경로의 파일 길이를 합산했다. 전체 파일을 한 화면에서 전부 내려받는다는 뜻은 아니다.

| 경로 | 파일 수 | 합계 B | 구분 |
| --- | ---: | ---: | --- |
| `public/ex-feed/*.jpg` | 17 | 1,261,467 | 예시 상세·대표 원본 |
| `public/ex-feed/*-400.webp` | 17 | 629,772 | 카드용 400px |
| `public/ex-feed/*.webp` 중 400px 제외 | 17 | 1,168,238 | 넓은 카드용 |
| `public/styles/thumb/*.jpg` | 17 | 381,335 | 선택 카드용 |
| `public/examples/*.jpg` | 3 | 199,217 | 예시 캐릭터 |
| `public/models/ultimate-bony.glb` | 1 | 2,381,120 | 기본 리그 |
| `public/models/bony.glb` | 1 | 908,232 | 구형 장면 호환 |

```sh
git ls-files -s -- public/ex-feed public/styles/thumb public/examples public/models
python3 - <<'PY'
from pathlib import Path
for d,g in [('ex-feed','*.jpg'),('ex-feed','*-400.webp'),('ex-feed','*.webp'),('styles/thumb','*.jpg'),('examples','*.jpg'),('models','*.glb')]:
    files=[f for f in (Path('public')/d).glob(g) if g!='*.webp' or not f.name.endswith('-400.webp')]
    print(d,g,len(files),sum(f.stat().st_size for f in files))
    if d=='models': print([(f.name,f.stat().st_size) for f in files])
PY
```

## 구현과 측정 순서

적은 날: 2026-12-16

| 순서 | 가설과 실험 | 판정 |
| --- | --- | --- |
| 1. 구도 집계 | 먼저 공유 결과·저장 자세 혼합, 실제 값 0·양수·누락, 예시 중복, 검색 결과 0건의 기대값을 테스트로 고정한다. 이후 조회 키만 변경한다. | 표시 수·정렬·추천·페이지 커서가 같아야 한다. 예시가 고정된 0→24→48→60 구간에서 집계 키 종류와 요청 크기를 비교한다. |
| 2. 재조회 | 같은 탭에서 5분 동안 대기, 15초·45초 시점 포커스 복귀, 좋아요 직후 갱신을 각각 재현한다. 인기 순위와 사용 횟수를 분리해 호출 횟수와 변경 반영 지연을 측정한다. | 새로고침 주기 변경은 데이터 최신성 기준을 먼저 정한 뒤 비교한다. 계정 전환 시 이전 사용자의 캐시가 남으면 채택하지 않는다. |
| 3. 이미지 | 정적 썸네일과 [공개 결과 표시용 사본](../features/feed/todo-details.md#이미지-전송량)을 분리한다. 같은 카드 목록에서 선택된 이미지 폭, 실제 수신 바이트, 첫 표시와 캐시 적중을 비교한다. | 원본·생성 입력은 보존한다. 비공개 전환·삭제 검증이 끝날 때까지 캐시 보관 시간을 늘리지 않는다. 사본 부재 시 동작과 화질을 확인한다. |
| 4. 작업실 | 홈에서 즉시 진입과 5초 대기 후 진입을 분리한다. 빈 장면·구형·혼합 장면에서 GLB 요청, 캔버스 표시, 첫 관절 조작 반영, 캡처 가능 시점을 구분한다. | 빈 기본 장면에서 구형 GLB 요청 0건을 확인한다. 구형 장면 복원·캡처 실패나 조작 지연 악화가 있으면 되돌린다. |

- **기존 회귀 검사** — `node --test --test-concurrency=1 scripts/test-{example-card-images,feed-pagination,feed-card-box,feed-suggestions,popular-chart}.cjs` 결과 31건 통과, 실패·건너뜀 0건. 새 집계 키 규칙은 아직 검증하지 않았다.
- **구현 직전 추가 측정** — 격리된 로컬 production 빌드에 합성 데이터, 동일 글꼴과 브라우저를 고정하고 서버·브라우저 모두 외부 통신을 차단한다. [Lighthouse](../../../scripts/perf-lighthouse.cjs), [홈 전환](../../../scripts/perf-home-workshop.cjs), [모델 조회](../../../scripts/perf-workshop-models.cjs)를 각각 5회씩 실행한다. 모바일·데스크톱과 캐시 상태별로 원시값과 중앙값·범위를 보존한다. 390px 실화면 검수는 모델 측정의 412px와 분리한다. 이번 조사는 메모리·파일 측정만 수행했다.
- **중간 기록** — 캐시 또는 조회 방식이 바뀌거나 측정 변동이 크면 해당 변경만 분리해 다시 잰다. 영향을 준 변수·변경 커밋·동일 조건 재현 여부를 기록한다.
- **최종 기록** — 동일한 시나리오에 대해 전후 절대값·차이·변화율, 테스트 결과, 회귀·롤백 판단을 남긴다. 원시 로그는 `artifacts/performance/`에 저장하고 식별 정보와 비밀값을 제외한다. 실사용 지표는 수집 동의와 대상 범위를 먼저 정하고 화면·기기별 표본 수와 LCP·INP·CLS의 75백분위를 별도로 기록한다.

| 측정 항목 | Before | 중간 | To-be 실측 | 판정 |
| --- | --- | --- | --- | --- |
| 합성 60개 집계 경로 / DB 조건 / JSON | 3,162 B / 50키 / 1,947 B | 필요시 | 미측정 | 대기 |
| 세션별 조회 횟수·최신성 | 구현 전 추가 측정 | 필요시 | 미측정 | 대기 |
| 화면별 이미지 전송량·LCP·CLS | 구현 전 추가 측정 | 필요시 | 미측정 | 대기 |
| 작업실 모델 요청·첫 조작·캡처 준비 | 구현 전 추가 측정 | 필요시 | 미측정 | 대기 |
