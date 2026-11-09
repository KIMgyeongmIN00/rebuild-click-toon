"use client";
import { Provider } from "@/lib/providers/types";

const OPTIONS: { id: Provider; label: string; hint: string }[] = [
  { id: "google", label: "Google Gemini", hint: "gemini-3.1-flash-image-preview" },
  { id: "openai", label: "OpenAI", hint: "gpt-image-2" },
];

export function ProviderPicker({
  value,
  onChange,
}: {
  value: Provider;
  onChange: (next: Provider) => void;
}) {
  return (
    <div className="grid gap-2">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={[
            "rounded-md px-3 py-2 text-left text-sm transition",
            value === o.id
              ? "bg-[var(--accent)]/15 text-[var(--accent)]"
              : "bg-[var(--surface-2)] hover:bg-[var(--accent)]/10",
          ].join(" ")}
        >
          <div className="font-medium">{o.label}</div>
          <div className="text-[10px] text-[var(--muted)]">{o.hint}</div>
        </button>
      ))}
    </div>
  );
}
