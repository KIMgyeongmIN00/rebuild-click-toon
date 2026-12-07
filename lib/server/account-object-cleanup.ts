import { mappedFolderPaths, removeImages } from "@/lib/storage/images";
import { serverSupabase } from "@/lib/supabase/server";

// Bound cleanup subrequests so the same QStash tick can also recover stuck generations.
const FOLDERS_PER_RUN = 8;
const OBJECTS_PER_RUN = 100;
const FOLDER_BATCH = 100;
const RETRY_MS = 10 * 60 * 1000;

type CleanupJob = { id: number; bucket: string; object_path: string };

async function removeFolder(job: CleanupJob): Promise<boolean> {
  // R2 keys are opaque, so an account folder is found through image_object_map's
  // logical paths. removeImages tombstones each row ('deleted'), deletes the R2
  // object, then clears r2_key, so the next page starts again from the top.
  const paths = await mappedFolderPaths(job.bucket, job.object_path, FOLDER_BATCH);
  const removed = await removeImages(job.bucket, paths);
  if (removed.error) throw removed.error;
  return paths.length < FOLDER_BATCH;
}

export async function reapAccountObjects(): Promise<void> {
  const sb = serverSupabase();
  const queue = () => sb.from("account_object_cleanup");
  const ready = () => queue().select("id,bucket,object_path")
    .lte("run_after", new Date().toISOString()).order("run_after").order("id");
  const [objects, folders] = await Promise.all([
    ready().eq("is_folder", false).limit(OBJECTS_PER_RUN),
    ready().eq("is_folder", true).limit(FOLDERS_PER_RUN),
  ]);

  async function process(jobs: CleanupJob[], remove: () => Promise<boolean>) {
    let finished = false;
    const ids = jobs.map((row) => row.id);
    try {
      finished = await remove();
    } catch {
      console.error("[account cleanup] object removal failed", ids[0], jobs.length);
    }
    const saved = finished
      ? await queue().delete().in("id", ids)
      : await queue().update({ run_after: new Date(Date.now() + RETRY_MS).toISOString() }).in("id", ids);
    if (saved.error) console.error("[account cleanup] queue update failed", ids[0], saved.error.code);
  }

  if (objects.error || folders.error) console.error("[account cleanup] queue read failed", objects.error?.code ?? folders.error?.code);
  const byBucket = new Map<string, CleanupJob[]>();
  for (const object of (objects.data ?? []) as CleanupJob[]) {
    const batch = byBucket.get(object.bucket) ?? [];
    batch.push(object);
    byBucket.set(object.bucket, batch);
  }
  for (const [bucket, jobs] of byBucket) {
    await process(jobs, async () => {
      const removed = await removeImages(bucket, jobs.map((row) => row.object_path));
      if (removed.error) throw removed.error;
      return true;
    });
  }
  for (const folder of (folders.data ?? []) as CleanupJob[]) {
    await process([folder], () => removeFolder(folder));
  }
}
