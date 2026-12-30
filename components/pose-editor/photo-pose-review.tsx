"use client";

import { useT } from "@/lib/i18n/client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Canvas, useThree } from "@react-three/fiber";
import { Grid, Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { Button } from "@/components/ui/button";
import { buildPhotoFigures, type PhotoAnalysis, type PhotoSceneChoice } from "@/lib/pose/photo-scene";
import type { CharacterWithUrls } from "@/types/character";
import type { Figure } from "@/types/pose";
import { BADGE_GAP, poseTopHeight } from "@/lib/pose/pose-silhouette";
import { FIGURE_COLORS } from "@/lib/pose/figure-colors";
import { photoCameraState, type PhotoCameraState } from "@/lib/pose/photo-camera";
import { UltimateRigFigure } from "./ultimate-rig-studio";
import { PhotoPoseFeedback } from "@/components/result-feedback";
import { CANVAS_SURROUND } from "@/lib/pose/canvas-colors";
import { ChoiceButton } from "@/components/ui/choice-button";

/** Person 1 blue, person 2 teal (shared figure colors); a person left out is grey. */
export const PERSON_COLORS = FIGURE_COLORS.map((color) => color.hex);
const EXCLUDED_COLOR = "#6b626d"; // --muted, as hex because the 3D tint cannot read CSS
const noop = () => {};
/** Preview lens when the photo's lens was not estimated, in degrees. */
const PREVIEW_FOV = 35;

type Props = {
  analysis: PhotoAnalysis;
  /** The server's record of this analysis; without it no feedback buttons are shown. */
  feedbackId?: string | null;
  /** Object URL of the uploaded copy; owned and revoked by the caller. */
  photoUrl: string;
  imageAspect: number;
  characters: CharacterWithUrls[];
  /** Characters on the scene's current figures, offered as the defaults. */
  currentCharacterIds: (string | null)[];
  onApply: (choices: PhotoSceneChoice[]) => void;
  onClose: () => void;
};

/**
 * Step 1-2 of the photo flow: confirm the people found in the photo and pick a
 * character for each. The estimate is shown on the 3D rig itself, framed by
 * the estimated camera, instead of a separate 2D skeleton. Applying replaces
 * the scene's figures directly; there is no separate preview step.
 */
export function PhotoPoseReview({ analysis, feedbackId, photoUrl, imageAspect, characters, currentCharacterIds, onApply, onClose }: Props) {
  const t = useT();
  const known = useMemo(() => new Set(characters.map((character) => character.id)), [characters]);
  const [choices, setChoices] = useState<PhotoSceneChoice[]>(() => {
    const used = new Set<string>();
    return analysis.people.map((_, index) => {
      const current = currentCharacterIds[index];
      const characterId = current && known.has(current) && !used.has(current) ? current : null;
      if (characterId) used.add(characterId);
      return { include: true, characterId };
    });
  });
  const applyRef = useRef<HTMLButtonElement>(null);
  const included = choices.filter((choice) => choice.include).length;
  const byId = useMemo(() => new Map(characters.map((character) => [character.id, character])), [characters]);

  useEffect(() => {
    applyRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // Every person is drawn, so a person left out stays visible (grey) for comparison.
  const figures = useMemo(() => buildPhotoFigures(analysis, analysis.people.map(() => ({ include: true, characterId: null })), [], imageAspect, (() => {
    let next = 0;
    return () => `photo-${next++}`;
  })()), [analysis, imageAspect]);

  function choose(index: number, characterId: string | null) {
    // One character per person: taking a character moves it off the other person.
    setChoices((current) => current.map((choice, i) => i === index ? { include: true, characterId }
      : characterId && choice.characterId === characterId ? { ...choice, characterId: null } : choice));
  }

  const airborne = analysis.people.some((person, index) => choices[index]?.include && person.placement.support === "airborne");
  const labelFor = (index: number) => {
    const id = choices[index]?.characterId;
    return t("피규어 {0} · {1}", index + 1, id ? (byId.get(id)?.name ?? t("미배정")) : t("미배정"));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="photo-pose-review-title" className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-[var(--background)] shadow-xl">
        <div className="space-y-1 border-b border-[var(--border)] p-4">
          <h2 id="photo-pose-review-title" className="text-base font-semibold">{t("사진 속 인물 확인")}</h2>
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            {t("사진에서 {0}명을 찾았어요. 장면에 넣을 인물과 연기할 캐릭터를 골라 주세요. 가려진 부위는 AI가 추론해 채운 값이라 실제와 다를 수 있어요.", analysis.people.length)}
          </p>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <figure className="flex aspect-[4/5] items-center justify-center overflow-hidden rounded-lg bg-[var(--surface-2)]">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never uploaded anywhere else */}
              <img src={photoUrl} alt={t("올린 사진")} className="max-h-full max-w-full object-contain" />
            </figure>
            <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-[var(--canvas-surround)]" aria-label={t("AI가 추정한 자세 미리보기")}>
              <Canvas camera={{ position: [0, 1.5, 6], fov: PREVIEW_FOV }}>
                <color attach="background" args={[CANVAS_SURROUND]} />
                <ambientLight intensity={1.2} />
                <directionalLight position={[3, 5, 4]} intensity={2} />
                <Grid args={[12, 12]} cellSize={0.25} sectionSize={1} fadeDistance={20} infiniteGrid />
                <Suspense fallback={null}>
                  {figures.map((figure, index) => (
                    <group key={figure.id} position={figure.position} rotation={[0, figure.rotationY, 0]} scale={figure.scale}>
                      <UltimateRigFigure
                        pose={figure.ultimateRigPose!} x={0} index={index} figureScale={1} groundScale={figure.scale}
                        tint={choices[index]?.include ? PERSON_COLORS[index] : EXCLUDED_COLOR}
                        interactive={false} isDragging={false} showPoints={false} ikDragging={false} limitJoints
                        onSelect={noop} onRotate={noop} onDragging={noop} onHint={noop}
                      />
                      <Html position={[0, poseTopHeight(figure.ultimateRigPose!) + BADGE_GAP, 0]} center zIndexRange={[10, 0]}>
                        <span className="whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium text-[var(--on-dark)]" style={{ background: choices[index]?.include ? PERSON_COLORS[index] : EXCLUDED_COLOR }}>{t(labelFor(index))}</span>
                      </Html>
                    </group>
                  ))}
                </Suspense>
                <FrameEstimate analysis={analysis} figures={figures} aspect={imageAspect} />
              </Canvas>
              <p className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-[var(--surface)]/80 px-2 py-1 text-[10px] text-[var(--muted)]">{t("드래그해서 돌려 볼 수 있어요")}</p>
            </div>
          </div>
          {/* Optional: rating never gates applying or closing. */}
          <PhotoPoseFeedback feedbackId={feedbackId} />

          <ul className="space-y-2">
            {analysis.people.map((_, index) => {
              const choice = choices[index];
              return (
                <li key={index} className="space-y-2 rounded-lg border border-[var(--border)] p-3">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={choice.include} onChange={(event) => setChoices((current) => current.map((item, i) => i === index ? { ...item, include: event.target.checked } : item))} />
                    <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: PERSON_COLORS[index] }} />
                    {t("피규어 {0}", index + 1)}
                    {analysis.people.length > 1 && <span className="text-xs font-normal text-[var(--muted)]">{index === 0 ? t("사진 왼쪽") : t("사진 오른쪽")}</span>}
                  </label>
                  {characters.length > 0 && (
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("피규어 {0}의 캐릭터", index + 1)}>
                      {characters.map((character) => (
                        <ChoiceButton look="chip" selected={choice.characterId === character.id} key={character.id} type="button" role="radio" aria-checked={choice.characterId === character.id} disabled={!choice.include}
                          onClick={() => choose(index, character.id)}
                          className="pl-1">
                          {(character.thumb_url || character.ref_url)
                            // eslint-disable-next-line @next/next/no-img-element -- signed thumbnail URL
                            ? <img src={character.thumb_url ?? character.ref_url ?? undefined} alt="" className="h-7 w-7 rounded-full bg-[var(--surface)] object-cover object-[50%_8%]" />
                            : <span aria-hidden="true" className="h-7 w-7 rounded-full bg-[var(--surface-2)]" />}
                          {character.name}
                        </ChoiceButton>
                      ))}
                      <ChoiceButton look="chip" selected={choice.characterId === null} type="button" role="radio" aria-checked={choice.characterId === null} disabled={!choice.include} onClick={() => choose(index, null)}
                        >
                        {t("미적용")}
                      </ChoiceButton>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {characters.length === 0 && (
            <p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--muted)]">
              {t("아직 등록한 캐릭터가 없어요. 자세만 마네킹에 적용하고, 캐릭터는 나중에 장면 구성에서 배정할 수 있어요.")}
              <Link href="/characters/new" className="font-medium text-[var(--accent)] underline">{t("캐릭터 등록하러 가기")}</Link>
            </p>
          )}
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            {t("적용하면 지금 장면의 인물이 사진 속 인물로 바뀌어요. 캔버스를 드래그해 각도를 맞춰 보세요.{0}", airborne && t(" 공중 자세는 높이를 추정했을 뿐이니 적용 후 직접 조절해 주세요."))}
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] p-4">
          <Button type="button" variant="secondary" onClick={onClose}>{t("취소")}</Button>
          <Button ref={applyRef} type="button" disabled={included === 0} onClick={() => onApply(choices)}>
            {characters.length === 0 ? t("마네킹에 자세만 적용") : t("이 캐릭터로 3D 모델에 적용")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Frames the preview with the estimated photo camera once the canvas is ready. */
function FrameEstimate({ analysis, figures, aspect }: { analysis: PhotoAnalysis; figures: Figure[]; aspect: number }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (!orbit || !(camera instanceof THREE.PerspectiveCamera)) return;
    // Same camera the workroom gets on apply (lib/pose/photo-camera.ts); the
    // frame is the photo, shown whole in a box of the canvas's shape.
    const state = photoCameraState(analysis.camera, figures.map((figure, index) => ({ figure, screen: analysis.people[index].screen })), {
      fov: PREVIEW_FOV, frameAspect: aspect, viewAspect: camera.aspect, imageAspect: aspect,
    });
    if (!state) return;
    placeCamera(camera, orbit.target, state);
    orbit.update();
  }, [analysis, camera, controls, figures, aspect]);
  return <OrbitControls makeDefault target={[0, 0.9, 0]} />;
}

function placeCamera(camera: THREE.PerspectiveCamera, target: THREE.Vector3, state: PhotoCameraState) {
  camera.fov = state.fov;
  camera.updateProjectionMatrix();
  camera.position.set(...state.position);
  target.set(...state.target);
  camera.lookAt(target);
}
