"use client";

import { useEffect, useRef, useState } from "react";
import type { RichTextDocument, RichTextNode } from "@cediah/contracts";
import { CaretLeft, CaretRight, Minus, Plus, X } from "@phosphor-icons/react";

type Photo = Extract<RichTextNode, { type: "image" }>["attrs"] & { figure: number };
export type Gallery = { photos: Photo[]; index: number };

function title(p: Photo) {
  return "Figura " + p.figure + (p.title ? ": " + p.title : "");
}

export function indexFigures(doc: RichTextDocument, safe: (src: unknown) => string | null) {
  const paths = new Map<string, Gallery>();
  const ids = new Map<string, Gallery>();
  let next = 1;
  function visit(nodes: RichTextNode[], path: string) {
    let photos: Photo[] = [];
    let group: string | undefined;
    nodes.forEach((node, i) => {
      const key = path + "." + i;
      if (node.type === "image") {
        const attrs = node.attrs;
        const src = safe(attrs.src);
        if (!src) return;
        const figure = next++;
        if (!attrs.gallery || attrs.gallery !== group) photos = [];
        group = attrs.gallery;
        const entry = { photos, index: photos.length };
        photos.push({ ...attrs, src, figure });
        paths.set(key, entry);
        if (attrs.figureId) ids.set(attrs.figureId, entry);
      } else {
        group = undefined;
        if ("content" in node && Array.isArray(node.content)) visit(node.content, key);
      }
    });
  }
  visit(doc.content ?? [], "root");
  return { paths, ids };
}

export function FigureDots({ count, active }: { count: number; active: number }) {
  const start = Math.max(0, Math.min(active - 3, count - 7));
  return <div className="figure-dots" role="img" aria-label={`Imagen ${active + 1} de ${count}`}>
    {Array.from({ length: Math.min(7, count) }, (_, i) =>
      <i key={start + i} data-active={start + i === active} />)}
  </div>;
}

export function FigureStrip({ photos, initial = 0, open }: {
  photos: Photo[]; initial?: number; open?: (entry: Gallery) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(initial);
  const [zoom, setZoom] = useState(1);
  const active = Math.min(index, photos.length - 1);
  const current = photos[active]!;
  const multiple = photos.length > 1;
  const { src, width, height, alt } = current;
  const responsive = open && src.startsWith("/api/guide-images/") && width && width > 800;
  function go(direction: number) {
    setIndex((active + direction + photos.length) % photos.length);
    setZoom(1);
    track.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    if (open) return;
    const el = track.current!;
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setZoom(value => Math.min(5, Math.max(1, value - event.deltaY * .01)));
    }
    let pinch = 0;
    function touch(event: TouchEvent) {
      const [a, b] = Array.from(event.touches);
      if (!a || !b) { pinch = 0; return; }
      event.preventDefault();
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinch) {
        const scale = distance / pinch;
        setZoom(value => Math.min(5, Math.max(1, value * scale)));
      }
      pinch = distance;
    }
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touch, { passive: false });
    el.addEventListener("touchmove", touch, { passive: false });
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touch);
      el.removeEventListener("touchmove", touch);
    };
  }, [open]);
  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={src} className="rich-guide-image" src={src} alt={alt || current.title || ""}
      width={width ?? undefined} height={height ?? undefined}
      srcSet={responsive ? src + "?size=small 800w, " + src + " " + width + "w" : undefined}
      sizes={responsive ? "(max-width: 800px) 100vw, 800px" : undefined}
      loading={open ? "lazy" : "eager"} decoding="async" />
  );
  return <figure className="guide-figure" aria-label={title(current)} data-multiple={multiple}
    onKeyDown={e => {
      if (!multiple || !["ArrowRight", "ArrowLeft"].includes(e.key)) return;
      e.preventDefault();
      go(e.key === "ArrowRight" ? 1 : -1);
    }}>
    <div className="figure-frame">
      <div ref={track} className="figure-track" tabIndex={open ? undefined : 0}>
        {open ? <button type="button" aria-label={"Ampliar " + title(current)}
          onClick={() => open({ photos, index: active })}>{image}</button>
          : <div style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}>{image}</div>}
      </div>
      {multiple && <>
        <button type="button" className="figure-prev" aria-label="Imagen anterior" onClick={() => go(-1)}><CaretLeft weight="bold" /></button>
        <button type="button" className="figure-next" aria-label="Imagen siguiente" onClick={() => go(1)}><CaretRight weight="bold" /></button>
      </>}
    </div>
    {!open && <div className="figure-zoom">
      <button type="button" aria-label="Reducir zoom" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - .5))}><Minus /></button>
      <button type="button" aria-label="Restablecer zoom" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" aria-label="Aumentar zoom" disabled={zoom >= 5} onClick={() => setZoom(Math.min(5, zoom + .5))}><Plus /></button>
    </div>}
    {multiple && <FigureDots count={photos.length} active={active} />}
    <figcaption aria-live="polite" key={active}>
      {title(current)}
      {current.caption && <span>{current.caption}</span>}
      {current.source && <span className="figure-source">{current.source}</span>}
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
    <button type="button" aria-label="Cerrar" onClick={close}><X weight="bold" /></button>
    <FigureStrip photos={entry.photos} initial={entry.index} />
  </dialog>;
}
