import * as React from "react";
import { chip, choice, choiceCard, row, tab } from "@/lib/ui/selected";
import { cn } from "@/lib/utils";

const LOOKS = {
  /** Picture or several lines. Lay the inside out with `className`. */
  card: ["rounded-lg border", choiceCard],
  /** Short text option. */
  cell: ["inline-flex items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs", choice],
  chip: ["inline-flex min-h-7 items-center gap-1 rounded-full px-3 text-xs pointer-coarse:min-h-9", chip],
  tab: ["h-9 rounded px-2 text-sm font-semibold", tab],
  row: ["flex w-full items-center gap-2 rounded-md px-3 py-3 text-left text-sm", row],
} as const;

export interface ChoiceButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  look: keyof typeof LOOKS;
  selected: boolean;
}

/**
 * A button that picks one of several options; every look comes from lib/ui/selected.ts.
 * The caller names the state for assistive tech: `aria-pressed`, or `role` with `aria-checked`
 * or `aria-selected`.
 */
export const ChoiceButton = React.forwardRef<HTMLButtonElement, ChoiceButtonProps>(
  ({ look, selected, className, type = "button", ...props }, ref) => {
    const [base, state] = LOOKS[look];
    return <button ref={ref} type={type} className={cn(base, "transition disabled:cursor-not-allowed disabled:opacity-50", state(selected), className)} {...props} />;
  },
);
ChoiceButton.displayName = "ChoiceButton";
