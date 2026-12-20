import type { KeyboardEvent, PointerEvent } from "react";

// Mouse dragging uses native HTML drag-and-drop. Keep touch gestures on the handle
// so the rest of the list can still scroll normally.
export function reorderHandle(
  keys: string[],
  source: string,
  move: (source: string, target: string) => void,
  highlight: (target: string | null) => void,
) {
  function targetAt(event: PointerEvent<HTMLButtonElement>) {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-order-key]");
    const target = row?.dataset.orderKey;
    return target && keys.includes(target) && target !== source ? target : null;
  }
  return {
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const target = keys[keys.indexOf(source) + (event.key === "ArrowUp" ? -1 : 1)];
      if (target) move(source, target);
    },
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.pointerType === "touch") event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      if (event.pointerType === "touch" && event.currentTarget.hasPointerCapture(event.pointerId)) {
        highlight(targetAt(event));
      }
    },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      if (event.pointerType !== "touch" || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      highlight(null);
      const target = targetAt(event);
      if (target) move(source, target);
    },
    onPointerCancel() { highlight(null); },
  };
}
