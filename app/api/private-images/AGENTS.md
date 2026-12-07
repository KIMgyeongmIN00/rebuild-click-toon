[루트 AGENTS.md](../../../AGENTS.md)

# 비공개 이미지

`[id]/route.ts`는 현재 세션의 소유자를 DB의 `private_image_source` RPC에 전달한다. 매핑 UUID로 현재 소유권과 자산 연결을 검사하고 바이트만 `private, no-store`로 제공한다. 응답에 저장 경로 또는 R2 키를 포함하지 않는다. 읽기와 폴백은 [저장소 규칙](../../../lib/storage/AGENTS.md)을 따른다.
