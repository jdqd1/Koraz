import { useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { ImageSquare, LinkBreak } from "@phosphor-icons/react";
import { createPortal } from "react-dom";

type Option = { figureId: string; figure: number; title?: string; src: string };

export function FigurePicker({ editor }: { editor: Editor }) {
  const panel = useRef<HTMLDivElement>(null);
  const [images, setImages] = useState<Option[]>([]);
  const linked = editor.getAttributes("figureRef").figureId;
  function choose(figureId?: string) {
    panel.current?.hidePopover();
    const chain = editor.chain().focus().unsetMark("figureRef");
    if (figureId) chain.unsetLink().unsetCode().setMark("figureRef", { figureId });
    chain.run();
  }
  return <>
    <button type="button" title="Enlazar con figura" aria-label="Enlazar con figura" aria-pressed={!!linked}
      onMouseDown={e => e.preventDefault()} onClick={e => {
        const el = panel.current!;
        const options: Option[] = [];
        editor.state.doc.descendants(node => {
          if (node.type.name === "image") options.push(node.attrs as Option);
        });
        setImages(options);
        const rect = e.currentTarget.getBoundingClientRect();
        const above = rect.bottom + 270 > window.innerHeight && rect.top > window.innerHeight - rect.bottom;
        el.style.left = Math.max(8, Math.min(rect.left - 145, window.innerWidth - 336)) + "px";
        el.style.top = above ? "auto" : rect.bottom + 8 + "px";
        el.style.bottom = above ? window.innerHeight - rect.top + 8 + "px" : "auto";
        el.style.maxHeight = Math.min(320, (above ? rect.top : window.innerHeight - rect.bottom) - 16) + "px";
        el.showPopover();
      }}><ImageSquare size={18} /></button>
    {createPortal(<div ref={panel} popover="auto" className="figure-picker" aria-label="Figuras de la guía"
      onMouseDown={e => e.preventDefault()}>
      {linked && <button type="button" onClick={() => choose()}><LinkBreak />Quitar enlace</button>}
      {!images.length && <p>Inserta una imagen en la guía para enlazarla.</p>}
      {images.map(p => <button type="button" key={p.figureId} aria-pressed={linked === p.figureId}
        onClick={() => choose(p.figureId)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.src.startsWith("/api/guide-images/") ? p.src + "?size=small" : p.src} alt="" loading="lazy" />
        <span>Figura {p.figure}{p.title && " · " + p.title}</span>
      </button>)}
    </div>, document.body)}
  </>;
}
