"use client";

import { useT } from "@/lib/i18n/client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, ImagePlus, Trash2 } from "lucide-react";
import { toast } from "@/lib/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkNickname, creatorPath, defaultCreatorName, NICKNAME_MAX, NICKNAME_MESSAGES, NICKNAME_MIN, type MyProfile } from "@/lib/feed/creator";
import { creatorKeys, myProfileQuery } from "@/lib/feed/creator-queries";
import { CreatorAvatar } from "./creator-avatar";
import { FRIENDLY, serverMessage } from "@/lib/ui/friendly-error";

const AVATAR_SIDE = 256;
const AVATAR_MAX_BYTES = 100 * 1024;
const SOURCE_MAX_BYTES = 15 * 1024 * 1024;

/**
 * 마이페이지 > 프로필 (QA-10): the nickname and picture other people see on my public
 * works and on /creators/{id}. The server checks everything again; this only saves a trip.
 */
export function ProfileSettings() {
  const t = useT();
  const client = useQueryClient();
  const profile = useQuery(myProfileQuery);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  if (profile.isPending) return <div className="h-48 animate-pulse rounded-lg bg-[var(--surface-2)]" aria-label={t("불러오는 중")} />;
  if (profile.isError || !profile.data) {
    return (
      <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-sm text-[var(--muted)]">{t("프로필을 불러오지 못했어요.")}</p>
        <Button variant="outline" size="sm" onClick={() => void profile.refetch()}>{t("다시 불러오기")}</Button>
      </div>
    );
  }
  const { author, nickname } = profile.data;
  const value = draft ?? nickname ?? "";
  const changed = value.trim() !== (nickname ?? "");

  const apply = (next: MyProfile) => {
    client.setQueryData(creatorKeys.me, next);
    // Feed cards and the profile page show the new name on their next read.
    void client.invalidateQueries({ queryKey: ["feed"] });
    void client.invalidateQueries({ queryKey: ["creators"] });
  };

  async function send(url: string, method: string, body?: unknown): Promise<MyProfile | null> {
    const response = await fetch(url, {
      method, headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    const json = await response?.json().catch(() => ({}));
    if (!response?.ok) { setError(serverMessage(response?.status ?? 0, json, FRIENDLY.profileSave, Object.values(NICKNAME_MESSAGES))); return null; }
    setError(null);
    return json as MyProfile;
  }

  async function saveNickname(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (trimmed) {
      const checked = checkNickname(trimmed);
      if (!checked.ok) { setError(NICKNAME_MESSAGES[checked.code]); return; }
    }
    setSaving(true);
    const next = await send("/api/profile", "PATCH", { nickname: trimmed || null });
    setSaving(false);
    if (next) { apply(next); setDraft(null); toast.success(trimmed ? t("닉네임을 저장했어요.") : t("닉네임을 지웠어요.")); }
  }

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    if (!chosen.type.startsWith("image/") || chosen.size > SOURCE_MAX_BYTES) { setError(FRIENDLY.avatarSource); return; }
    setUploading(true);
    const image = await squareAvatar(chosen).catch(() => null);
    if (!image) { setUploading(false); setError(FRIENDLY.avatarUnusable); return; }
    const next = await send("/api/profile/avatar", "PUT", { image });
    setUploading(false);
    if (next) { apply(next); toast.success(t("프로필 사진을 바꿨어요.")); }
  }

  async function removeAvatar() {
    setUploading(true);
    const next = await send("/api/profile/avatar", "DELETE");
    setUploading(false);
    if (next) { apply(next); toast.success(t("프로필 사진을 지웠어요.")); }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="profile-avatar" className="space-y-3">
        <h3 id="profile-avatar" className="text-sm font-semibold">{t("01. 프로필 사진")}</h3>
        <div className="flex items-center gap-4">
          <CreatorAvatar author={author} className="h-20 w-20" />
          <div className="flex flex-wrap gap-2">
            <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={pick} />
            <Button variant="outline" className="ps-3 pe-4" disabled={uploading} onClick={() => file.current?.click()}>
              <ImagePlus aria-hidden="true" /> {uploading ? t("저장하는 중…") : author.avatar ? t("사진 바꾸기") : t("사진 올리기")}
            </Button>
            {author.avatar && (
              <Button variant="ghost" className="ps-3 pe-4" disabled={uploading} onClick={removeAvatar}>
                <Trash2 aria-hidden="true" /> {t("지우기")}
              </Button>
            )}
          </div>
        </div>
        <p className="text-xs leading-relaxed text-[var(--muted)]">{t("가운데를 정사각형으로 잘라 작게 저장해요. 사진 속 위치 정보 같은 기록은 지우고 저장해요. 누구나 볼 수 있으니 얼굴이나 개인 정보가 드러나는 사진은 피해 주세요.")}</p>
      </section>

      <form onSubmit={saveNickname} aria-labelledby="profile-nickname" className="space-y-3 border-t border-[var(--foreground)]/15 pt-4">
        <h3 id="profile-nickname" className="text-sm font-semibold">{t("02. 닉네임")}</h3>
        <div className="space-y-2">
          <Label htmlFor="nickname-input" className="sr-only">{t("닉네임")}</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input id="nickname-input" value={value} maxLength={NICKNAME_MAX} placeholder={defaultCreatorName(author.id)} autoComplete="nickname"
              aria-invalid={!!error} aria-describedby="nickname-help" className="rounded-md sm:max-w-xs"
              onChange={(event) => { setDraft(event.target.value); setError(null); }} />
            <Button type="submit" disabled={saving || !changed}>{saving ? t("저장하는 중…") : t("저장하기")}</Button>
          </div>
          <p id="nickname-help" className="text-xs leading-relaxed text-[var(--muted)]">
            {t("한글·영문·숫자·_ {0}~{1}자. 비워 두면 ‘{2}’로 보여요. 이메일은 다른 사람에게 보이지 않아요.", NICKNAME_MIN, NICKNAME_MAX, defaultCreatorName(author.id))}
          </p>
          {error && <p role="alert" className="text-xs text-[var(--danger)]">{t(error)}</p>}
        </div>
      </form>

      <div className="border-t border-[var(--foreground)]/15 pt-4">
        <Link href={creatorPath(author.id)} className="inline-flex items-center gap-1 text-sm font-medium text-[var(--accent)] hover:underline">
          {t("내 공개 프로필 보기")} <ExternalLink size={14} aria-hidden="true" />
        </Link>
        <p className="mt-1 text-xs text-[var(--muted)]">{t("공개로 올린 그림과 자세만 보여요. 내 작품에서 공개 범위를 바꿀 수 있어요.")}</p>
      </div>
    </div>
  );
}

/**
 * Center-cropped 256px square, re-encoded on a canvas (which drops EXIF/GPS).
 * WebP where the browser can encode it, JPEG otherwise (older Safari).
 */
async function squareAvatar(source: File): Promise<string | null> {
  const bitmap = await createImageBitmap(source);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    if (side < 32) return null;
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIDE;
    canvas.height = AVATAR_SIDE;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, AVATAR_SIDE, AVATAR_SIDE);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
    for (const [type, quality] of [["image/webp", 0.86], ["image/webp", 0.7], ["image/jpeg", 0.86], ["image/jpeg", 0.7]] as const) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
      if (blob && blob.type === type && blob.size <= AVATAR_MAX_BYTES) return dataUrl(blob);
    }
    return null;
  } finally {
    bitmap.close();
  }
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
