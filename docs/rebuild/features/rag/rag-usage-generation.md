# 생성 단계의 RAG

**확정.** 운영 서비스에서 RAG가 활성화되어 있다(2026-12-09 사용자 확인). `GENERATION_RAG`가 `true`일 때 이 경로가 켜지며, 운영의 개별 플래그 값은 별도 확인하지 않았다. 검색하는 참고는 **사용자가 만들려는 이미지와 같은 의도(구도, 모델 포즈)의 이미지**다. 캐릭터 외형과 스타일은 기존 전용 입력에서 가져온다. [기존 입력 순서](../../../../lib/providers/AGENTS.md)

1. 현재 작업실 캡처에서 포즈·구도 요약을 만든다. 분석 RAG와 같은 입력이면 이미 만든 질의 임베딩을 재사용한다. [검색 코드](../../../../lib/rag/runtime.ts)는 공용 RPC에 `p_min_similarity=-1`을 보내 상위 3개를 조회하고, 앱에서 **cosine 유사도 0.85 이상**을 적용한다. 확인된 인원 수·구도·몸/머리 방향이 충돌하는 후보와 기존 입력의 중복은 제외한다. 제안 임계값은 7장면에서 보정한다.
2. 공용 범위에서 현재 공개 상태 또는 운영자 승인을 확인한 뒤 바이트를 읽고, 상태를 한 번 더 확인한다. 먼저 통과한 이미지 한 장을 선택한다. 공유 응답에 이미지 주소가 필요한 경우 기존 공개 결과물 주소를 사용하고, 운영자 내부 자산은 응답에 포함하지 않는다. 다른 사용자의 식별자는 응답·로그에 넣지 않는다.
3. 캐릭터 → 포즈 렌더 → 선택한 스타일 예시 순서를 유지하고 참고 한 장을 끝에 추가한다. 프롬프트의 이미지 번호는 실제 입력 배열로 계산한다. 임계값 미달, 권한 실패, 이미지 누락, 시간 초과 시 참고와 해당 문구를 함께 생략한다.

## 참고 지시 문구 초안

```text
Use [IMAGE X] only as a reference for camera framing, figure placement, and the pose.
Follow the current pose render and the user's scene instructions for any differences.
Preserve the face, hair, outfit, and other identity details from the assigned character references.
Use the selected art style and background setting. Ignore the reference subject's identity,
clothing, style, colors, and background.
```

## 비용

**초기에는 벡터가 적어 의미 유사도가 맞는 이미지가 거의 없으므로, 초기 비용은 사실상 임베딩 비용뿐이다.** 이는 기존 생성 호출 대비 생성 RAG의 추가 AI 비용을 뜻한다. 임계값을 통과하지 못하면 참고 이미지 입력 토큰은 0이다. 백필에서 재사용할 분석이 없는 자산의 비전 호출, 분석 RAG에서 채택된 JSON 예시의 입력 토큰, R2·DB·큐 인프라 비용은 별도다. 예를 들어 250토큰 질의를 가정하면 `250 × $0.02 / 1,000,000 = $0.000005`다. [표준 임베딩 단가](README.md)

참고를 붙이는 요청의 예산은 **한 장 약 747 이미지 입력 토큰, 약 $0.0060**으로 잡는다. 기존 `back_full` 비교에서 캐릭터·렌더·스타일 입력 3장의 합계가 2,240 이미지 토큰이었다. 그 평균을 비슷한 입력의 임시 가정으로 쓰면 `2,240 ÷ 3 ≈ 747토큰/장`, `747 × $8 ÷ 1,000,000 ≈ $0.00598/장`이다. 이미지별 크기·비율과 모델 처리에 따라 달라지므로 참고 1장의 실제 증가량은 **미확인**이다. 실험에서 같은 요청의 `input_tokens_details.image_tokens` 차이를 기록한다. 추가 지시의 텍스트 토큰은 이미지 비용과 별도로 센다. [기존 모델 비교](../generation/verification/2026-12-06-image-model-2-6/README.md) · [OpenAI 표준 이미지 입력 단가](https://developers.openai.com/api/docs/pricing)
