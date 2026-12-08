// Server only. Profile pictures (QA-10): check the bytes the browser sent and drop metadata.
//
// The Worker cannot decode images (CPU limit), so the browser crops and re-encodes the
// picture on a canvas (256x256 WebP, JPEG where WebP encoding is missing), which already
// leaves EXIF/GPS behind. The server does not trust that: it accepts only WebP or baseline
// JPEG files by their bytes, checks the declared size, rejects animation and removes every
// metadata block (WebP EXIF/XMP/ICCP chunks, JPEG APP1-APP15 and comment segments).

export const MAX_AVATAR_BYTES = 100 * 1024;
export const AVATAR_SIZE = 256;
const MIN_SIDE = 32;
const MAX_SIDE = 1024;

export type AvatarImage = { bytes: Uint8Array; type: "image/webp" | "image/jpeg"; ext: "webp" | "jpg"; width: number; height: number };

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32le = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];

const sizeOk = (width: number, height: number) => width >= MIN_SIDE && height >= MIN_SIDE && width <= MAX_SIDE && height <= MAX_SIDE;

/** A data URL from the settings page → a clean image, or null when it is not an acceptable picture. */
export function decodeAvatar(dataUrl: unknown): AvatarImage | null {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_AVATAR_BYTES * 2) return null;
  const match = /^data:image\/(webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const bytes = Uint8Array.from(Buffer.from(match[2], "base64"));
  if (bytes.length < 32 || bytes.length > MAX_AVATAR_BYTES) return null;
  // The bytes decide the type, not the label.
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return cleanWebp(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return cleanJpeg(bytes);
  return null;
}

const WEBP_DROP = new Set(["EXIF", "XMP ", "ICCP"]);

/** WebP: walk the RIFF chunks, keep the image chunks, drop metadata, reject animation. */
export function cleanWebp(bytes: Uint8Array, accept: (width: number, height: number) => boolean = sizeOk): AvatarImage | null {
  const riffEnd = 8 + u32le(bytes, 4);
  if (riffEnd > bytes.length || riffEnd < 20) return null;
  const kept: Uint8Array[] = [];
  let width = 0;
  let height = 0;
  let vp8xAt = -1;
  let keptLength = 0;
  let image = false;
  for (let at = 12; at < riffEnd;) {
    if (at + 8 > riffEnd) return null;
    const id = ascii(bytes, at, at + 4);
    const size = u32le(bytes, at + 4);
    const end = at + 8 + size + (size & 1);
    if (at + 8 + size > riffEnd) return null;
    const data = bytes.subarray(at + 8, at + 8 + size);
    if (id === "ANIM" || id === "ANMF") return null;
    if (id === "VP8X") {
      if (size < 10 || data[0] & 0x02) return null; // animation flag
      width = u24le(data, 4) + 1;
      height = u24le(data, 7) + 1;
      vp8xAt = 12 + keptLength;
    } else if (id === "VP8 ") {
      if (size < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return null;
      if (vp8xAt < 0) { width = u16le(data, 6) & 0x3fff; height = u16le(data, 8) & 0x3fff; }
      image = true;
    } else if (id === "VP8L") {
      if (size < 5 || data[0] !== 0x2f) return null;
      const bits = u32le(data, 1);
      if (vp8xAt < 0) { width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; }
      image = true;
    } else if (id !== "ALPH" && !WEBP_DROP.has(id)) {
      // Unknown chunks could carry anything; keep the file to what a still picture needs.
      return null;
    }
    if (!WEBP_DROP.has(id)) {
      const chunk = bytes.slice(at, Math.min(end, riffEnd));
      kept.push(chunk);
      keptLength += chunk.length;
    }
    at = end;
  }
  if (!image || !accept(width, height)) return null;
  const out = new Uint8Array(12 + keptLength);
  out.set(bytes.subarray(0, 12));
  let at = 12;
  for (const chunk of kept) { out.set(chunk, at); at += chunk.length; }
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  // Metadata is gone, so its flags in VP8X must go too (ICC 0x20, EXIF 0x08, XMP 0x04).
  if (vp8xAt >= 0) out[vp8xAt + 8] &= ~(0x20 | 0x08 | 0x04);
  return { bytes: out, type: "image/webp", ext: "webp", width, height };
}

/** JPEG: copy segments up to the scan, dropping APP1-APP15 (EXIF, XMP, ICC…) and comments. */
export function cleanJpeg(bytes: Uint8Array, accept: (width: number, height: number) => boolean = sizeOk): AvatarImage | null {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let at = 2;
  for (;;) {
    if (at + 4 > bytes.length || bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) { at += 1; continue; } // fill byte
    const length = u16be(bytes, at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return null;
    const segment = bytes.subarray(at, at + 2 + length);
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 7) return null;
      height = u16be(bytes, at + 5);
      width = u16be(bytes, at + 7);
    }
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) parts.push(segment);
    at += 2 + length;
    if (marker === 0xda) break; // start of scan: the image data follows
  }
  if (!accept(width, height)) return null;
  const rest = bytes.subarray(at);
  // Scan data never holds FF D9 (stuffed as FF 00), so the first one is EOI; bytes appended after it are not kept.
  let eoi = -1;
  for (let i = 0; i < rest.length - 1; i++) if (rest[i] === 0xff && rest[i + 1] === 0xd9) { eoi = i; break; }
  if (eoi < 0) return null;
  parts.push(rest.subarray(0, eoi + 2));
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return { bytes: out, type: "image/jpeg", ext: "jpg", width, height };
}
