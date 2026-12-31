/** Saves many files straight into a folder the person picks. Chrome and Edge on a computer only. */
type PickFolder = (options: { id: string; mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
const picker = () => (globalThis as { showDirectoryPicker?: PickFolder }).showDirectoryPicker;

export const canSaveToFolder = () => typeof picker() === "function";

/** Call it straight from a click. Null when the person closes the folder window. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await picker()!.call(globalThis, { id: "clicktoon-images", mode: "readwrite" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

export type FolderFile = { url: string; name: string; size: number };

/**
 * "skipped": the folder already has it whole, so a stopped run continues where it was. "failed": it could not be read.
 * Throws when the folder itself cannot be written to. The browser keeps a file only once it is complete.
 */
export async function saveToFolder(folder: FileSystemDirectoryHandle, file: FolderFile, signal: AbortSignal): Promise<"saved" | "skipped" | "failed"> {
  const existing = await folder.getFileHandle(file.name).catch(() => null);
  if (existing && (await existing.getFile()).size === file.size) return "skipped";
  const response = await fetch(file.url, { cache: "no-store", signal }).catch(() => null);
  if (!response?.ok || !response.body) return "failed";
  const target = await (await folder.getFileHandle(file.name, { create: true })).createWritable();
  try {
    await response.body.pipeTo(target, { signal });
    return "saved";
  } catch (error) {
    if (error instanceof DOMException && ["QuotaExceededError", "NotAllowedError"].includes(error.name)) throw error;
    return "failed";
  }
}
