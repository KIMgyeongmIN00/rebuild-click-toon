/**
 * User-facing error copy. Server responses and stored provider errors are
 * written for developers (English, provider internals), so the UI never shows
 * them directly: it picks a message from the HTTP status and error code here.
 * The raw text stays in the database and logs for analysis.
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
  login: "로그인이 풀렸어요. 다시 로그인한 뒤 시도해 주세요.",
  inProgress: "이미 만들고 있는 이미지가 있어요. 끝나면 다시 시도해 주세요.",
  hourlyGeneration: "새 이미지는 1시간에 3번까지 만들 수 있어요. 잠시 쉬었다가 다시 시도해 주세요.",
  quota: "생성할 수 있는 횟수를 모두 썼어요. 무료 생성은 쓴 시점에서 24시간이 지나면 1회씩 다시 채워져요.",
  unavailable: "지금은 이미지를 만들 수 없어요. 잠시 후 다시 시도해 주세요.",
  retryLimit: "이 이미지는 다시 만들기 횟수를 모두 썼어요.",
  retryNotReady: "완성된 이미지만 다시 만들 수 있어요.",
  retryChanged: "캐릭터 정보가 바뀌어서 같은 조건으로 다시 만들 수 없어요. 새로 만들어 주세요.",
  notFound: "작업을 찾지 못했어요. 새로 만들어 주세요.",
  badScene: "장면을 확인해 주세요. 모든 인물에 캐릭터가 배정돼 있어야 해요.",
  poseBusy: "AI가 잠시 바쁜 것 같아요. 사진을 분석하지 못했어요, 다시 시도해 주세요.",
  poseUnreadable: "이미지를 읽기 어려워요. 다른 사진은 없나요?",
  poseNoPerson: "사진에서 사람의 자세를 찾기 어려워요. 전신이 잘 보이는 다른 사진은 없나요?",
  poseFileType: "JPEG, PNG, WebP 형식의 10MB 이하 사진을 골라 주세요.",
  poseTooLarge: "사진이 너무 커요. 더 작은 사진으로 시도해 주세요.",
  poseHourly: "사진 분석은 1시간에 3번까지 할 수 있어요. 잠시 후 다시 시도해 주세요.",
  poseInProgress: "이미 사진을 분석하고 있어요. 잠시만 기다려 주세요.",
  poseUnavailable: "지금은 사진 분석을 쓸 수 없어요. 잠시 후 다시 시도해 주세요.",
  poseApplyFailed: "분석한 포즈를 적용하지 못했어요. 다시 시도해 주세요.",
  characterSave: "캐릭터를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
  characterInput: "이름과 캐릭터 이미지를 확인해 주세요.",
  characterNotFound: "캐릭터를 찾지 못했어요. 목록에서 다시 선택해 주세요.",
  captureFailed: "화면을 이미지로 저장하지 못했어요. 다시 시도해 주세요.",
  charactersLoad: "캐릭터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.",
  characterDelete: "캐릭터를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.",
  galleryLoad: "작품을 불러오지 못했어요. 잠시 후 새로고침해 주세요.",
  galleryLogin: "로그인 후 내 작품을 확인할 수 있어요.",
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
