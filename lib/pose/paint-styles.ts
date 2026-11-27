/**
 * Image generation styles (planner spec docs/request-dev/image-style-request, 2026-11-28).
 * A style belongs to one coloring type (선화 · 흑백 · 컬러) and is picked in two steps.
 * Most styles carry a sample picture that is sent to the image model as a STYLE
 * REFERENCE, so results follow the planner's examples; "color_basic" keeps the
 * character's own coloring and sends none.
 *
 * The first set of styles (romance_fantasy … anime_cut) is no longer offered but stays
 * parseable and labelled for generations, saved scenes and feed examples made with it.
 */
export const TONE_IDS = ["line", "mono", "color"] as const;
export type Tone = (typeof TONE_IDS)[number];

export const STYLE_IDS = [
  "line_basic", "line_rough", "line_bold",
  "mono_screentone", "mono_grayscale", "mono_noir", "mono_hatching",
  "color_basic", "color_simple", "color_flat", "color_cel", "color_webtoon", "color_soft",
  "color_painting", "color_watercolor", "color_pencil", "color_pixel",
] as const;
const LEGACY_STYLE_IDS = ["reference", "romance_fantasy", "modern_webtoon", "line_sketch", "mono_tone", "watercolor", "anime_cut"] as const;
export const PAINT_STYLE_IDS = [...STYLE_IDS, ...LEGACY_STYLE_IDS] as const;
export type PaintStyle = (typeof PAINT_STYLE_IDS)[number];
export type CurrentStyle = (typeof STYLE_IDS)[number];

export const TONES: Record<Tone, { label: string; sample: string; defaultStyle: CurrentStyle }> = {
  line: { label: "선화", sample: "/styles/thumb/line_bold.jpg", defaultStyle: "line_basic" },
  mono: { label: "흑백", sample: "/styles/thumb/mono_screentone.jpg", defaultStyle: "mono_screentone" },
  color: { label: "컬러", sample: "/styles/thumb/color_basic.jpg", defaultStyle: "color_basic" },
};

type StyleInfo = {
  label: string;
  hint: string;
  tone: Tone;
  /** Art direction for the prompt; null keeps the character reference's own rendering. */
  direction: string | null;
  /** Sample picture sent as the style reference (public/styles/ref). */
  reference: string | null;
  /** Thumbnail in the picker (public/styles/thumb); null shows a placeholder. */
  thumb: string | null;
  legacy?: true;
};

const sample = (id: string) => ({ reference: `/styles/ref/${id}.jpg`, thumb: `/styles/thumb/${id}.jpg` });

export const PAINT_STYLES: Record<PaintStyle, StyleInfo> = {
  line_basic: { label: "기본 선화", hint: "깔끔하고 일정한 선", tone: "line", reference: null, thumb: null,
    direction: "clean black ink line art with steady, even line weight; tidy closed contours; no fills, no hatching, no shading" },
  line_rough: { label: "러프 스케치", hint: "연필로 그린 밑그림", tone: "line", reference: null, thumb: null,
    direction: "rough pencil sketch: loose, lively graphite strokes with a few overlapping searching lines and light construction marks; unfinished feel; no fills, no shading" },
  line_bold: { label: "강조 선화", hint: "강약이 뚜렷한 필압", tone: "line", ...sample("line_bold"),
    direction: "bold expressive ink line art with strong pen pressure, as in the style reference: very heavy black outer silhouette contours about three times thicker than the inner detail lines, tapered stroke ends, extra weight where lines overlap or cast shadow, crisp high-contrast black on white; no fills, no shading, no gray. Any background is drawn with thinner, lighter lines so the characters stand out" },
  mono_screentone: { label: "만화 스크린톤", hint: "망점 톤의 흑백 만화", tone: "mono", ...sample("mono_screentone"),
    direction: "black-and-white manga page rendering: inked lines with halftone dot screentone for shading and mid-tones; no color" },
  mono_grayscale: { label: "그레이스케일", hint: "회색 단계로 표현", tone: "mono", ...sample("mono_grayscale"),
    direction: "black-and-white manga illustration shaded with smooth grayscale values: solid blacks, clean inks and soft gray gradients; no color" },
  mono_noir: { label: "느와르", hint: "강한 명암의 흑백", tone: "mono", ...sample("mono_noir"),
    direction: "film-noir black-and-white: dramatic hard light from one side, deep black shadows covering large areas, strong cast shadows, high contrast and slight film grain; no color" },
  mono_hatching: { label: "해칭", hint: "선을 겹쳐 그린 명암", tone: "mono", ...sample("mono_hatching"),
    direction: "pure black-and-white ink only, no gray tones: solid black fills and shading built from parallel and cross-hatched ink strokes; no color" },
  color_basic: { label: "기본", hint: "캐릭터의 원래 채색 그대로", tone: "color", reference: null, thumb: "/styles/thumb/color_basic.jpg",
    direction: "keep the character reference image's own art style exactly: the same line quality, coloring, shading and rendering. Do not restyle it into any other style" },
  color_simple: { label: "간단 채색", hint: "낙서처럼 가볍고 간결하게", tone: "color", ...sample("color_simple"),
    direction: "light, casual coloring like a quick doodle: clean lines with simple base colors and only minimal, sparse shading" },
  color_flat: { label: "플랫 채색", hint: "명암 없는 균일한 색 면", tone: "color", ...sample("color_flat"),
    direction: "flat coloring: every area filled with one uniform color, no shading, no gradients, no highlights beyond the line art" },
  color_cel: { label: "셀 채색", hint: "뚜렷한 명암 경계", tone: "color", ...sample("color_cel"),
    direction: "anime cel shading: crisp hard-edged shadow shapes with one shadow tone per color and clean highlights" },
  color_webtoon: { label: "웹툰풍", hint: "깔끔하고 정돈된 웹툰 채색", tone: "color", ...sample("color_webtoon"),
    direction: "polished Korean webtoon coloring: clean digital lines, tidy cel shadows softened at the edges, glossy hair highlights, bright clean finish" },
  color_soft: { label: "소프트 채색", hint: "부드러운 명암과 그라데이션", tone: "color", ...sample("color_soft"),
    direction: "soft shading: smooth gradients and airbrushed light and shadow, gentle blended transitions, soft glow" },
  color_painting: { label: "페인팅", hint: "회화적인 표현", tone: "color", ...sample("color_painting"),
    direction: "painterly digital painting: visible brushwork, rich rendered light and color, line art mostly absorbed into the paint" },
  color_watercolor: { label: "수채화", hint: "물감 번짐 효과", tone: "color", ...sample("color_watercolor"),
    direction: "watercolor illustration: transparent washes, soft color bleeding and blooms, visible paper texture, light pencil or ink lines" },
  color_pencil: { label: "색연필", hint: "손그림 질감", tone: "color", ...sample("color_pencil"),
    direction: "colored-pencil drawing: hand-drawn pencil strokes, visible grain and paper tooth, layered colors" },
  color_pixel: { label: "픽셀 아트", hint: "낮은 해상도의 픽셀과 제한된 색", tone: "color", ...sample("color_pixel"),
    direction: "pixel art: low-resolution square pixels clearly visible, limited color palette, hard pixel edges with no anti-aliasing or blur" },

  reference: { label: "원본 그림체", hint: "캐릭터 이미지의 그림체 그대로", tone: "color", reference: null, thumb: null, legacy: true,
    direction: "keep the character reference image's own art style exactly: the same line quality, coloring, shading and rendering. Do not restyle it into any other style" },
  romance_fantasy: { label: "로판 웹툰", hint: "섬세한 선, 화사한 빛", tone: "color", reference: null, thumb: null, legacy: true,
    direction: "Korean romance-fantasy webtoon style: elegant, delicate linework, soft glowing cel shading, refined detail on costumes and hair" },
  modern_webtoon: { label: "현대 웹툰", hint: "깔끔한 선, 선명한 명암", tone: "color", reference: null, thumb: null, legacy: true,
    direction: "modern Korean webtoon style: clean digital lineart, flat cel shading with crisp shadow shapes, contemporary look" },
  line_sketch: { label: "라인 스케치", hint: "채색 없는 선화", tone: "line", reference: null, thumb: null, legacy: true, direction: null },
  mono_tone: { label: "흑백 톤", hint: "스크린톤 흑백 만화", tone: "mono", reference: null, thumb: null, legacy: true,
    direction: "black-and-white manga style: inked lines with grayscale screentone shading, no color at all" },
  watercolor: { label: "수채 삽화", hint: "번지는 물감, 종이 질감", tone: "color", reference: null, thumb: null, legacy: true,
    direction: "watercolor illustration: soft transparent washes, gentle color bleeding, visible paper texture, light ink outlines" },
  anime_cut: { label: "애니 컷", hint: "TV 애니 한 장면", tone: "color", reference: null, thumb: null, legacy: true,
    direction: "Japanese TV-anime key frame style: bold clean lines, two-tone cel shading, vivid colors" },
};

export const DEFAULT_STYLE: CurrentStyle = "color_basic";

export const stylesOfTone = (tone: Tone): CurrentStyle[] => STYLE_IDS.filter((id) => PAINT_STYLES[id].tone === tone);

/** The picker's choice for any saved style; first-generation styles map to their closest successor. */
export function currentStyleOf(style: PaintStyle | null | undefined, renderMode?: "sketch" | "color"): CurrentStyle {
  if (!style) return renderMode === "sketch" ? "line_basic" : DEFAULT_STYLE;
  if ((STYLE_IDS as readonly string[]).includes(style)) return style as CurrentStyle;
  const successor: Record<(typeof LEGACY_STYLE_IDS)[number], CurrentStyle> = {
    reference: "color_basic", romance_fantasy: "color_soft", modern_webtoon: "color_webtoon", line_sketch: "line_basic",
    mono_tone: "mono_screentone", watercolor: "color_watercolor", anime_cut: "color_cel",
  };
  return successor[style as (typeof LEGACY_STYLE_IDS)[number]];
}

/** Line art is the sketch render mode; black-and-white and color render in full. */
export const renderModeForStyle = (style: PaintStyle): "sketch" | "color" => PAINT_STYLES[style].tone === "line" ? "sketch" : "color";
