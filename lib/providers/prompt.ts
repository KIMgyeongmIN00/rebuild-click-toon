import { creationLines } from "@/lib/characters/creation";
import { CharacterMeta } from "@/types/character";
import { FigureLayout, PoseState } from "@/types/pose";
import { PAINT_STYLES, type PaintStyle, type Tone } from "@/lib/pose/paint-styles";
import { describeFigureFraming } from "@/lib/providers/figure-layout";
import { sceneAnalysisLines, sceneFacingLines, type SceneAnalysis, type SceneFacing } from "@/lib/providers/scene-analysis";

export type PromptCharacter = { name: string; meta: CharacterMeta };

/** 마네킹 1체 = 캐릭터 1명 + 화면상의 위치 서술. 같은 캐릭터가 여러 체를 맡을 수 있다. */
export type PromptFigure = {
  /** characters 배열의 인덱스. 그대로 [IMAGE n]의 n-1이 된다. */
  characterIndex: number;
  /** describeFigurePlacement가 만든 위치 서술. 예: "on the LEFT" */
  descriptor: string;
  /** The mannequin's tint in the render, when the render is color-coded. */
  color?: string;
  /** 캡처 시점 신체 지점의 화면 좌표. 없으면(옛 요청) 구도 지시를 넣지 않는다. */
  landmarks?: FigureLayout["landmarks"];
};

/**
 * 스타일이 허용하는 명암 정도. 공통 문장(조명·OUTPUT)이 스타일 지시와 부딪히지 않도록
 * 여기서 한 번 정하고 두 곳이 같이 따른다. Record라서 스타일을 추가하면 컴파일러가
 * 이 표도 채우라고 알려 준다.
 *  - full: 빛과 그림자를 칠한다 · minimal: 아주 적게 · none: 칠하지 않는다
 *  - own: 캐릭터 레퍼런스의 원래 채색을 따른다 · sample: 내 그림체의 그림을 따른다
 */
export type Shading = "full" | "minimal" | "none" | "own" | "sample";
const STYLE_SHADING: Record<PaintStyle, Shading> = {
  line_basic: "none", line_rough: "none", line_bold: "none", line_sketch: "none",
  mono_screentone: "full", mono_grayscale: "full", mono_noir: "full", mono_hatching: "full", mono_tone: "full",
  color_basic: "own", reference: "own",
  color_simple: "minimal",
  color_flat: "none",
  color_cel: "full", color_webtoon: "full", color_soft: "full", color_painting: "full",
  color_watercolor: "full", color_pencil: "full", color_pixel: "full",
  romance_fantasy: "full", modern_webtoon: "full", watercolor: "full", anime_cut: "full",
};

const LIGHT_SHADOWS: Record<Shading, string> = {
  full: "Cast shadows accordingly.",
  minimal: "Keep shadows minimal and sparse, as the art style asks.",
  none: "Show it only through the overall color mood: no shading, no cast shadows, no gradients.",
  own: "Shade for this light the same way the character reference is shaded.",
  sample: "Shade for this light the same way the style reference is shaded.",
};

const OUTPUT_COLORING: Record<Shading, string> = {
  full: "with proper interior coloring and light/shadow shading",
  minimal: "with clean interior coloring and only minimal, sparse shading",
  none: "with flat, uniform interior colors — no shading, no gradients, no cast shadows",
  own: "with interior coloring and shading done the way the character reference is drawn",
  sample: "with interior coloring and shading done the way the style reference is drawn",
};

const toneOf = (pose: PoseState): Tone => pose.style ? PAINT_STYLES[pose.style].tone : pose.renderMode === "sketch" ? "line" : "color";

/** 내 그림체 replaces the built-in style's direction; the coloring type stays the chosen one. */
const DRAWING_STYLE_DIRECTION: Record<Tone, string> = {
  line: "the hand of the artist who drew the style reference: the same line weight, stroke character and way of simplifying faces and hands, as line art only",
  mono: "the hand of the artist who drew the style reference: the same line weight, stroke character, way of simplifying faces and hands, and texture, in black and white",
  color: "the hand of the artist who drew the style reference: the same line weight, stroke character, way of simplifying faces and hands, coloring, shading and texture",
};

/** The ART STYLE text of a scene; null keeps the character's own rendering. */
export const styleDirectionOf = (pose: PoseState): string | null =>
  pose.drawingStyleId ? DRAWING_STYLE_DIRECTION[toneOf(pose)] : pose.style ? PAINT_STYLES[pose.style].direction : null;

/** The shading level the prompt asks for; the pre-generation analysis follows the same value. */
export function shadingFor(pose: PoseState): Shading {
  if (pose.drawingStyleId) return toneOf(pose) === "line" ? "none" : "sample";
  if (pose.style) return STYLE_SHADING[pose.style];
  return pose.renderMode === "sketch" ? "none" : "full";
}

function describeLight(pose: PoseState, shading: Shading, mono: boolean): string {
  const { x, y, intensity, color } = pose.light2d;
  const horiz = x < -0.33 ? "left" : x > 0.33 ? "right" : "center";
  const vert = y > 0.33 ? "top" : y < -0.33 ? "bottom" : "middle";
  let dir: string;
  if (horiz === "center" && vert === "middle") dir = "soft frontal";
  else if (horiz === "center") dir = `${vert}`;
  else if (vert === "middle") dir = `${horiz} side`;
  else dir = `${vert}-${horiz}`;
  const strength =
    intensity < 0.8 ? "dim" : intensity > 2.6 ? "strong" : "moderate";
  // 흑백 그림에 빛 색을 주면 "No color at all"과 부딪힌다.
  const tint = mono ? "" : `, light color ${color}`;
  return `Lighting: ${strength} key light coming from the ${dir} of the frame${tint}. ${LIGHT_SHADOWS[shading]}`;
}

const listParts = (parts: string[]) =>
  parts.length <= 2 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

// 캡처의 잘림(반신·전신)을 지키게 하는 구도 블록. landmarks가 있는 피규어가 없으면 빈 배열.
function framingLines(
  figures: PromptFigure[],
  characters: PromptCharacter[],
  multi: boolean,
  poseNo: number,
): string[] {
  const framed = figures.flatMap((f) => {
    const framing = describeFigureFraming(f.landmarks);
    const c = characters[f.characterIndex];
    return framing && c ? [{ f, c, framing }] : [];
  });
  if (!framed.length) return [];

  const lines = [`FRAMING — keep the camera distance and crop of [IMAGE ${poseNo}] exactly:`];
  for (const { f, c, framing } of framed) {
    const who = multi ? `the ${f.color ? `${f.color} ` : ""}mannequin ${f.descriptor} ("${c.name}")` : "the character";
    const parts: string[] = [];
    parts.push(framing.inside.length ? `inside the frame: ${listParts(framing.inside)}` : "no tracked body point is inside the frame");
    if (framing.outside.length) parts.push(`outside the frame: ${listParts(framing.outside)}`);
    if (framing.edges.length) parts.push(`the body runs past the ${listParts(framing.edges)} edge${framing.edges.length > 1 ? "s" : ""}`);
    if (framing.heightPercent) parts.push(`the visible part spans about ${framing.heightPercent}% of the frame height`);
    lines.push(`- ${who}: ${framing.shot ? `${framing.shot} — ` : ""}${parts.join("; ")}.`);
  }
  if (framed.some(({ framing }) => framing.outside.length)) {
    lines.push(
      `Keep every crop as captured: do NOT zoom out, do NOT extend a cropped figure to full body, and do NOT draw body parts that are outside the frame — the frame edge cuts them off.`,
    );
  }
  if (framed.some(({ framing }) => framing.shot === "FULL BODY")) {
    lines.push(`Keep every full-body figure whole: do not cut off its head or feet, and do not zoom in.`);
  }
  lines.push(`Keep each figure at the same place and size in the frame; do not re-center or re-compose the shot.`);
  return lines;
}

// 캐릭터 1명분 정체성 블록. 여러 명일 때는 어느 이미지의 누구인지 헷갈리지
// 않도록 지시문에 이름과 이미지 번호를 함께 박는다.
function characterBlock(
  c: PromptCharacter,
  index: number,
  sketch: boolean,
  multi: boolean,
  restyled = false,
): string[] {
  const no = index + 1;
  const meta = c.meta;
  const lines: string[] = [];

  lines.push(`[IMAGE ${no}] is the CHARACTER REFERENCE for "${c.name}".`);
  lines.push(
    multi
      ? `Preserve "${c.name}"'s identity EXACTLY as shown in [IMAGE ${no}] — same face and facial features, same hairstyle and hair color, same outfit and its design${sketch ? "" : ", same color palette"}. ${restyled ? "Do not redesign, age, or alter this character; only the drawing style changes, as described under ART STYLE." : "Do not redesign, restyle, age, or alter this character."}`
      : `Preserve this character's identity EXACTLY — same face and facial features, same hairstyle and hair color, same outfit and its design${sketch ? "" : ", same color palette"}. ${restyled ? "Do not redesign, age, or alter the character; only the drawing style changes, as described under ART STYLE." : "Do not redesign, restyle, age, or alter the character."}`,
  );

  // Reference sheets are often T-poses; the model copied that pose instead of
  // the mannequin's, so the reference is limited to appearance in words.
  lines.push(`Use [IMAGE ${no}] ONLY for how ${multi ? `"${c.name}"` : "the character"} looks. Ignore its pose, arm and leg positions, body angle, framing and background — it is a reference sheet, not the scene.`);

  const label = multi ? `"${c.name}" — ` : "";
  if (meta.mainConcept) lines.push(`${label}Character concept: ${meta.mainConcept}.`);
  if (meta.outfit) lines.push(`${label}Outfit: ${meta.outfit}.`);
  if (meta.gender) lines.push(`${label}Gender: ${meta.gender}.`);
  if (meta.proportions?.heads)
    lines.push(
      `${label}Proportions: roughly a ${meta.proportions.heads}-head figure.`,
    );
  if (meta.proportions?.build) lines.push(`${label}Build: ${meta.proportions.build}.`);
  if (meta.proportions?.buildNotes)
    lines.push(`${label}Build notes: ${meta.proportions.buildNotes}`);
  // A chosen drawing style replaces the character's own art style notes.
  if (meta.styleNotes && !restyled) lines.push(`${label}Art style: ${meta.styleNotes}`);
  if (meta.tags?.length) lines.push(`${label}Tags: ${meta.tags.join(", ")}.`);

  return lines;
}

// 이미지들을 명시적으로 라벨링([IMAGE 1..N]=캐릭터, [IMAGE N+1]=포즈 마네킹)하고,
// 정체성 보존을 강하게, 마네킹 아티팩트(회색/어두운 배경/그리드/3D 룩)를 구체적으로
// 억제하도록 구조화한다. (AI 퀄리티 개선 — 캐릭터 일치도·포즈 정확도·마네킹 누출 방지)
//
// 캐릭터가 2명 이상이면 합성 렌더 한 장에 마네킹이 여러 체 들어간다. 이미지
// API에는 "이미지의 이 부분이 저 캐릭터"라고 지정할 수단이 없으므로, 화면상의
// 위치 서술(figures[].descriptor)로 마네킹과 [IMAGE n]을 이어 준다.
export function buildPrompt(
  characters: PromptCharacter[],
  figures: PromptFigure[],
  pose: PoseState,
  extra?: string,
  /** How many style pictures the adapter sends from [IMAGE N+2] on (true: one). */
  styleImage: boolean | number = false,
  /** Checked pre-generation analysis (QA-02); absent when the flag is off or the analysis failed. */
  sceneAnalysis?: SceneAnalysis | null,
  /** Facing-only block (PRE_ANALYSIS_MODE=facing, or full when the analysis failed); unused when sceneAnalysis is set. */
  sceneFacing?: SceneFacing | null,
  compositionImage = false,
  /** Pictures sent after every other image, in this order. */
  viewImages: { characterIndex: number; view: "back" }[] = [],
): string {
  const direction = styleDirectionOf(pose);
  const tone = toneOf(pose);
  const sketch = tone === "line";
  const mono = tone === "mono";
  // Every style except the character's own one restyles the drawing.
  const restyled = Boolean(pose.drawingStyleId || (direction && pose.style !== "color_basic" && pose.style !== "reference"));
  const shading = shadingFor(pose);
  // 레퍼런스 번호는 고유 캐릭터 수, 장면·출력 지시는 피규어 수를 쓴다. 한 캐릭터가
  // 두 체를 맡으면 레퍼런스는 한 장이지만 그려야 할 인물은 둘이다.
  const n = characters.length;
  const mapped = figures.filter((f) => characters[f.characterIndex]);
  const figureCount = Math.max(mapped.length, n);
  const multi = figureCount > 1;
  const poseNo = n + 1;
  const styleNo = n + 2;
  const lines: string[] = [];

  // ── 캐릭터 정체성 ([IMAGE 1..N]) ──
  characters.forEach((c, i) => {
    lines.push(...characterBlock(c, i, sketch || mono, multi, restyled));
  });

  // ── 포즈 ([IMAGE N+1]) + 마네킹↔캐릭터 매핑 + 마네킹 억제 ──
  if (multi) {
    lines.push(
      `[IMAGE ${poseNo}] is a POSE REFERENCE — plain light-gray 3D mannequins showing ${figureCount} figures posed together in one scene. Every character's pose comes ONLY from this image, never from the character references. Copy the body poses and the spatial arrangement exactly: joint angles, arm and hand positions, limb directions, torso orientation, head tilt, weight distribution, and where each figure stands relative to the others.`,
    );
    lines.push(`Figure-to-character mapping in [IMAGE ${poseNo}]:`);
    for (const f of figures) {
      const c = characters[f.characterIndex];
      if (!c) continue;
      lines.push(
        `- the ${f.color ? `${f.color} ` : ""}mannequin ${f.descriptor} is "${c.name}" — draw it as [IMAGE ${f.characterIndex + 1}].`,
      );
    }
    if (figures.some((f) => f.color)) {
      lines.push(
        `The mannequins are tinted different colors ONLY so you can tell which limbs belong to whom where they overlap. Follow each colored mannequin's own arms, hands and legs. Never use these tint colors for the characters' clothes, skin or hair.`,
      );
    }
    // 같은 캐릭터가 여러 체를 맡으면 한 명으로 합쳐 그리지 않도록 따로 짚는다.
    characters.forEach((c, i) => {
      const count = mapped.filter((f) => f.characterIndex === i).length;
      if (count > 1) {
        lines.push(
          `"${c.name}" plays ${count} figures in this scene: draw each of them as the same character from [IMAGE ${i + 1}], each in its own pose and place.`,
        );
      }
    });
    lines.push(
      `Each figure must keep its OWN character's identity from its own reference image. Do not blend, swap, or merge the characters, and do not add any character that is not in the mapping above. Draw exactly ${figureCount} figures — no more, no fewer.`,
    );
    lines.push(
      `Do NOT reproduce anything about the mannequins' appearance: not their gray/matte material, not the plain studio background, not the grid floor, not the 3D-render/CGI look, not their shadows. They are pose guides only.`,
    );
  } else {
    lines.push(
      `[IMAGE ${poseNo}] is a POSE REFERENCE — a plain light-gray 3D mannequin. The character's pose comes ONLY from this image, never from the character reference. Copy the body pose exactly: joint angles, arm and hand positions, limb directions, torso orientation, head tilt, and weight distribution.`,
    );
    lines.push(
      `Do NOT reproduce anything about the mannequin's appearance: not its gray/matte material, not the plain studio background, not the grid floor, not the 3D-render/CGI look, not its shadows. It is a pose guide only.`,
    );
  }

  // ── 스타일 참고 ([IMAGE N+2]) ──
  const styleCount = Number(styleImage);
  if (styleCount > 1) {
    const names = Array.from({ length: styleCount }, (_, i) => `[IMAGE ${styleNo + i}]`).join(", ");
    lines.push(
      `${names} together are the STYLE REFERENCE: ${styleCount} drawings by one artist. Draw the final image in exactly the rendering style they share: their line weight and line quality, ${sketch ? "their line-only treatment" : mono ? "their tone treatment, in black and white" : "their coloring and shading method"}, their textures and finish. They show unrelated example people: do NOT copy those people's faces, hair, eyes, clothes, accessories, colors, poses, framing or backgrounds, nor any text in them. Every character's appearance${sketch || mono ? "" : " and colors"} come only from their own character reference.`,
    );
  } else if (styleCount) {
    lines.push(
      `[IMAGE ${styleNo}] is a STYLE REFERENCE. Draw the final image in exactly this rendering style: its line weight and line quality, ${sketch ? "its line-only treatment" : mono ? "its black-and-white tone treatment" : "its coloring and shading method"}, its textures and finish. It shows an unrelated example person: do NOT copy that person's face, hair, eyes, clothes, accessories, colors, pose, framing or background. Every character's appearance${sketch || mono ? "" : " and colors"} come only from their own character reference.`,
    );
  }

  if (compositionImage) {
    lines.push(
      `[IMAGE ${styleNo + styleCount}] is a COMPOSITION REFERENCE. Use its framing, figure placement and pose only to clarify details consistent with [IMAGE ${poseNo}] and the current scene. Follow the pose render and current scene whenever they differ. Preserve the assigned character identities, chosen style and chosen background. Ignore the example's subject appearance, outfit, colors, style and background.`,
    );
  }

  // ── 뒷모습 참고 (맨 뒤 이미지) ──
  viewImages.forEach(({ characterIndex, view }, i) => {
    const imageNo = styleNo + styleCount + Number(compositionImage) + i;
    lines.push(`[IMAGE ${imageNo}] shows the SAME character as [IMAGE ${characterIndex + 1}] ("${characters[characterIndex].name}") from the ${view}. This scene shows the character from that direction: take the back of the hair and the back of the outfit from it. It is not another person. Ignore its pose, framing, background and which way it faces.`);
  });

  // ── 구도 (캡처의 잘림 · 화면 위치) — landmarks가 없는 옛 요청은 생략 ──
  lines.push(...framingLines(figures, characters, multi, poseNo));

  // 선화가 아닐 때만 광원 지시. 그림자 요구는 스타일의 명암 정도를 따른다.
  if (!sketch) lines.push(describeLight(pose, shading, mono));
  if (direction) lines.push(`ART STYLE: ${direction}.`);

  // 자동 배경 (absent on older scenes: keep their original behavior).
  if (pose.background === "white") {
    lines.push(`BACKGROUND: a plain, pure white (#FFFFFF) background only — no scenery, no props, no floor, no gradient.`);
  } else if (pose.background === "transparent") {
    lines.push(`BACKGROUND: the background must be fully transparent (alpha channel) — no backdrop, no floor, no ground shadow, no scenery, no props, no gradient. Keep the characters themselves fully opaque.`);
  } else if (pose.background === "auto") {
    lines.push(`BACKGROUND: draw a background scene that suits the composition, the poses and the situation${sketch ? ", in the same line-art style" : mono ? ", in the same black-and-white style" : ", in the same art style"}. Keep the characters as the clear focus.`);
  }
  const transparent = pose.background === "transparent";
  const plainWhite = pose.background === "white" || (pose.background === undefined && sketch);
  const noScene = plainWhite || transparent;

  // ── 출력 ──
  if (sketch) {
    const ground = transparent ? " on a transparent background" : plainWhite ? " on a plain white background" : "";
    const scene = noScene ? ", no background scene" : "";
    lines.push(
      multi
        ? `OUTPUT: black-and-white LINE ART only — ink lines of all ${figureCount} figures together in one scene, each drawn as its mapped character in its mapped pose${ground}. No color fills, no shading, no gradients, no lighting${scene}, no mannequin or skeleton overlay.`
        : `OUTPUT: black-and-white LINE ART only — ink lines of the character in the new pose${ground}. No color fills, no shading, no gradients, no lighting${scene}, no mannequin or skeleton overlay.`,
    );
  } else if (mono) {
    const monoFinish = pose.style === "mono_tone" ? "shaded with grayscale screentone" : "rendered in the black-and-white style above";
    lines.push(
      multi
        ? `OUTPUT: a single high-quality black-and-white illustration showing all ${figureCount} figures together in one scene, each drawn as its mapped character in its mapped pose, ${monoFinish}. No color at all, no mannequins, no skeletons, no grid, no 3D-render artifacts.`
        : `OUTPUT: a single high-quality black-and-white illustration of the character in the new pose, ${monoFinish}. No color at all, no mannequin, no skeleton, no grid, no 3D-render artifacts.`,
    );
  } else {
    lines.push(
      multi
        ? `OUTPUT: a single high-quality, fully colored illustration showing all ${figureCount} figures together in one scene, each drawn as its mapped character in its mapped pose, ${OUTPUT_COLORING[shading]}. No mannequins, no skeletons, no grid, no 3D-render artifacts.`
        : `OUTPUT: a single high-quality, fully colored illustration of the character in the new pose, ${OUTPUT_COLORING[shading]}. No mannequin, no skeleton, no grid, no 3D-render artifacts.`,
    );
  }
  lines.push(`Compose for a ${pose.aspect} frame.`);

  // 생성 전 분석(QA-02)은 고정 지시 뒤에 둔다. 인원·매핑·잘림·스타일·명암은 위 블록이 정한다.
  const labels = figures.map((f) => {
    const c = characters[f.characterIndex];
    if (!c) return "";
    return multi ? `the ${f.color ? `${f.color} ` : ""}mannequin ${f.descriptor} ("${c.name}")` : "the character";
  });
  if (sceneAnalysis) {
    lines.push(...sceneAnalysisLines(sceneAnalysis, {
      labels,
      poseNo,
      tone,
      shading,
      autoBackground: !noScene,
      styleDirection: direction ?? undefined,
    }));
  } else if (sceneFacing) {
    lines.push(...sceneFacingLines(sceneFacing, { labels, poseNo }));
  }

  // 추가 지시는 마지막에 붙지만, 작업실에서 정한 자세·구도·매핑을 조용히 덮어쓰지 못하게 한다.
  if (extra) {
    lines.push(
      `PRIORITY: the pose, framing and figure-to-character mapping above are fixed by the user's workshop scene. Apply the additional direction below only where it does not change them, unless it explicitly asks to change them.`,
    );
    lines.push(`Additional direction: ${extra}`);
  }
  return lines.join("\n");
}

// 경로 B — 단일 러프 이미지를 정제된 캐릭터 컨셉아트로. (kind='concept')
// 입력 이미지 1장 + 캐릭터 메타로, 정면 전신 컨셉 일러스트를 생성한다.
export function buildConceptPrompt(
  characterName: string,
  meta: CharacterMeta,
  extra?: string,
): string {
  const lines: string[] = [];
  lines.push(
    `[IMAGE 1] is a rough/single reference of a character${characterName ? ` named "${characterName}"` : ""}.`,
  );
  lines.push(
    `Produce a polished, front-facing full-body CHARACTER CONCEPT ART based on it: refine the rough reference into a clean, coherent, professional character design illustration.`,
  );
  lines.push(
    `Preserve the character's core identity from the reference — silhouette, key features, hairstyle, outfit, and color palette — but elevate the rendering quality and consistency.`,
  );
  if (meta.mainConcept) lines.push(`Concept: ${meta.mainConcept}.`);
  if (meta.outfit) lines.push(`Outfit: ${meta.outfit}.`);
  if (meta.gender) lines.push(`Gender: ${meta.gender}.`);
  if (meta.proportions?.heads)
    lines.push(`Proportions: roughly a ${meta.proportions.heads}-head figure.`);
  if (meta.styleNotes) lines.push(`Art style: ${meta.styleNotes}.`);
  lines.push(
    `OUTPUT: a single clean full-body character concept illustration on a plain neutral background. No text, no watermark, no multiple panels.`,
  );
  if (extra) lines.push(`Additional direction: ${extra}`);
  return lines.join("\n");
}

const REFERENCE_ROLES = {
  style: "a DRAWING STYLE reference: follow only its line quality and coloring. Do not copy its person, clothes, pose or background",
  outfit: "a CLOTHING AND PROP reference: draw these clothes and props on the character. Where it differs from the written outfit, follow the image. Do not copy the person wearing them",
  mood: "a MOOD reference: follow only its overall atmosphere and color palette. Do not copy its person, pose or background",
} as const;

// 선택만으로 새 캐릭터를 그린다. 이미지는 roles 순서대로 [IMAGE 1..N]이고, 없으면 글만 보낸다.
export function buildCreatePrompt(characterName: string, meta: CharacterMeta, roles: (keyof typeof REFERENCE_ROLES)[]): string {
  return [
    `Design one original webtoon character named "${characterName}" and draw CHARACTER CONCEPT ART of them: front-facing, full body from head to toe, standing naturally with the arms relaxed.`,
    ...creationLines(meta),
    ...roles.map((role, i) => `[IMAGE ${i + 1}] is ${REFERENCE_ROLES[role]}.`),
    ...(roles.includes("style") ? [] : ["Art style: clean modern Korean webtoon — crisp line art, soft cel shading, natural colors."]),
    "Every written choice above must be visible. Keep the clothing appropriate for the character's age.",
    "OUTPUT: exactly one character on a plain neutral background. No text, no watermark, no extra views, no panels.",
  ].join("\n");
}

// 앞 그림 한 장으로 옆·뒤를 한 장에 나란히 그린다. 화면이 정확히 반으로 나눠 쓴다(lib/image/split-views.ts).
export function buildViewsPrompt(characterName: string, meta: CharacterMeta): string {
  return [
    `[IMAGE 1] shows the character "${characterName}" from the front.`,
    "Draw the SAME character twice on one landscape sheet, as a model turnaround: in the left half a full side view (exact profile, facing the left edge), in the right half a full back view (facing away, face not visible).",
    "Keep the identity exactly: hairstyle and hair color, body proportions, every piece of clothing, colors, accessories, and the drawing style of [IMAGE 1]. Continue details the front does not show in the most natural way; do not add new ones.",
    "Both figures stand upright with relaxed arms, full body from head to toe, at the same scale. Center each one in its own half, with clear empty space at the middle of the sheet: nothing may cross the center line.",
    ...(meta.outfit ? [`Outfit: ${meta.outfit}.`] : []),
    "OUTPUT: only these two views on one plain neutral background. No front view, no text, no labels, no divider line, no watermark.",
  ].join("\n");
}
