import { notFound } from "next/navigation";
import { PoseInspector } from "@/components/pose-editor/pose-inspector";

// Development-only: inspect presets and reference-pose AI answers on the rig.
export default function PoseInspectorPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <PoseInspector />;
}
