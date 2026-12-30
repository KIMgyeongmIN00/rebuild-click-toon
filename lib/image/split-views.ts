"use client";

/** Cuts a side | back sheet (buildViewsPrompt) at its middle into two pictures. */
export async function splitViews(url: string): Promise<{ side: File; back: File }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("view sheet unavailable");
  const sheet = await createImageBitmap(await response.blob());
  try {
    const width = Math.floor(sheet.width / 2);
    const half = async (left: number, name: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = sheet.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas 2d unavailable");
      context.drawImage(sheet, left, 0, width, sheet.height, 0, 0, width, sheet.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("toBlob failed");
      return new File([blob], `${name}.png`, { type: "image/png" });
    };
    return { side: await half(0, "side"), back: await half(sheet.width - width, "back") };
  } finally {
    sheet.close();
  }
}
