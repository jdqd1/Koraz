import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import Image from "@tiptap/extension-image";
import { useEditorState, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps, type Editor } from "@tiptap/react";
import { Mark } from "@tiptap/react";
import { FigureDots, useFigureSwipe } from "./guide-figures";
import { NodeSelection, Plugin, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useState, useEffect, useRef } from "react";
import { CaretLeft, CaretRight, ArrowDown, ArrowUp, Copy, DotsSixVertical, Trash } from "@phosphor-icons/react";

const FigureEditor = dynamic(() => import("./figure-editor"), { ssr: false });

const uploads = new WeakMap<Editor, Set<string>>();

function trackUpload(editor: Editor, src: string) {
  if (!uploads.has(editor)) uploads.set(editor, new Set());
  uploads.get(editor)!.add(src);
}

export function discardUnusedUploads(editor: Editor, discardAll = false) {
  const pending = uploads.get(editor);
  if (!pending) return;
  if (!discardAll) editor.state.doc.descendants(node => {
    if (node.type.name === "image") pending.delete(node.attrs.src);
  });
  uploads.delete(editor);
  for (const src of pending) {
    if (/^\/api\/guide-images\/[a-f0-9-]{36}$/.test(src)) {
      void fetch(src, { method: "DELETE", keepalive: true }).catch(console.error);
    }
  }
}

export const FigureReference = Mark.create({
  name: "figureRef",
  inclusive: false,
  excludes: "link code figureRef",
  addAttributes() { return { figureId: { default: null, rendered: false } }; },
  renderHTML({ mark }) { return ["span", { class: "figure-ref", "data-figure": mark.attrs.figureId }, 0]; },
});

export function normalizeFigures(state: EditorState) {
  const tr = state.tr;
  const ids = new Set<string>();
  let figure = 0;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "image") return;
    const attrs = node.attrs;
    const figureId = attrs.figureId && !ids.has(attrs.figureId) ? attrs.figureId : crypto.randomUUID();
    ids.add(figureId);
    figure++;
    if (attrs.figure !== figure || attrs.figureId !== figureId) {
      tr.setNodeMarkup(pos, undefined, { ...attrs, figure, figureId });
    }
  });
  if (tr.docChanged && state.selection instanceof NodeSelection && state.selection.node.type.name === "image") {
    tr.setSelection(NodeSelection.create(tr.doc, state.selection.from));
  }
  return tr;
}

export function insertFigure(editor: Editor, attrs: Record<string, unknown>) {
  if (typeof attrs.src === "string") trackUpload(editor, attrs.src);
  return editor.chain().focus().insertContent({ type: "image", attrs: { ...attrs, figureId: crypto.randomUUID() } }).run();
}

function move(view: EditorView, from: number, destination: number, group: string | null, target?: number) {
  const { state } = view;
  const node = state.doc.nodeAt(from);
  if (node?.type.name !== "image") return;
  const tr = state.tr;
  if (target !== undefined) {
    const other = state.doc.nodeAt(target);
    if (other?.type.name !== "image" || from === target) return;
    tr.setNodeMarkup(target, undefined, { ...other.attrs, gallery: group });
  }
  tr.delete(from, from + 1);
  const pos = tr.mapping.map(destination);
  tr.insert(pos, node.type.create({ ...node.attrs, gallery: group }));
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(tr.scrollIntoView());
}

function startMove(event: React.PointerEvent<HTMLDivElement>, editor: Editor, from: number) {
  if (event.button !== 0 || !editor.isEditable) return;
  if (event.pointerType === "touch" && !(event.target as Element).closest("svg")) return;
  event.preventDefault();
  event.stopPropagation();
  const handle = event.currentTarget;
  const view = editor.view;
  const doc = view.state.doc;
  const start = { x: event.clientX, y: event.clientY };
  const abort = new AbortController();
  let hint: HTMLElement | null = null;
  let dragged = false;
  function clear() {
    hint?.removeAttribute("data-side");
    hint = null;
  }
  function destination(e: PointerEvent) {
    clear();
    if (editor.isDestroyed || doc !== view.state.doc) return;
    if (!dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
    dragged = true;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    if (!hit || !view.dom.contains(hit)) return;
    const block = hit.closest<HTMLElement>(".figure-drag, p, h1, h2, h3, h4, h5, h6, blockquote, li, table");
    if (!block) return;
    const rect = block.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    let target = -1;
    doc.descendants((node, pos) => {
      if (node.isBlock && view.nodeDOM(pos)?.contains(block)) target = pos;
    });
    if (target < 0 || target === from) return;
    const other = doc.nodeAt(target)!;
    const lateral = other.type.name === "image" && (x < .28 || x > .72);
    const after = lateral ? x >= .5 : y >= .5;
    const pos = target + (after ? other.nodeSize : 0);
    const resolved = doc.resolve(pos);
    if (!resolved.parent.canReplaceWith(resolved.index(), resolved.index(), doc.nodeAt(from)!.type)) return;
    hint = block;
    hint.dataset.side = lateral ? (after ? "right" : "left") : (after ? "bottom" : "top");
    return { pos, group: lateral ? other.attrs.gallery || crypto.randomUUID() : null, target: lateral ? target : undefined };
  }
  function cancel() {
    abort.abort();
    clear();
    handle.removeAttribute("data-moving");
  }
  const options = { signal: abort.signal };
  window.addEventListener("pointermove", e => {
    destination(e);
    if (dragged) handle.dataset.moving = "true";
  }, options);
  window.addEventListener("pointercancel", cancel, options);
  window.addEventListener("blur", cancel, options);
  window.addEventListener("keydown", e => { if (e.key === "Escape") cancel(); }, options);
  window.addEventListener("pointerup", e => {
    const drop = destination(e);
    cancel();
    if (drop) move(view, from, drop.pos, drop.group, drop.target);
    else if (!dragged && !editor.isDestroyed) editor.chain().focus().setNodeSelection(from).run();
  }, options);
}

function FigureNode({ node, editor, getPos, updateAttributes, deleteNode }: NodeViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!active) return;
    const hide = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setActive(false);
    };
    document.addEventListener("pointerdown", hide, true);
    return () => document.removeEventListener("pointerdown", hide, true);
  }, [active]);
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(false);
  const attrs = node.attrs;
  // Keep individual image nodes for references, editing and undo. Only the
  // selected slide (or the first one) occupies space in the document.
  const { first, last, current } = useEditorState({ editor, selector: ({ editor }) => {
    const position = getPos();
    const { doc, selection } = editor.state;
    let first = position ?? 0, last = first;
    if (attrs.gallery && position !== undefined && position < doc.content.size) {
      while (first > 0 && doc.nodeAt(first - 1)?.attrs.gallery === attrs.gallery) first--;
      while (last + 1 < doc.content.size && doc.nodeAt(last + 1)?.attrs.gallery === attrs.gallery) last++;
    }
    const current = selection instanceof NodeSelection && selection.from >= first && selection.from <= last ? selection.from : first;
    return { first, last, current };
  } });
  const swipe = useFigureSwipe(last > first, direction => {
    setActive(false);
    editor.commands.setNodeSelection(first + (current - first + direction + last - first + 1) % (last - first + 1));
  });
  const pos = getPos();
  if (pos === undefined || pos >= editor.state.doc.content.size) return <NodeViewWrapper />;
  const at = editor.state.doc.resolve(pos);
  const before = at.nodeBefore;
  const after = editor.state.doc.resolve(pos + 1).nodeAfter;
  const previous = before?.type.name === "image" ? before : null;
  const next = after?.type.name === "image" ? after : null;
  const grouped = last > first;
  const show = (slide: number) => {
    setActive(false);
    editor.commands.setNodeSelection(slide);
  };
  function shift(direction: -1 | 1) {
    const sibling = direction < 0 ? before : after;
    if (!sibling || pos === undefined) return;
    move(editor.view, pos, direction < 0 ? pos - sibling.nodeSize : pos + 1 + sibling.nodeSize,
      sibling.attrs.gallery === attrs.gallery ? attrs.gallery : null);
  }
  return <NodeViewWrapper ref={container} className="figure-node" hidden={grouped && pos !== current} data-group={attrs.gallery || undefined} contentEditable={false}>
    <div className="figure-drag" {...swipe} tabIndex={0} role="button" aria-label={"Opciones de figura " + attrs.figure}
      onKeyDown={e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setActive(true); }
        if (e.key === "Escape") setActive(false);
      }}
      onPointerDown={e => startMove(e, editor, pos)} onClick={(event) => {
      setActive(true);
      event.stopPropagation();
      editor.chain().focus().setNodeSelection(pos).run();
    }}>
      <DotsSixVertical aria-hidden />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={attrs.src} alt={attrs.alt || ""} draggable={false} />
      <div>Figura {attrs.figure}{attrs.title && ": " + attrs.title}{grouped && <small> · Carrusel {pos - first + 1} de {last - first + 1}</small>}</div>
      <small>{attrs.caption}</small><small className="figure-source">{attrs.source}</small>
    </div>
    {grouped && pos === current && <div className="figure-slides" onMouseDown={e => e.preventDefault()} onClick={e => e.stopPropagation()}>
      <button type="button" aria-label="Imagen anterior" onClick={() => show(pos === first ? last : pos - 1)}><CaretLeft /></button>
      <FigureDots count={last - first + 1} active={pos - first} />
      <button type="button" aria-label="Imagen siguiente" onClick={() => show(pos === last ? first : pos + 1)}><CaretRight /></button>
    </div>}
    {editing && createPortal(<FigureEditor src={attrs.src} close={() => setEditing(false)}
      save={result => { trackUpload(editor, result.src); updateAttributes(result); }} />, document.body)}
    {active && editor.isEditable && <div className="figure-actions" onMouseDown={(e) => {
      if ((e.target as Element).closest("button")) e.preventDefault();
    }}>
      {attrs.src.startsWith("/api/guide-images/") && <button type="button" onClick={() => setEditing(true)}>Editar</button>}
      <button type="button" onClick={() => setDetails(!details)}>Texto</button>
      <button type="button" disabled={!before} aria-label="Mover arriba" onClick={() => shift(-1)}><ArrowUp /></button>
      <button type="button" disabled={!after} aria-label="Mover abajo" onClick={() => shift(1)}><ArrowDown /></button>
      {grouped ? <button type="button" onClick={() => {
        let end = pos + 1;
        while (editor.state.doc.resolve(end).nodeAfter?.attrs.gallery === attrs.gallery) end++;
        move(editor.view, pos, end, null);
      }}>Separar</button> : (previous || next) && <button type="button" onClick={() =>
        move(editor.view, pos, pos, (previous ?? next)?.attrs.gallery || crypto.randomUUID(), previous ? pos - 1 : pos + 1)
      }>Agrupar</button>}
      <button type="button" aria-label="Duplicar imagen" onClick={() => editor.commands.insertContentAt(pos + 1, {
        type: "image", attrs: { ...attrs, figureId: crypto.randomUUID() },
      })}><Copy /></button>
      <button type="button" aria-label="Eliminar imagen" onClick={deleteNode}><Trash /></button>
      {details && <div className="figure-fields">
        {Object.entries({ title: "Título", caption: "Pie de foto", source: "Fuente", alt: "Descripción alternativa" }).map(([field, label]) =>
          <label key={field}>{label}<input value={attrs[field] ?? ""} maxLength={field === "caption" || field === "source" ? 1000 : 500}
            onChange={(e) => updateAttributes({ [field]: e.target.value })} /></label>)}
      </div>}
    </div>}
  </NodeViewWrapper>;
}

export const GuideImage = Image.extend({
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), new Plugin({
      appendTransaction(transactions, _previous, state) {
        if (!transactions.some(t => t.docChanged)) return null;
        const tr = normalizeFigures(state);
        return tr.docChanged ? tr : null;
      },
    })];
  },
  addAttributes() {
    return { ...this.parent?.(), figureId: { default: null, rendered: false },
      source: { default: null, rendered: false }, figure: { default: null, rendered: false },
      gallery: { default: null, rendered: false }, caption: { default: null, rendered: false } };
  },
  addNodeView() { return ReactNodeViewRenderer(FigureNode); },
  draggable: false,
});
