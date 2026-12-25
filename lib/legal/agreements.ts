/**
 * Sign-up agreements, kept in auth user_metadata (agreements, agreement_versions). Required
 * ones gate the service: until every one is accepted at its current version, proxy.ts sends
 * each page to /auth/consent and the create APIs answer 403.
 *
 * To ask everyone again after a document changes, raise its `version`. To add a document, add
 * an item. The consent screen then shows only what that member has not accepted yet.
 * The photo consent is optional and is asked again when the photo feature is first used.
 */
export const AGREEMENTS = [
  { id: "age14", label: "만 14세 이상이에요", href: null, required: true, version: 1 },
  { id: "terms", label: "이용약관에 동의해요", href: "/policy/terms", required: true, version: 1 },
  { id: "privacy", label: "개인정보 수집 · 이용에 동의해요", href: "/policy/privacy", required: true, version: 1 },
  { id: "photo", label: "사진에서 자세 가져오기의 사진 처리에 동의해요", href: "/policy/photo", required: false, version: 1 },
] as const;
export type Agreement = { id: AgreementId; label: string; href: string | null; required: boolean; version: number };
export type AgreementId = (typeof AGREEMENTS)[number]["id"];
export type Agreements = Partial<Record<AgreementId, boolean>>;
type Metadata = { agreements?: Agreements; agreement_versions?: Partial<Record<AgreementId, number>> } | null | undefined;

/** Accounts from before versions were recorded accepted version 1. */
function accepted(metadata: Metadata, item: Agreement): boolean {
  return metadata?.agreements?.[item.id] === true && (metadata.agreement_versions?.[item.id] ?? 1) >= item.version;
}

export function hasRequiredAgreements(metadata: unknown, items: readonly Agreement[] = AGREEMENTS): boolean {
  return items.every((item) => !item.required || accepted(metadata as Metadata, item));
}

/** What the consent screen asks: everything the first time, afterwards only new or changed required items. */
export function agreementsToAsk(metadata: unknown, items: readonly Agreement[] = AGREEMENTS): Agreement[] {
  const known = metadata as Metadata;
  return items.filter((item) => !accepted(known, item) && (item.required || !known?.agreements));
}

/** user_metadata to save for the items that were asked. Earlier answers to other items are kept. */
export function agreementRecord(metadata: unknown, asked: readonly Agreement[], answers: Agreements) {
  const known = metadata as Metadata;
  return {
    agreements: { ...known?.agreements, ...Object.fromEntries(asked.map((item) => [item.id, answers[item.id] === true])) },
    agreement_versions: { ...known?.agreement_versions, ...Object.fromEntries(asked.filter((item) => answers[item.id]).map((item) => [item.id, item.version])) },
    agreed_at: new Date().toISOString(),
  };
}

export function hasPhotoConsent(metadata: unknown): boolean {
  return (metadata as Metadata)?.agreements?.photo === true;
}
