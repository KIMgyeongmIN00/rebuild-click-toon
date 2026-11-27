/**
 * Sign-up agreements, kept in auth user_metadata.agreements. Required ones gate the service
 * (also after Google sign-in, through /auth/consent); the photo consent is optional and is
 * asked again when the photo feature is first used.
 */
export const AGREEMENTS = [
  { id: "age14", label: "만 14세 이상이에요", href: null, required: true },
  { id: "terms", label: "이용약관에 동의해요", href: "/policy/terms", required: true },
  { id: "privacy", label: "개인정보 수집 · 이용에 동의해요", href: "/policy/privacy", required: true },
  { id: "photo", label: "사진에서 자세 가져오기의 사진 처리에 동의해요", href: "/policy/photo", required: false },
] as const;
export type AgreementId = (typeof AGREEMENTS)[number]["id"];
export type Agreements = Partial<Record<AgreementId, boolean>>;

export function hasRequiredAgreements(metadata: unknown): boolean {
  const agreements = (metadata as { agreements?: Agreements } | null)?.agreements;
  return !!agreements && AGREEMENTS.every((item) => !item.required || agreements[item.id] === true);
}

export function hasPhotoConsent(metadata: unknown): boolean {
  return (metadata as { agreements?: Agreements } | null)?.agreements?.photo === true;
}
