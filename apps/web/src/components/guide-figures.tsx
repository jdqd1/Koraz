"use client";

import { useEffect, useRef, useState } from "react";
import type { RichTextDocument, RichTextNode } from "@cediah/contracts";
import { CaretLeft, CaretRight, X } from "@phosphor-icons/react";

type Photo = Extract<RichTextNode, { type: "image" }>["attrs"] & { figure: number };
export type Gallery = { photos: Photo[]; index: number };

function title(p: Photo) {
  return "Figura " + p.figure + (p.title ? ": " + p.title : "");
}

export function indexFigures(doc: RichTextDocument, safe: (src: unknown) => string | null) {
  const paths = new Map<string, Gallery>();
  const numbers = new Map<number, Gallery>();
  let next = 1;
  function visit(nodes: RichTextNode[], path: string, collect: boolean) {
    let photos: Photo[] = [];
    let group: string | undefined;
    nodes.forEach((node, i) => {
      const key = path + "." + i;
      if (node.type === "image") {
        const attrs = node.attrs;
        if (collect) {
          next = Math.max(next, (attrs.figure ?? 0) + 1);
          return;
        }
        const src = safe(attrs.src);
        if (!src) return;
        const figure = attrs.figure && !numbers.has(attrs.figure) ? attrs.figure : next++;
        if (!attrs.gallery || attrs.gallery !== group) photos = [];
        group = attrs.gallery;
        const entry = { photos, index: photos.length };
        photos.push({ ...attrs, src, figure });
        paths.set(key, entry);
        numbers.set(figure, entry);
      } else {
        group = undefined;
        if ("content" in node && Array.isArray(node.content)) visit(node.content, key, collect);
      }
    });
  }
  visit(doc.content ?? [], "root", true);
  visit(doc.content ?? [], "root", false);
  return { paths, numbers };
}

export function FigureStrip({ photos, initial = 0, open }: {
  photos: Photo[]; initial?: number; open?: (entry: Gallery) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(initial);
  const current = photos[Math.min(active, photos.length - 1)]!;
  const multiple = photos.length > 1;
  useEffect(() => {
    const el = track.current!;
    const frame = requestAnimationFrame(() => { el.scrollLeft = initial * el.clientWidth; });
    return () => cancelAnimationFrame(frame);
  }, [initial]);
  function go(index: number) {
    const el = track.current!;
    el.scrollTo({ left: index * el.clientWidth, behavior: "auto" });
  }
  return <figure className="guide-figure" aria-label={title(current)}
    onKeyDown={(e) => {
      if (!multiple || !["ArrowRight", "ArrowLeft"].includes(e.key)) return;
      e.preventDefault();
      go(active + (e.key === "ArrowRight" ? 1 : -1));
    }}>
    <div className="figure-frame">
      <div ref={track} className="figure-track" tabIndex={multiple ? 0 : undefined}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth) setActive(Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
        }}>
        {photos.map((p, index) => {
          const { src, width, height, alt } = p;
          const responsive = open && src.startsWith("/api/guide-images/") && width && width > 800;
          const image = (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="rich-guide-image" src={src} alt={alt || p.title || ""}
              title={p.title || undefined} width={width ?? undefined} height={height ?? undefined}
              srcSet={responsive ? src + "?size=small 800w, " + src + " " + width + "w" : undefined}
              sizes={responsive ? "(max-width: 800px) 100vw, 800px" : undefined}
              loading={open ? "lazy" : "eager"} decoding="async" />
          );
          return open ? <button type="button" key={p.figure} tabIndex={active === index ? 0 : -1}
            aria-label={"Ampliar " + title(p)} onClick={() => open({ photos, index })}>{image}</button>
            : <div key={p.figure}>{image}</div>;
        })}
      </div>
      {multiple && <>
        <button type="button" className="figure-prev" aria-label="Imagen anterior" disabled={!active} onClick={() => go(active - 1)}><CaretLeft /></button>
        <button type="button" className="figure-next" aria-label="Imagen siguiente" disabled={active >= photos.length - 1} onClick={() => go(active + 1)}><CaretRight /></button>
      </>}
    </div>
    <figcaption aria-live="polite">
      {multiple && <small>{active + 1} / {photos.length}</small>}
      {title(current)}
      {current.caption && <span>{current.caption}</span>}
    </figcaption>
  </figure>;
}

export function FigureViewer({ entry, close }: { entry: Gallery; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>(".figure-track")?.focus();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="figure-viewer" aria-label="Ver figura" onCancel={close}
    onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <button type="button" aria-label="Cerrar" onClick={close}><X /></button>
    <FigureStrip photos={entry.photos} initial={entry.index} />
  </dialog>;
}
