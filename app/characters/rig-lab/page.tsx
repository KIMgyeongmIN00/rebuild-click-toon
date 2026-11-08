import { notFound } from "next/navigation";
import { UltimateRigLab } from "@/components/pose-editor/ultimate-rig-lab";

export default function RigLabPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <UltimateRigLab />;
}
