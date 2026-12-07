[루트 AGENTS.md](../../../../AGENTS.md)

# 관리자 AI 호출 조회

`page.tsx`는 관리자 확인 후 서버에서 `ai_call_usage_summary`와 `ai_call_events`를 읽는다. 기간 집계는 DB에서, 상세는 최근 100건을 보여 주고 생성 작업·추적 ID로 조회할 수 있다. 입력·출력은 허용된 숫자, 열거 값, 해시만 표시한다.
