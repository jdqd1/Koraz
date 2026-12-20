import { TableView } from "@tiptap/extension-table";
import type { Node } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

export class GuideTableView extends TableView {
  private cancelDrag?: () => void;
  private readonly handle = document.createElement("button");

  constructor(node: Node, minWidth: number, view: EditorView, attrs?: Record<string, string>) {
    super(node, minWidth, view, attrs);
    const handle = this.handle;
    handle.type = "button";
    handle.contentEditable = "false";
    handle.className = "guide-table-grip";
    handle.title = "Mover tabla · Arrastra o usa las flechas arriba y abajo";
    handle.setAttribute("aria-label", "Mover tabla");
    this.dom.prepend(handle);

    // Move between sibling blocks so a drop never embeds the table inside a cell.
    const source = () => view.state.doc.resolve(view.posAtDOM(this.contentDOM, 0) - 1);
    const move = (target: number) => {
      const { pos, nodeAfter } = source();
      if (!view.editable || nodeAfter !== this.node || target === pos || target === pos + this.node.nodeSize) return;
      const tr = view.state.tr.delete(pos, pos + this.node.nodeSize);
      const start = tr.mapping.map(target);
      tr.insert(start, this.node);
      tr.setSelection(Selection.near(tr.doc.resolve(start + 1)));
      view.dispatch(tr.scrollIntoView());
      view.focus();
    };

    handle.onkeydown = (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const at = source();
      const up = event.key === "ArrowUp";
      const sibling = at.parent.maybeChild(at.index() + (up ? -1 : 1));
      if (sibling) move(up ? at.pos - sibling.nodeSize : at.pos + this.node.nodeSize + sibling.nodeSize);
    };

    handle.onpointerdown = (event) => {
      if (!view.editable || !event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const marker = document.createElement("div");
      marker.className = "guide-table-drop-line";
      let target: number | undefined;
      let frame = 0;
      const cancel = () => {
        this.cancelDrag = undefined;
        cancelAnimationFrame(frame);
        marker.remove();
        handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
        document.removeEventListener("keydown", escape);
      };
      const escape = (key: KeyboardEvent) => {
        if (key.key === "Escape") cancel();
      };
      document.addEventListener("keydown", escape);
      this.cancelDrag = cancel;
      handle.onlostpointercapture = cancel;
      const indicate = (clientX: number, clientY: number) => {
        cancelAnimationFrame(frame);
        const at = source();
        const bounds = view.dom.getBoundingClientRect();
        target = undefined;
        marker.remove();
        if (clientX < bounds.left || clientX > bounds.right) return;
        let distance = Infinity;
        at.parent.forEach((block, offset) => {
          const pos = at.start() + offset;
          const element = view.nodeDOM(pos);
          if (!(element instanceof HTMLElement)) return;
          const rect = element.getBoundingClientRect();
          const after = clientY > (rect.top + rect.bottom) / 2;
          const y = after ? rect.bottom : rect.top;
          if (Math.abs(y - clientY) >= distance) return;
          distance = Math.abs(y - clientY);
          target = after ? pos + block.nodeSize : pos;
          Object.assign(marker.style, { top: y + "px", left: rect.left + "px", width: rect.width + "px" });
        });
        document.body.append(marker);
        const delta = clientY < 128 ? -12 : clientY > window.innerHeight - 64 ? 12 : 0;
        if (delta) {
          frame = requestAnimationFrame(() => {
            const previous = window.scrollY;
            window.scrollBy({ top: delta, behavior: "instant" });
            if (window.scrollY !== previous) indicate(clientX, clientY);
          });
        }
      };
      handle.onpointermove = (pointer) => indicate(pointer.clientX, pointer.clientY);
      handle.onpointerup = () => {
        cancel();
        if (target !== undefined) move(target);
      };
    };
  }

  destroy() {
    this.cancelDrag?.();
  }

  stopEvent(event: Event) {
    return event.target === this.handle;
  }
}
