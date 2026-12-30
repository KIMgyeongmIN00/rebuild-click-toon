"use client";

const urls = new WeakMap<File, string>();
/** One preview address per picked file, the same on every render. */
export function fileUrl(file: File): string {
  const known = urls.get(file);
  if (known) return known;
  const url = URL.createObjectURL(file);
  urls.set(file, url);
  return url;
}
