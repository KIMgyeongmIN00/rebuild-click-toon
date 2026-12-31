/** The administrator's list of every stored image, shared by the route and the browser. */

export const STORED_IMAGE_PAGE_SIZE = 25;

/** "small": the reduced copies made for lists. They are left out of the kinds they were made from. */
export const STORED_IMAGE_KINDS = [
  { id: "results", label: "결과 그림" },
  { id: "refs", label: "캐릭터·그림체" },
  { id: "renders", label: "생성에 쓴 구도" },
  { id: "pose-thumbs", label: "저장한 자세" },
  { id: "avatars", label: "프로필 사진" },
  { id: "small", label: "목록용 작은 그림" },
] as const;
export type StoredImageKind = (typeof STORED_IMAGE_KINDS)[number]["id"];

/** `preview` is the image to show in the list: a smaller copy when there is one, else the image itself. */
export type StoredImage = { id: string; kind: StoredImageKind; type: string; size: number; savedAt: string; preview: string };
/** `total` comes with the first page only. */
export type StoredImagePage = { items: StoredImage[]; next: string | null; total: number | null };

export const storedImageUrl = (id: string) => `/api/admin/images/${id}`;

export const parseStoredImageKind = (value: string | null): StoredImageKind | null =>
  STORED_IMAGE_KINDS.find((kind) => kind.id === value)?.id ?? null;

const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** The last image of a page: its time (kept to the microsecond) and id. Null when malformed. */
export function parseStoredImageCursor(value: string): { savedAt: string; id: string } | null {
  const match = CURSOR.exec(value);
  return match ? { savedAt: match[1], id: match[2] } : null;
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const day = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Seoul" });

/** Names no member, character or storage path. */
export function storedImageFileName({ id, kind, type, savedAt }: StoredImage): string {
  return `clicktoon-${kind}-${day.format(new Date(savedAt)).replaceAll("-", "")}-${id.slice(-12)}.${EXTENSIONS[type] ?? "bin"}`;
}
