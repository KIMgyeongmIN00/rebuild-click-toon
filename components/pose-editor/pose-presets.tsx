"use client";
import { useT } from "@/lib/i18n/client";
import { useEffect, useMemo, useState } from "react";
import { Save, Trash2 } from "lucide-react";
import { PRESET_GROUPS, presetsByGroup } from "./presets";
import {
  SavedPose,
  deleteSavedPose,
  listSavedPoses,
  savePoseEntry,
} from "@/lib/pose/saved-poses";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function PosePresets({
  currentBones,
  onApplyPreset,
  onApplyBones,
}: {
  currentBones: Record<string, [number, number, number]>;
  onApplyPreset: (id: string) => void;
  onApplyBones: (bones: Record<string, [number, number, number]>) => void;
}) {
  const t = useT();
  const [saved, setSaved] = useState<SavedPose[]>([]);
  const [name, setName] = useState("");
  const grouped = useMemo(() => presetsByGroup(), []);

  useEffect(() => {
    setSaved(listSavedPoses());
  }, []);

  function handleSave() {
    const entry = savePoseEntry(name, currentBones);
    setSaved((prev) => [entry, ...prev]);
    setName("");
  }

  function handleDelete(id: string) {
    deleteSavedPose(id);
    setSaved((prev) => prev.filter((p) => p.id !== id));
  }

  return (
    <div className="space-y-4">
      {/* Built-in presets — 그룹별로 나눠 스캔 가능하게 */}
      <div className="space-y-3">
        <div className="text-[10px] uppercase text-[var(--muted)]">
          {t("자세 프리셋")}
        </div>
        {PRESET_GROUPS.map((g) => (
          <div key={g}>
            <div className="mb-1 text-[10px] font-medium text-[var(--muted)]">
              {t(g)}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {grouped[g].map((p) => (
                <Button variant="secondary" size="sm"
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p.id)}

                >
                  {t(p.label)}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Save current pose */}
      <div>
        <div className="mb-1 text-[10px] uppercase text-[var(--muted)]">
          {t("현재 자세 저장")}
        </div>
        <div className="flex gap-1">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("자세 이름")}
            className="h-8 text-xs"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSave();
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={handleSave}
            className="shrink-0"
          >
            <Save size={14} /> {t("저장")}
          </Button>
        </div>
      </div>

      {/* Saved poses list */}
      {saved.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] uppercase text-[var(--muted)]">
            {t("저장한 자세")}
          </div>
          <div className="space-y-1">
            {saved.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-1 rounded-md bg-[var(--surface-2)] pl-3"
              >
                <Button variant="plain"
                  type="button"
                  onClick={() => onApplyBones(p.bones)}
                  className="flex-1 truncate py-2 text-left text-xs text-[var(--foreground)] hover:text-[var(--accent)]"
                  title={p.name}
                >
                  {p.name}
                </Button>
                <Button variant="ghost" size="icon"
                  type="button"
                  onClick={() => handleDelete(p.id)}
                  className="shrink-0 text-[var(--muted)] hover:text-[var(--danger)]"
                  title={t("삭제")}
                >
                  <Trash2 size={13} />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
