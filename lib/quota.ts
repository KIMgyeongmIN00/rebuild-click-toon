// 리빌드 베타 정책: 서버에서 인증된 모든 가입자는 생성 횟수를 차감하지 않는다.
// 이 함수는 인증 자체를 수행하지 않는다. 반드시 getSessionUser() 결과만 전달한다.
export function isBetaUnlimited(user: { id: string } | null | undefined): boolean {
  return Boolean(user?.id);
}
