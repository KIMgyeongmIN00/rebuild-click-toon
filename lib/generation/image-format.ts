/** Do not infer formats from provider names: response MIME is authoritative. */
export function imageExtension(mime: string): "png" | "jpg" | "webp" | null {
  switch (mime.toLowerCase().split(";")[0].trim()) {
    case "image/png": return "png";
    case "image/jpeg":
    case "image/jpg": return "jpg";
    case "image/webp": return "webp";
    default: return null;
  }
}
