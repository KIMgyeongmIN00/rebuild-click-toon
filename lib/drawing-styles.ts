// 내 그림체: what the screens and the server agree on. The pictures are copied from at every
// generation (no training), so a few are enough and each one is sent.
export const DRAWING_STYLE_MAX = 5;
export const DRAWING_STYLE_IMAGES = 3;
export const DRAWING_STYLE_NAME = 20;

export type DrawingStyle = { id: string; name: string; createdAt: string; images: { key: string; url: string | null }[] };
/** `available` is false until bootstrap/0036 is applied. */
export type DrawingStyles = { available: boolean; items: DrawingStyle[] };
