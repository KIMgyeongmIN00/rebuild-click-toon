/**
 * Drawing styles offered at the bottom of the workroom. Line sketch maps to the
 * existing sketch render mode; every other style is a colored render with an
 * art-direction line in the prompt. Generations saved before styles existed
 * have no style and keep their original prompt.
 */
export const PAINT_STYLE_IDS = ["reference", "romance_fantasy", "modern_webtoon", "line_sketch", "mono_tone", "watercolor", "anime_cut"] as const;
export type PaintStyle = (typeof PAINT_STYLE_IDS)[number];

export const PAINT_STYLES: Record<PaintStyle, { label: string; hint: string; direction: string | null }> = {
  reference: { label: "원본 그림체", hint: "캐릭터 이미지의 그림체 그대로", direction: "keep the character reference image's own art style exactly: the same line quality, coloring, shading and rendering. Do not restyle it into any other style" },
  romance_fantasy: { label: "로판 웹툰", hint: "섬세한 선, 화사한 빛", direction: "Korean romance-fantasy webtoon style: elegant, delicate linework, soft glowing cel shading, refined detail on costumes and hair" },
  modern_webtoon: { label: "현대 웹툰", hint: "깔끔한 선, 선명한 명암", direction: "modern Korean webtoon style: clean digital lineart, flat cel shading with crisp shadow shapes, contemporary look" },
  line_sketch: { label: "라인 스케치", hint: "채색 없는 선화", direction: null },
  mono_tone: { label: "흑백 톤", hint: "스크린톤 흑백 만화", direction: "black-and-white manga style: inked lines with grayscale screentone shading, no color at all" },
  watercolor: { label: "수채 삽화", hint: "번지는 물감, 종이 질감", direction: "watercolor illustration: soft transparent washes, gentle color bleeding, visible paper texture, light ink outlines" },
  anime_cut: { label: "애니 컷", hint: "TV 애니 한 장면", direction: "Japanese TV-anime key frame style: bold clean lines, two-tone cel shading, vivid colors" },
};

/** Line sketch is the sketch render mode; the others render in color. */
export const renderModeForStyle = (style: PaintStyle): "sketch" | "color" => style === "line_sketch" ? "sketch" : "color";
