"use client";

import { useEffect } from "react";
import { attachUnloadGuard } from "./unload-guard";

/**
 * `active`인 동안만 탭 닫기·새로고침·주소 이동 때 브라우저 이탈 확인을 띄운다.
 * false가 되거나 컴포넌트가 사라지면 바로 끈다. 앱 안 이동(Next 라우팅)은 막지 않는다.
 */
export function useUnloadGuard(active: boolean): void {
  useEffect(() => (active ? attachUnloadGuard(window) : undefined), [active]);
}
