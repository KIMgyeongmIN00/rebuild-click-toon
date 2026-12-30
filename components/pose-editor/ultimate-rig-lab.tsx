"use client";

import { useT } from "@/lib/i18n/client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { createUltimateRigPose, ULTIMATE_JOINTS, type UltimateJointId, type UltimateRigPose } from "@/lib/pose/ultimate-rig";
import { ULTIMATE_JOINT_LIMITS, clampUltimateRotation } from "@/lib/pose/ultimate-rig-limits";
import { CANVAS_SURROUND } from "@/lib/pose/canvas-colors";
import { Button } from "@/components/ui/button";

type Rotation = [number, number, number];
const jointIds = Object.keys(ULTIMATE_JOINTS) as UltimateJointId[];

function Rig({ pose, x }: { pose: UltimateRigPose; x: number }) {
  const gltf = useGLTF("/api/dev/ultimate-rig");
  const { scene, scale, offset } = useMemo(() => {
    const scene = cloneSkinned(gltf.scene);
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = 1.7 / (size.y || 1);
    const offset: [number, number, number] = [-center.x * scale, -box.min.y * scale, -center.z * scale];
    scene.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) object.castShadow = true;
    });
    return { scene, scale, offset };
  }, [gltf.scene]);

  useEffect(() => {
    for (const id of jointIds) {
      const bone = scene.getObjectByName(ULTIMATE_JOINTS[id].node);
      if (!bone) continue;
      const rotation = pose.joints[id] ?? [0, 0, 0];
      bone.rotation.set(...rotation, "XYZ");
    }
  }, [pose, scene]);

  return <group position={[x, 0, 0]}><group position={offset} scale={scale}><primitive object={scene} /></group></group>;
}

export function UltimateRigLab() {
  const t = useT();
  const [poses, setPoses] = useState<UltimateRigPose[]>(() => [createUltimateRigPose(), createUltimateRigPose()]);
  const [selected, setSelected] = useState(0);
  const [joint, setJoint] = useState<UltimateJointId>("elbow_l");
  const [count, setCount] = useState(2);
  const rotation = poses[selected].joints[joint] ?? [0, 0, 0];

  function setAxis(axis: number, value: number) {
    setPoses((current) => current.map((pose, index) => {
      if (index !== selected) return pose;
      const next: Rotation = [...(pose.joints[joint] ?? [0, 0, 0])];
      next[axis] = value * Math.PI / 180;
      return { ...pose, joints: { ...pose.joints, [joint]: clampUltimateRotation(joint, next) } };
    }));
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl bg-[var(--background)] p-6 text-[var(--foreground)]">
      <h1 className="text-2xl font-semibold">{t("신규 리그 실험실")}</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">{t("개발 전용 미리보기입니다. 기존 포즈와 저장 데이터는 변경되지 않습니다. 각 인물의 관절을 독립적으로 시험할 수 있습니다.")}</p>
      <div className="mt-5 grid gap-4 md:grid-cols-[1fr_270px]">
        <div className="h-[65vh] min-h-[400px] overflow-hidden rounded-lg bg-[var(--canvas-surround)]">
          <Canvas shadows camera={{ position: [0, 1.5, 7], fov: 42 }}>
            <color attach="background" args={[CANVAS_SURROUND]} />
            <ambientLight intensity={1.2} />
            <directionalLight position={[3, 5, 4]} intensity={2} castShadow />
            <Grid args={[12, 12]} cellSize={0.25} sectionSize={1} fadeDistance={20} />
            <Suspense fallback={null}>
              {poses.slice(0, count).map((pose, index) => <Rig key={index} pose={pose} x={count === 1 ? 0 : (index - 0.5) * 1.6} />)}
            </Suspense>
            <OrbitControls makeDefault target={[0, 0.9, 0]} />
          </Canvas>
        </div>
        <section className="space-y-5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--foreground)]">
          <label className="block">{t("인물 수")}
            <select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={count} onChange={(event) => { const n = Number(event.target.value); setCount(n); if (selected >= n) setSelected(0); }}><option value={1}>{t("1명")}</option><option value={2}>{t("2명")}</option></select>
          </label>
          <label className="block">{t("선택 인물")}
            <select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>{poses.slice(0, count).map((_, index) => <option key={index} value={index}>{t("{0}번 인물", index + 1)}</option>)}</select>
          </label>
          <label className="block">{t("관절")}
            <select className="mt-1 w-full rounded-lg border border-[var(--border)] p-2" value={joint} onChange={(event) => setJoint(event.target.value as UltimateJointId)}>{jointIds.map((id) => <option key={id} value={id}>{t(ULTIMATE_JOINTS[id].label)}</option>)}</select>
          </label>
          {(["X", "Y", "Z"] as const).map((axis, index) => <label key={axis} className="block">{axis}: {Math.round(rotation[index] * 180 / Math.PI)}°<input className="mt-2 block w-full" type="range" min={ULTIMATE_JOINT_LIMITS[joint][index][0]} max={ULTIMATE_JOINT_LIMITS[joint][index][1]} disabled={ULTIMATE_JOINT_LIMITS[joint][index][0] === ULTIMATE_JOINT_LIMITS[joint][index][1]} value={Math.round(rotation[index] * 180 / Math.PI)} onChange={(event) => setAxis(index, Number(event.target.value))} /></label>)}
          <Button  onClick={() => setPoses((current) => current.map((pose, index) => index === selected ? createUltimateRigPose() : pose))}>{t("선택 인물 초기화")}</Button>
          <p className="text-xs text-[var(--muted)]">{t("제한값은 검증 중인 실험용 초안이며 실제 관절의 해부학적 한계나 충돌 방지를 보장하지 않습니다.")}</p>
        </section>
      </div>
    </main>
  );
}
