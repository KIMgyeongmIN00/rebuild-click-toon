import { Fragment, type ReactNode } from "react";

/** A translated sentence with links in it: `rich(t("{0}에 동의해요"), <Link …/>)`. Each language puts {0}, {1}… where it needs them. */
export function rich(text: string, ...nodes: ReactNode[]): ReactNode {
  return text.split(/\{(\d+)\}/).map((part, index) => <Fragment key={index}>{index % 2 ? nodes[Number(part)] : part}</Fragment>);
}
