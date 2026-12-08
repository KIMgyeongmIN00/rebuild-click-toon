// Server only. Prepares a stored result image for the analysis request inside the Worker.
//
// The backfill script decodes with sharp (libvips), which cannot run in a Cloudflare Worker,
// and the Worker must not decode images (CPU limit, see lib/server/avatar-image.ts). So the
// bytes are not re-encoded here: the type comes from the file signature, the dimensions from
// the header, and metadata blocks are removed at the container level (PNG text/EXIF/XMP/C2PA
// chunks, JPEG APP1-APP15 and comments, WebP EXIF/XMP/ICCP). The model resizes the image.
import { cleanJpeg, cleanWebp } from "@/lib/server/avatar-image";

// Result PNGs are at most ~6 MB (1536x1024 RGBA). The bound keeps the bytes, the hash copy and the
// base64 request body well inside the Worker's 128 MB memory.
export const MAX_INDEX_IMAGE_BYTES = 8 * 1024 * 1024;
const MIN_SIDE = 64;
const MAX_SIDE = 4096;
const MAX_PIXELS = 40_000_000;

export type IndexImage = { bytes: Uint8Array; mime: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number };

const accept = (width: number, height: number) =>
  width >= MIN_SIDE && height >= MIN_SIDE && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS;
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// Chunks that affect how the pixels look. Everything else ancillary (tEXt, zTXt, iTXt, eXIf,
// tIME, iCCP, caBX and unknown private chunks) is dropped.
const PNG_KEEP = new Set(["IHDR", "PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "sBIT", "bKGD", "pHYs", "IDAT", "IEND"]);

/** PNG: walk the chunks, keep image chunks verbatim (their CRCs stay valid), reject animation. */
export function cleanPng(bytes: Uint8Array): IndexImage | null {
  if (bytes.length < 8 + 25 + 12 || PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) return null;
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let width = 0;
  let height = 0;
  let sawData = false;
  for (let at = 8; ;) {
    if (at + 12 > bytes.length) return null;
    const length = u32be(bytes, at);
    const type = ascii(bytes, at + 4, at + 8);
    const end = at + 12 + length;
    if (length > 0x7fffffff || end > bytes.length || !/^[A-Za-z]{4}$/.test(type)) return null;
    if (at === 8) {
      if (type !== "IHDR" || length !== 13) return null;
      width = u32be(bytes, at + 8);
      height = u32be(bytes, at + 12);
    }
    if (type === "acTL" || type === "fcTL" || type === "fdAT") return null;
    const critical = type.charCodeAt(0) < 0x61;
    if (critical && !PNG_KEEP.has(type)) return null;
    if (type === "IDAT") sawData = true;
    if (PNG_KEEP.has(type)) kept.push(bytes.subarray(at, end));
    at = end;
    if (type === "IEND") break;
  }
  if (!sawData || !accept(width, height)) return null;
  const out = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of kept) { out.set(part, offset); offset += part.length; }
  return { bytes: out, mime: "image/png", width, height };
}

/** The file signature decides the type. Returns null for anything that is not a plain still image within bounds. */
export function prepareIndexImage(bytes: Uint8Array): IndexImage | null {
  if (bytes.length < 32 || bytes.length > MAX_INDEX_IMAGE_BYTES) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return cleanPng(bytes);
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    const image = cleanWebp(bytes, accept);
    return image && { bytes: image.bytes, mime: "image/webp", width: image.width, height: image.height };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const image = cleanJpeg(bytes, accept);
    return image && { bytes: image.bytes, mime: "image/jpeg", width: image.width, height: image.height };
  }
  return null;
}
