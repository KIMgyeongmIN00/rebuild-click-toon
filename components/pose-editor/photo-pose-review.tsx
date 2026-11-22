"use client";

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
import type { ReferenceCamera } from "@/lib/pose/reference-camera";
import { UltimateRigFigure } from "./ultimate-rig-studio";

/** Person 1 blue, person 2 teal (shared figure colors); a person left out is grey. */
export const PERSON_COLORS = FIGURE_COLORS.map((color) => color.hex);
const EXCLUDED_COLOR = "#b9b4bf";
const noop = () => {};

type Props = {
  analysis: PhotoAnalysis;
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
export function PhotoPoseReview({ analysis, photoUrl, imageAspect, characters, currentCharacterIds, onApply, onClose }: Props) {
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
    return `피규어 ${index + 1} · ${id ? (byId.get(id)?.name ?? "미배정") : "미배정"}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(16,16,20,0.62)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="photo-pose-review-title" className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[var(--background)] shadow-xl">
        <div className="space-y-1 border-b border-[var(--border)] p-4">
          <h2 id="photo-pose-review-title" className="text-base font-semibold">사진 속 인물 확인</h2>
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            사진에서 {analysis.people.length}명을 찾았어요. 장면에 넣을 인물과 연기할 캐릭터를 골라 주세요. 가려진 부위는 AI가 추론해 채운 값이라 실제와 다를 수 있어요.
          </p>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <figure className="flex aspect-[4/5] items-center justify-center overflow-hidden rounded-xl bg-[var(--surface-2)]">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, never uploaded anywhere else */}
              <img src={photoUrl} alt="올린 사진" className="max-h-full max-w-full object-contain" />
            </figure>
            <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-[#eeeaf0]" aria-label="AI가 추정한 자세 미리보기">
              <Canvas camera={{ position: [0, 1.5, 6], fov: 35 }}>
                <color attach="background" args={["#eeeaf0"]} />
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
                        <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium text-white" style={{ background: choices[index]?.include ? PERSON_COLORS[index] : EXCLUDED_COLOR }}>{labelFor(index)}</span>
                      </Html>
                    </group>
                  ))}
                </Suspense>
                <FrameEstimate analysis={analysis} figures={figures} aspect={imageAspect} />
              </Canvas>
              <p className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-white/80 px-2 py-0.5 text-[10px] text-[var(--muted)]">드래그해서 돌려 볼 수 있어요</p>
            </div>
          </div>

          <ul className="space-y-2">
            {analysis.people.map((_, index) => {
              const choice = choices[index];
              return (
                <li key={index} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={choice.include} onChange={(event) => setChoices((current) => current.map((item, i) => i === index ? { ...item, include: event.target.checked } : item))} />
                    <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: PERSON_COLORS[index] }} />
                    피규어 {index + 1}
                    {analysis.people.length > 1 && <span className="text-xs font-normal text-[var(--muted)]">{index === 0 ? "사진 왼쪽" : "사진 오른쪽"}</span>}
                  </label>
                  {characters.length > 0 && (
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`피규어 ${index + 1}의 캐릭터`}>
                      {characters.map((character) => (
                        <button key={character.id} type="button" role="radio" aria-checked={choice.characterId === character.id} disabled={!choice.include}
                          onClick={() => choose(index, character.id)}
                          className={`flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs transition disabled:opacity-40 ${choice.characterId === character.id ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]" : "border-[var(--border)] hover:border-[var(--accent)]/60"}`}>
                          {(character.thumb_url || character.ref_url)
                            // eslint-disable-next-line @next/next/no-img-element -- signed thumbnail URL
                            ? <img src={character.thumb_url ?? character.ref_url} alt="" className="h-7 w-7 rounded-full bg-white object-cover object-[50%_8%]" />
                            : <span aria-hidden="true" className="h-7 w-7 rounded-full bg-[var(--surface-2)]" />}
                          {character.name}
                        </button>
                      ))}
                      <button type="button" role="radio" aria-checked={choice.characterId === null} disabled={!choice.include} onClick={() => choose(index, null)}
                        className={`rounded-full border px-2.5 py-1 text-xs transition disabled:opacity-40 ${choice.characterId === null ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]" : "border-[var(--border)] hover:border-[var(--accent)]/60"}`}>
                        미적용
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {characters.length === 0 && (
            <p className="rounded-xl bg-[var(--surface-2)] p-3 text-xs leading-relaxed text-[var(--muted)]">
              아직 등록한 캐릭터가 없어요. 자세만 마네킹에 적용하고, 캐릭터는 나중에 장면 구성에서 배정할 수 있어요.{" "}
              <Link href="/characters/new" className="font-medium text-[var(--accent)] underline">캐릭터 등록하러 가기</Link>
            </p>
          )}
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            적용하면 지금 장면의 인물이 사진 속 인물로 바뀌어요. 캔버스를 드래그해 각도를 맞춰 보세요.
            {airborne && " 공중 자세는 높이를 추정했을 뿐이니 적용 후 직접 조절해 주세요."}
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] p-4">
          <Button type="button" variant="secondary" onClick={onClose}>취소</Button>
          <Button ref={applyRef} type="button" disabled={included === 0} onClick={() => onApply(choices)}>
            {characters.length === 0 ? "마네킹에 자세만 적용" : "이 캐릭터로 3D 모델에 적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Places the preview camera as estimated from the photo, fitting every figure.
 * The frame is centered on the poses' real height, so a crouched figure sits
 * in the middle instead of below it. Azimuth is in scene yaw.
 */
function framePhotoCamera(camera: THREE.PerspectiveCamera, target: THREE.Vector3, estimate: ReferenceCamera, figures: Figure[], outputAspect: number) {
  if (!figures.length) return;
  const azimuth = THREE.MathUtils.degToRad(estimate.azimuthDegrees);
  const elevation = THREE.MathUtils.degToRad(estimate.elevationDegrees);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
  const along = figures.map((figure) => right.dot(new THREE.Vector3(figure.position[0], 0, figure.position[2])));
  const spread = Math.max(...along) - Math.min(...along);
  const tops = figures.map((figure) => figure.position[1] + poseTopHeight(figure.ultimateRigPose!) * figure.scale);
  const bottom = Math.min(...figures.map((figure) => figure.position[1]));
  const height = Math.max(0.3, Math.max(...tops) - bottom);
  const standing = 1.7 * Math.max(...figures.map((figure) => figure.scale));
  // Cropped framings look at the upper body of a standing height.
  const center = estimate.framing === "portrait" ? bottom + standing * 0.86 : estimate.framing === "upper_body" ? bottom + standing * 0.7 : bottom + height / 2;
  const frameHeight = estimate.framing === "portrait" ? standing * 0.32 : estimate.framing === "upper_body" ? standing * 0.65 : height * 1.2;
  const width = (estimate.framing === "full_body" ? Math.max(height, standing * 0.6) : standing * 0.8) + spread;
  const aspect = Math.min(camera.aspect, outputAspect);
  const distance = Math.max(frameHeight, width / aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.15;
  const sum = figures.reduce((acc, figure) => acc.add(new THREE.Vector3(figure.position[0], 0, figure.position[2])), new THREE.Vector3());
  target.copy(sum.divideScalar(figures.length)).setY(center);
  camera.position.copy(target).add(new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(distance));
  camera.lookAt(target);
}

/** Frames the preview with the estimated photo camera once the canvas is ready. */
function FrameEstimate({ analysis, figures, aspect }: { analysis: PhotoAnalysis; figures: Figure[]; aspect: number }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (!orbit || !(camera instanceof THREE.PerspectiveCamera)) return;
    // The figures already carry the photo's angle in their yaw (see
    // buildPhotoFigures); the preview camera keeps the front and the height.
    framePhotoCamera(camera, orbit.target, { ...analysis.camera, azimuthDegrees: 0 }, figures, aspect);
    orbit.update();
  }, [analysis, camera, controls, figures, aspect]);
  return <OrbitControls makeDefault target={[0, 0.9, 0]} />;
}
