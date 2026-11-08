import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

// Local rig experiment only. The production asset location and integration are
// not yet configured; never expose a developer's Downloads directory in production.
export async function GET() {
  if (process.env.NODE_ENV !== "development") {
    return new Response(null, { status: 404 });
  }

  const asset = path.join(
    homedir(),
    "Downloads/Ultimate_Bony_rig/Ultimate_Bony_rig/Ultimate_Bony_rig.glb",
  );
  try {
    const bytes = await readFile(asset);
    return new Response(bytes, {
      headers: { "Content-Type": "model/gltf-binary", "Cache-Control": "no-store" },
    });
  } catch {
    return new Response("Local rig asset not found", { status: 404 });
  }
}
