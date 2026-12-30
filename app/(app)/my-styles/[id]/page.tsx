"use client";

import { useT } from "@/lib/i18n/client";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { StyleForm, StyleFormShell } from "@/components/my-styles/style-form";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { drawingStylesQuery, sessionQuery } from "@/lib/data/queries";

export default function ManageStylePage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const session = useQuery(sessionQuery);
  const styles = useQuery({ ...drawingStylesQuery, enabled: !!session.data });
  const style = styles.data?.items.find((item) => item.id === id);
  return (
    <StyleFormShell session={session} styles={styles}>
      {style ? <StyleForm key={style.id} style={style} />
        : <EmptyState title={t("그림체를 찾지 못했어요")} action={<ButtonLink variant="outline" href="/my-styles">{t("내 그림체로 가기")}</ButtonLink>}>{t("이미 지운 그림체일 수 있어요.")}</EmptyState>}
    </StyleFormShell>
  );
}
