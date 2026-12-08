import type { SVGProps } from "react";

/**
 * lucide's `Bone` snapped in the middle: the same outline, split along a jagged
 * break with the two halves pulled apart. Same 24 viewBox and stroke as lucide,
 * so it swaps in for `Bone` at any size ("관절 회전 제한" off).
 */
export function BoneBroken({ size = 24, strokeWidth = 2, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
      {/* Upper knob half, nudged toward its knob. */}
      <path transform="translate(1 -1)" d="M17 10c.7-.7 1.69 0 2.5 0a2.5 2.5 0 1 0 0-5 .5.5 0 0 1-.5-.5 2.5 2.5 0 1 0-5 0c0 .81.7 1.8 0 2.5L10.5 10.5l1.9.5-.8 2 1.9.5Z" />
      {/* Lower knob half, nudged the other way. */}
      <path transform="translate(-1 1)" d="M7 14c-.7.7-1.69 0-2.5 0a2.5 2.5 0 0 0 0 5c.28 0 .5.22.5.5a2.5 2.5 0 1 0 5 0c0-.81-.7-1.8 0-2.5l3.5-3.5-1.9-.5.8-2-1.9-.5Z" />
    </svg>
  );
}
