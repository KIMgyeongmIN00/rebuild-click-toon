/**
 * The business details shown in the www landing footer and the policies (전자상거래법 제10조 사이버몰 표시,
 * 개인정보 보호법 제30조 처리방침). Change them here only.
 */
export const BUSINESS = {
  /** 상호 정식 표기는 확인 중이다. 확인 전에는 바꾸지 않는다 (docs/rebuild/features/payments/todo-details.md). */
  legalName: "헤v브",
  serviceName: "클릭툰",
  representative: "윤세나",
  registrationNumber: "503-53-69237",
  mailOrderNumber: "2026-광주서구-0742",
  address: "광주광역시 서구 내방로 442, 302호 (농성동)",
  phone: "070-8028-2214",
  email: "clicktoon@clicktoon.site",
  hosting: "Cloudflare, Inc.",
  /** 공정거래위원회 사업자정보 확인 */
  ftcLookupUrl: "https://www.ftc.go.kr/bizCommPop.do?wrkr_no=5035369237",
  privacyOfficer: { name: "윤세나", title: "대표", phone: "070-8028-2214", email: "clicktoon@clicktoon.site" },
} as const;

/** Effective date of the current policies. */
export const POLICY_EFFECTIVE_DATE = "2026년 12월 31일";
