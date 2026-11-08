/** Centered crop, in source pixels, matching the output aspect ratio. */
export function captureFrame(width: number, height: number, aspect: number) {
  if (![width, height, aspect].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error("Invalid capture frame dimensions");
  }
  const cropWidth = Math.min(width, height * aspect);
  const cropHeight = cropWidth / aspect;
  return { x: (width - cropWidth) / 2, y: (height - cropHeight) / 2, width: cropWidth, height: cropHeight };
}

/** Project normalized editor coordinates into the cropped output frame. */
export function frameCoordinates(x: number, y: number, width: number, height: number, aspect: number) {
  const frame = captureFrame(width, height, aspect);
  return { x: (x * width - frame.x) / frame.width, y: (y * height - frame.y) / frame.height };
}
