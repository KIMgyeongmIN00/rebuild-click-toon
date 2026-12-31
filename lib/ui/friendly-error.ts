/**
 * The one place for user-facing error copy, used by API routes and screens.
 * Developer text (provider errors, DB messages) stays in the database and in
 * logs (lib/server/log.ts); the UI picks a message from here by HTTP status and
 * error code, or shows a server message only when it is one of these.
 * Tone: 해요체, say what happened and what to do next, no blame.
 */
export type FriendlyKind = "generation" | "pose" | "character";

/** An error whose message is already written for users. */
export class FriendlyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FriendlyError";
  }
}

export const FRIENDLY = {
  busy: "AI가 잠시 바쁜 것 같아요. 이미지를 만들지 못했어요, 다시 시도해 주세요.",
  timedOut: "만드는 데 너무 오래 걸려서 멈췄어요. 다시 시도해 주세요.",
  contentBlocked: "AI가 이 장면은 그리기 어렵대요. 포즈나 추가 지시를 조금 바꿔서 다시 시도해 주세요.",
  stillRunning: "아직 만들고 있어요. 완료되면 내 작품에서 확인할 수 있어요.",
  stillRunningConcept: "아직 컨셉아트를 그리고 있어요. 완료되면 캐릭터 페이지에서 확인할 수 있어요.",
  agreementsRequired: "필수 약관에 동의한 뒤 이용할 수 있어요. 화면을 새로고침해 주세요.",
  login: "로그인이 풀렸어요. 다시 로그인한 뒤 시도해 주세요.",
  inProgress: "이미 만들고 있는 이미지가 있어요. 끝나면 다시 시도해 주세요.",
  hourlyGeneration: "최근 1시간에 만들 수 있는 횟수를 모두 썼어요. 잠시 쉬었다가 다시 시도해 주세요.",
  quota: "생성할 수 있는 횟수를 모두 썼어요. 무료 생성은 쓴 뒤 시간이 지나면 1회씩 다시 채워져요.",
  unavailable: "지금은 이미지를 만들 수 없어요. 잠시 후 다시 시도해 주세요.",
  retryLimit: "이 이미지는 다시 만들기 횟수를 모두 썼어요.",
  retryNotReady: "완성된 이미지만 다시 만들 수 있어요.",
  retryChanged: "캐릭터 정보가 바뀌어서 같은 조건으로 다시 만들 수 없어요. 새로 만들어 주세요.",
  notFound: "작업을 찾지 못했어요. 새로 만들어 주세요.",
  badScene: "장면을 확인해 주세요. 모든 인물에 캐릭터가 배정돼 있어야 해요.",
  requestTimedOut: "응답이 늦어지고 있어요. 내 작품에서 만들어졌는지 확인한 뒤 다시 시도해 주세요.",
  poseTimedOut: "사진 분석이 너무 오래 걸려서 멈췄어요. 잠시 후 다시 시도해 주세요.",
  poseBusy: "AI가 잠시 바쁜 것 같아요. 사진을 분석하지 못했어요, 다시 시도해 주세요.",
  poseUnreadable: "이미지를 읽기 어려워요. 다른 사진은 없나요?",
  poseNoPerson: "사진에서 사람의 자세를 찾기 어려워요. 전신이 잘 보이는 다른 사진은 없나요?",
  poseFileType: "JPEG, PNG, WebP 형식의 10MB 이하 사진을 골라 주세요.",
  poseTooLarge: "사진이 너무 커요. 더 작은 사진으로 시도해 주세요.",
  poseHourly: "최근 1시간에 할 수 있는 사진 분석을 모두 썼어요. 잠시 후 다시 시도해 주세요.",
  poseInProgress: "이미 사진을 분석하고 있어요. 잠시만 기다려 주세요.",
  poseUnavailable: "지금은 사진 분석을 쓸 수 없어요. 잠시 후 다시 시도해 주세요.",
  /** Joint card: a typed position the hand or foot cannot reach. */
  jointOutOfReach: "그 위치까지 닿지 않아요",
  poseApplyFailed: "분석한 포즈를 적용하지 못했어요. 다시 시도해 주세요.",
  characterSave: "캐릭터를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  characterDaily: "오늘 등록할 수 있는 캐릭터를 모두 등록했어요. 하루가 지나면 다시 등록할 수 있어요.",
  characterInput: "이름과 캐릭터 이미지를 확인해 주세요.",
  drawingStyleNotFound: "그림체를 찾지 못했어요. 그림체를 다시 골라 주세요.",
  drawingStyleLimit: "그림체는 5개까지 만들 수 있어요. 쓰지 않는 그림체를 지우고 다시 해 주세요.",
  drawingStylesLoad: "내 그림체를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.",
  drawingStyleSave: "그림체를 저장하지 못했어요. 다시 시도해 주세요.",
  drawingStyleDelete: "그림체를 지우지 못했어요. 다시 시도해 주세요.",
  characterNotFound: "캐릭터를 찾지 못했어요. 목록에서 다시 선택해 주세요.",
  captureFailed: "화면을 이미지로 저장하지 못했어요. 다시 시도해 주세요.",
  charactersLoad: "캐릭터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.",
  characterDrawing: "아직 그리는 중인 캐릭터예요. 그림이 완성된 뒤에 공유해 주세요.",
  characterShare: "공유 설정을 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.",
  characterClosed: "지금은 공유하지 않는 캐릭터예요.",
  characterKeep: "담은 캐릭터를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.",
  characterDelete: "캐릭터를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.",
  galleryLoad: "작품을 불러오지 못했어요. 잠시 후 새로고침해 주세요.",
  galleryLogin: "로그인 후 내 작품을 확인할 수 있어요.",

  // Common
  internal: "잠깐 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
  badRequest: "요청을 처리하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.",

  // Generation and characters
  characterUnassigned: "아직 캐릭터를 고르지 않은 인물이 있어요. 모든 인물에 캐릭터를 골라 주세요.",
  sceneEmpty: "장면에 캐릭터가 없어요. 인물에 캐릭터를 골라 주세요.",
  unsupportedModel: "지금 고를 수 없는 AI 모델이에요. 새로고침한 뒤 다시 시도해 주세요.",
  startFailed: "이미지 만들기를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.",
  conceptNotReady: "아직 완성되지 않은 그림이에요. 완성된 뒤에 골라 주세요.",
  deleteInProgress: "만들고 있는 작업은 지울 수 없어요. 끝난 뒤에 다시 시도해 주세요.",
  characterImageRequired: "캐릭터 이미지를 한 장 이상 올려 주세요.",
  characterFrontRequired: "앞 그림을 올려 주세요.",
  failedNotCharged: "실패한 생성은 횟수를 쓰지 않아요.",
  characterNameRequired: "캐릭터 이름을 입력해 주세요.",
  characterRequired: "이름과 메인 컨셉을 입력해 주세요.",
  conceptRequired: "이름과 컨셉 설명을 입력해 주세요.",
  characterMeta: "캐릭터 설정에 읽을 수 없는 값이 있어요. 설정을 확인해 주세요.",
  imageType: "PNG, JPG, WebP 이미지만 올릴 수 있어요.",
  imageTooLarge: "이미지가 너무 커요. 10MB 이하로 올려 주세요.",

  deletedCharacter: "삭제된 캐릭터가 있어서 그 자리는 비워 두었어요. 캐릭터를 다시 골라 주세요.",
  quotaTitle: "지금은 생성할 수 없어요",
  quotaPose: "무료 생성은 쓴 뒤 시간이 지나면 1회씩 다시 채워져요. 포즈 생성 단가는 요금제에서 확인해 주세요.",
  quotaConcept: "무료 생성은 쓴 뒤 시간이 지나면 1회씩 다시 채워져요. 컨셉아트 생성 단가는 요금제에서 확인해 주세요.",
  copyFailed: "복사하지 못했어요. 직접 선택해서 복사해 주세요.",

  // Photo to pose
  poseUploadLimit: "4MB 이하의 JPEG, PNG, WebP 사진을 골라 주세요.",
  poseNoPose: "사진에서 자세를 읽기 어려워요. 다른 사진을 쓰거나 직접 포즈를 조정해 주세요.",
  poseCurrent: "지금 포즈를 읽지 못했어요. 새로고침한 뒤 다시 시도해 주세요.",
  photoConsentRequired: "사진 처리 방식에 동의한 뒤 사진을 올릴 수 있어요.",
  photoConsentCheck: "사진 처리 방식에 동의해 주세요.",
  consentLoad: "동의할 항목을 불러오지 못했어요. 화면을 새로고침해 주세요.",
  consentSave: "동의를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",

  // Gallery, feed and profile
  titleInvalid: "제목은 줄바꿈 없이 40자까지 쓸 수 있어요.",
  titleSave: "제목을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  surveySave: "의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
  surveyLimit: "오늘은 의견을 충분히 보내 주셨어요. 내일 다시 보내 주세요.",
  feedbackSave: "평가를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  visibilityFailed: "공개 범위를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.",
  likeFailed: "좋아요를 반영하지 못했어요. 잠시 후 다시 시도해 주세요.",
  thumbSave: "미리보기 그림을 저장하지 못했어요.",
  imageHidden: "지금은 볼 수 없는 그림이에요.",
  sharedMissing: "공개된 그림을 찾지 못했어요.",
  quickNotReady: "장면을 준비하지 못했어요. 아래 버튼을 눌러 다시 만들어 주세요.",
  quickBusy: "만들고 있는 그림이 있어요. 끝난 뒤 아래 버튼을 눌러 주세요.",
  sharedLoad: "공개된 그림을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  creatorNotFound: "찾을 수 없는 작가예요.",
  creatorWorks: "작품을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  profileLoad: "프로필을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  profileSave: "저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  nicknameSave: "닉네임을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  avatarInvalid: "100KB 이하의 사진만 쓸 수 있어요. 다른 사진으로 시도해 주세요.",
  avatarUnusable: "이 사진은 쓸 수 없어요. 다른 사진으로 시도해 주세요.",
  avatarSource: "15MB 이하의 사진 파일을 골라 주세요.",
  avatarSave: "사진을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  avatarDelete: "사진을 지우지 못했어요. 잠시 후 다시 시도해 주세요.",

  // Saved poses
  posesLoad: "저장한 자세를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  poseSaveCheck: "저장할 내용을 확인해 주세요.",
  poseSaveRead: "저장할 자세를 읽지 못했어요. 새로고침한 뒤 다시 시도해 주세요.",
  poseSaveFailed: "자세를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  poseImportFailed: "자세를 옮기지 못했어요. 잠시 후 다시 시도해 주세요.",
  deleteFailed: "삭제하지 못했어요. 잠시 후 다시 시도해 주세요.",
  resultRequired: "함께 공개할 결과 그림을 골라 주세요.",
  resultNotOwned: "내가 만든 완성 그림만 함께 공개할 수 있어요.",
  nameRequired: "이름을 입력해 주세요.",
  collectionNameRequired: "새 모음 이름을 입력해 주세요.",
  collectionName: "모음 이름을 확인해 주세요.",
  collectionsLoad: "모음을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  collectionCreate: "모음을 만들지 못했어요. 잠시 후 다시 시도해 주세요.",

  // Usage, payments and account
  usageLoad: "이용 현황을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  historyLoad: "내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  paymentLogin: "로그인 후 결제할 수 있어요.",
  paymentsDisabled: "아직 결제를 이용할 수 없어요.",
  planPick: "플랜을 다시 골라 주세요.",
  planAdmin: "관리자 플랜은 결제할 필요가 없어요.",
  planCheck: "이용 중인 플랜을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  planActive: "이용 중인 플랜이 끝난 뒤에 다시 구매할 수 있어요.",
  planChanged: "요금제가 변경됐어요. 새로고침 후 다시 확인해 주세요.",
  planInfo: "플랜 정보를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  orderFailed: "주문을 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
  paymentStart: "결제를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.",
  paymentPrevious: "앞에서 연 결제를 확인하고 있어요. 결제하지 않았다면 잠시 후 다시 시도해 주세요.",
  paymentPopup: "결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요.",
  accountConfirm: "확인 문구로 '탈퇴'를 입력해 주세요.",
  accountActivePass: "이용 중인 이용권이 있어요. 탈퇴하면 남은 크레딧과 이용권이 사라져요. 환불을 원하면 먼저 요청해 주세요.",
  accountDelete: "탈퇴를 마치지 못했어요. 잠시 후 다시 시도하거나 문의해 주세요.",

  // Sign in
  loginGoogle: "구글 로그인을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.",
  loginPassword: "이메일 또는 비밀번호가 맞지 않아요.",
  loginFailed: "로그인하지 못했어요. 다시 시도해 주세요.",
  signupTaken: "이미 가입된 이메일이에요. 로그인해 주세요.",
} as const;

/** Message for a non-2xx API response. */
export function friendlyResponseError(kind: FriendlyKind, status: number, code?: string | null): string {
  if (status === 401) return FRIENDLY.login;
  if (kind === "pose") {
    if (status === 409) return FRIENDLY.poseInProgress;
    if (status === 429) return FRIENDLY.poseHourly;
    if (status === 422) return FRIENDLY.poseNoPerson;
    if (status === 400 || status === 413) return FRIENDLY.poseUnreadable;
    if (status === 503) return FRIENDLY.poseUnavailable;
    return FRIENDLY.poseBusy;
  }
  if (kind === "character") {
    if (status === 404) return FRIENDLY.characterNotFound;
    if (status === 400) return FRIENDLY.characterInput;
  }
  switch (code) {
    case "QUOTA_EXCEEDED": return FRIENDLY.quota;
    case "DAILY_CHARACTER_LIMIT": return FRIENDLY.characterDaily;
    case "HOURLY_GENERATION_LIMIT": return FRIENDLY.hourlyGeneration;
    case "GENERATION_IN_PROGRESS": return FRIENDLY.inProgress;
    case "GENERATION_UNAVAILABLE": return FRIENDLY.unavailable;
    case "RETRY_LIMIT_REACHED": return FRIENDLY.retryLimit;
    case "RETRY_SOURCE_NOT_DONE": return FRIENDLY.retryNotReady;
    case "RETRY_INPUT_CHANGED":
    case "RETRY_SNAPSHOT_UNAVAILABLE":
    case "IDEMPOTENCY_TARGET_DELETED":
    case "IDEMPOTENCY_KEY_CONFLICT": return FRIENDLY.retryChanged;
    case "RETRY_NOT_FOUND": return FRIENDLY.notFound;
  }
  if (kind === "character") return FRIENDLY.characterSave;
  if (status === 404) return FRIENDLY.notFound;
  if (status === 400) return FRIENDLY.badScene;
  if (status === 503) return FRIENDLY.unavailable;
  return FRIENDLY.busy;
}

const CONTENT_BLOCKED = /safety|moderation|content[\s_-]?policy|blocked|prohibited|violat/i;

/** Message for a generation that the worker marked failed. */
export function friendlyGenerationFailure(stored: string | null | undefined): string {
  if (stored && /시간 초과|backstop/i.test(stored)) return FRIENDLY.timedOut;
  if (stored && CONTENT_BLOCKED.test(stored)) return FRIENDLY.contentBlocked;
  return FRIENDLY.busy;
}

/** A thrown value: friendly errors keep their text, anything else gets the fallback. */
export function friendlyMessage(error: unknown, fallback: string): string {
  return error instanceof FriendlyError ? error.message : fallback;
}

export const figureLimitMessage = (max: number) => `한 장면에는 인물을 ${max}명까지 넣을 수 있어요.`;

const CATALOGUE = new Set<string>(Object.values(FRIENDLY));

/**
 * Text for a failed response on screens whose server routes answer with catalogue
 * copy. Any other server text (codes, English, provider messages) is not shown.
 * `extra` is for copy that lives with its domain, such as nickname rules.
 */
export function serverMessage(status: number, body: unknown, fallback: string, extra: readonly string[] = []): string {
  const text = body && typeof body === "object" ? (body as { error?: unknown }).error : null;
  if (typeof text === "string" && (CATALOGUE.has(text) || extra.includes(text))) return text;
  return status === 401 ? FRIENDLY.login : fallback;
}
