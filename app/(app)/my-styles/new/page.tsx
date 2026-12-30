"use client";

import { useQuery } from "@tanstack/react-query";
import { StyleForm, StyleFormShell } from "@/components/my-styles/style-form";
import { drawingStylesQuery, sessionQuery } from "@/lib/data/queries";

export default function NewStylePage() {
  const session = useQuery(sessionQuery);
  const styles = useQuery({ ...drawingStylesQuery, enabled: !!session.data });
  return <StyleFormShell session={session} styles={styles}><StyleForm /></StyleFormShell>;
}
