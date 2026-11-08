-- 보안 보정 초안: 0002의 7인자 함수는 후속 enqueue_generation 함수와 별도
-- 오버로드이며 0008/0009가 삭제하지 않는다. 신규/기존 DB에 적용하기 전
-- 전체 마이그레이션과 실제 역할 권한 검증이 선행되어야 한다.
-- 함수를 삭제하거나 활성 11인자 함수의 권한은 변경하지 않는다.
revoke execute on function
  public.enqueue_generation(uuid, text, jsonb, text, text, text, uuid)
  from public, anon, authenticated;

grant execute on function
  public.enqueue_generation(uuid, text, jsonb, text, text, text, uuid)
  to service_role;
