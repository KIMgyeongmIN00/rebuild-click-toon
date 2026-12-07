# sunburst 기본 모델과 투명 배경 선택

2026-12-06 · 브랜치 `feat/sunburst-transparent-option` · 근거: [이미지 모델 비교](verification/2026-12-06-image-model-2-6/README.md), [todo-details](todo-details.md)

## 바뀐 것

- 기본 이미지 모델이 `gpt-image-2`에서 `gpt-image-2.6-sunburst`로 바뀐다(`lib/providers/models.ts`). `OPENAI_IMAGE_MODEL`이 있으면 그 값이 이긴다.
- 작업실 배경이 자동·흰색 2택(스위치)에서 자동·흰색·투명 3택(라디오 카드)이 된다. `PoseState.background`에 `"transparent"`를 더했다. 옛 값과 값 없음은 그대로 읽힌다.
- `lib/providers/openai.ts`는 `gpt-image-2` 계열 모델에 배경을 항상 명시한다(`backgroundParams`).

| 선택 | API로 보내는 값 |
| --- | --- |
| 투명 | `background: "transparent"`, `output_format: "png"` |
| 흰색 | `background: "opaque"` |
| 자동 · 값 없음(옛 장면) | `background: "opaque"` |

`gpt-image-2` 계열이 아닌 모델에는 두 필드를 보내지 않는다. 컨셉아트(`generateConcept`)는 배경 선택이 없어 바꾸지 않았다.
- 프롬프트 BACKGROUND 문단: 투명은 "배경은 완전히 투명, 배경막·바닥·바닥 그림자 없음, 인물은 완전히 불투명"이라고 쓴다. 선화는 "on a transparent background"로 쓰고, 생성 전 분석의 배경 제안은 흰색과 같이 걸러 낸다. 자동·흰색 문장은 그대로다.
- 원가표에 `gpt-image-2.6-sunburst`(표준 단가: 텍스트 입력 $5, 이미지 입력 $8, 이미지 출력 $30 / 1M)를 더하고 `RATE_VERSION`을 `public-standard-2026-12-06`으로 올렸다. **`gpt-image-2` 항목은 바꾸지 않았고 아직 절반(Batch) 단가다.**

## 운영 확인 (2026-12-07)

코드 기본값은 `gpt-image-2.6-sunburst`다. 운영 Worker의 바인딩 목록에 `OPENAI_IMAGE_MODEL`이 없었고, 모델이 기록된 최근 완료 작업 20건 중 최신 18건이 Sunburst였다. 나머지 두 건은 이전 `gpt-image-2` 기록이다. 최신 Sunburst 완료 작업의 생성 시각은 17:42 KST였다. [기본값](../../../../lib/providers/models.ts) · [모델 적용 코드](../../../../lib/providers/openai.ts)

이 문서의 2026-12-06 원가표에 관한 기록 이후, 2026-12-07 후속 작업에서 `gpt-image-2` 가격을 표준 단가로 갱신했다. [후속 작업 기록](../feed/2026-12-07-small-followups.md)

## 이유

- `gpt-image-2`는 공식 모델 페이지에서 Deprecated로 표시돼 있고, sunburst는 같은 요청의 이미지 출력 토큰이 약 1/4이라 장당 257원 → 88원이다.
- 테스트에서 sunburst는 `background`를 보내지 않으면 흰 배경 요청에도 투명 PNG를 돌려줬다. 그대로 기본값으로 바꾸면 자동·흰색 결과가 달라지므로 불투명을 명시한다. 같은 동작이 사용자가 고를 수 있는 "투명" 기능이 된다.

## 테스트에서 잰 값

- 864×1152(3:4), `background` 미지정: 투명 픽셀 84.6%. 수락·반환 크기 864×1152 PNG.
- 토큰: 텍스트 833 · 이미지 입력 2,240 · 이미지 출력 1,294.
- 결과 경로: 워커는 받은 PNG를 그대로 `image/png`로 올리고 확장자는 응답 MIME에서 정한다(`lib/generation/run.ts`, `image-format.ts`). 다운로드는 이미 PNG 이름으로 받고 갤러리는 서명 URL을 그대로 쓴다. JPEG를 가정하는 코드는 찾지 못했다.

## 아직 확인하지 못한 것

- 작업실에서 투명을 골라 실제로 생성한 유료 확인(알파가 살아 있는지, 바닥 그림자가 남는지, 가장자리 품질).
- 3:4 외 비율(1:1, 4:3, 9:16, 16:9)의 크기 수락과 `opaque` 명시 후 자동·흰색 결과의 모습.
- 투명 PNG가 갤러리·창작마당 어두운 배경 위에서 어떻게 보이는지(체커보드 없이 앱 배경색이 비친다).
