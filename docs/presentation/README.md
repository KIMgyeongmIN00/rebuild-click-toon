# 클릭툰 기술 공유 지도

이 자료는 클릭툰의 기술 구조를 이해하고, 발표에 사용할 내용을 각자 판단하기 위한 내부 참고자료다. 기술별 문서는 따로 공유할 수 있다. 적용 여부와 실제 효과는 구분해서 읽는다.

## 전체 흐름

```text
사진에서 자세 가져오기 ──┐
                         ▼
3D 포즈·카메라로 장면 설계 ──→ 장면 캡처와 캐릭터·스타일 결합 ──→ AI 이미지 생성
                                      ▲                           │
                                유사 장면 검색(RAG)                ▼
                                                       결과 저장·실패 복구

         인증·데이터 보호·결제·크레딧이 서비스 운영을 뒷받침
```

## 기술 문서화 순서와 상태

| 순서 | 주제 | 기술 적용 상태 | 문서 상태 |
| --- | --- | --- | --- |
| 1 | [3D 포즈 기반 이미지 생성](01-3d-pose-image-generation.md) | 핵심 흐름 운영 중; 생성 품질은 추가 검증 필요 | 검토 초안 |
| 2 | [시각 RAG](02-visual-rag.md) | 검색·자동 색인 운영 중; 품질 효과 확인 필요 | 검토 초안 |
| 3 | [사진 기반 포즈 추정](03-photo-pose.md) | 구현·운영 중; 품질 효과 확인 필요 | 검토 초안 |
| 4 | [AI 생성과 운영 구조](04-generation-operations.md) | 주요 생성·큐·복구 흐름 구현됨; 개별 운영 설정 확인 필요 | 검토 초안 |
| 5 | [결제·보안 등 운영 기술](05-payment-security.md) | 주제별 확인 필요 | 검토 초안 |

기술 사이의 연결을 별도로 설명할 필요가 있으면 독립 문서로 추가한다. 각 주제는 관련 문서 묶음 단위로 검토한다.

## 상태를 읽는 법

- **운영 중**: 현재 서비스에 적용된 사실이 확인된 경우.
- **구현됨·운영 확인 필요**: 코드상 구현은 확인했지만 운영 적용 범위는 확인하지 못한 경우.
- **계획·검토 중**: 아직 적용하지 않았거나 향후 검토할 내용.
- **효과 검증 전**: 위 적용 상태와 별개로, 성능·품질 개선 효과를 측정하지 않은 경우.

## 문서 만들기와 PDF

전체 작업 흐름의 검토본은 [작업 흐름](workflow.md)에 있다. 각 문서는 구조도와 주요 구성 요소를 먼저 보여주고 상세 흐름, 선택 이유, 한계와 발표 표현을 이어서 설명한다. PDF는 설치된 Chrome 또는 Chromium과 Python 3로 로컬에서 만든다. 별도의 AI 호출이나 Python 패키지는 필요 없다.

```bash
python3 docs/presentation/render_pdf.py docs/presentation/workflow.md -o artifacts/presentation-plan/workflow.pdf
python3 docs/presentation/render_pdf.py docs/presentation/01-3d-pose-image-generation.md -o artifacts/presentation-plan/01-3d-pose.pdf
python3 docs/presentation/render_pdf.py docs/presentation/README.md docs/presentation/01-3d-pose-image-generation.md -o artifacts/presentation-plan/combined.pdf
```

통합본은 원하는 Markdown 파일을 순서대로 나열한다. Chrome이 기본 경로에 없으면 `--chrome`으로 실행 파일을 지정한다. 변환기는 이 폴더의 제목, 문단, 목록, 표, 링크, 강조, 인라인 코드와 텍스트 구조도(코드 블록)를 지원한다. Mermaid와 이미지 등 다른 Markdown 구문은 지원하지 않으므로 사용하지 않는다. PDF의 글꼴은 운영체제에 설치된 한글 글꼴을 사용한다.
