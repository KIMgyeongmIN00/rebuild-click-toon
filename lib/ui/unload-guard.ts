// 브라우저 이탈 확인(beforeunload). React와 무관한 부분만 둔다 — 훅은 use-unload-guard.ts.
//
// 브라우저가 자체 문구로 "사이트를 나가시겠습니까?"를 띄운다. 문구는 바꿀 수 없고,
// 사용자가 페이지와 상호작용한 적이 없거나 모바일(특히 iOS Safari, 탭 전환 후
// 종료)에서는 뜨지 않을 수 있다. 그래서 이것만으로 데이터를 지키지 않는다.

type UnloadTarget = Pick<Window, "addEventListener" | "removeEventListener">;

/** 이탈 확인을 요청한다. preventDefault가 표준이고, returnValue는 옛 Chrome·Safari용. */
export function preventUnload(event: Pick<BeforeUnloadEvent, "preventDefault" | "returnValue">): void {
  event.preventDefault();
  event.returnValue = "";
}

/** 이탈 확인을 켜고, 끄는 함수를 돌려준다. */
export function attachUnloadGuard(target: UnloadTarget): () => void {
  target.addEventListener("beforeunload", preventUnload);
  return () => target.removeEventListener("beforeunload", preventUnload);
}
