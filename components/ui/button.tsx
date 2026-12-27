import * as React from "react";
import Link from "next/link";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const CONTROL = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";
/** Buttons floating on the canvas or a picture. A solid ring, because the ground behind them
 *  varies. Disabled ones still take the touch, or it would land on the canvas underneath. */
const FLOATING = `${CONTROL} rounded-full focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:pointer-events-auto disabled:cursor-not-allowed`;

/**
 * Every command button in the app. For picking one of several options use ChoiceButton.
 * `plain` has no look of its own: whole cards, picture covers and list rows that act as a button.
 */
const buttonVariants = cva("", {
  variants: {
    variant: {
      default:
        `${CONTROL} bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent)]/90`,
      secondary:
        `${CONTROL} bg-[var(--surface-2)] text-[var(--foreground)] hover:bg-[var(--border)]`,
      ghost:
        `${CONTROL} text-[var(--foreground)] hover:bg-[var(--surface-2)]`,
      outline:
        `${CONTROL} border border-[var(--border)] bg-transparent hover:bg-[var(--surface-2)]`,
      danger:
        `${CONTROL} bg-[var(--danger)] text-[var(--on-dark)] hover:bg-[var(--danger)]/90`,
      link:
        `${CONTROL} text-[var(--muted)] underline-offset-2 hover:text-[var(--foreground)] hover:underline`,
      // On touch screens an invisible edge widens the 36px button to a 44px target.
      float:
        `${FLOATING} relative border border-[var(--surface)]/80 bg-[var(--surface)]/90 text-[var(--foreground)] shadow-sm backdrop-blur-sm after:absolute after:-inset-1 after:rounded-full after:content-[''] hover:bg-[var(--surface)] pointer-fine:after:hidden`,
      glass:
        `${FLOATING} bg-[var(--stage)]/50 text-[var(--on-dark)] hover:bg-[var(--stage)]/70`,
      plain: "transition disabled:cursor-not-allowed disabled:opacity-50",
    },
    size: {
      default: "h-9 px-4 py-2",
      sm: "h-8 rounded px-3 text-xs",
      lg: "h-10 px-6",
      icon: "h-9 w-9",
      iconSm: "h-6 w-6 [&_svg]:size-3",
      iconLg: "h-10 w-10",
      text: "h-auto rounded p-0 text-xs",
      none: "",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

type Look = VariantProps<typeof buttonVariants>;

/** `plain` brings no size either, and floating buttons stay round at every size. */
function look({ variant, size }: Look, className?: string) {
  const round = variant === "float" || variant === "glass";
  return cn(buttonVariants({ variant, size: variant === "plain" ? "none" : size }), round && "rounded-full", className);
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, Look {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={look({ variant, size }, className)} {...props} />
  ),
);
Button.displayName = "Button";

/** A link that looks like a button. */
export function ButtonLink({ className, variant, size, ...props }: React.ComponentProps<typeof Link> & Look) {
  return <Link className={look({ variant, size }, className)} {...props} />;
}

export { buttonVariants };
