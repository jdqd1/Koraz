"use client";

import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";
import type { RichTextDocument, RichTextNode } from "@cediah/contracts";
import { CornersOut, CaretLeft, CaretRight, X } from "@phosphor-icons/react";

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

type Direction = 1 | -1;

export function useFigureSwipe(enabled: boolean, go: (direction: Direction, dragged: boolean) => void,
  preview?: (direction: Direction | null) => void) {
  const start = useRef<{ x: number; y: number; track: HTMLElement | null; dx: number } | null>(null);
  const swiped = useRef(false);
  const settling = useRef<Animation | null>(null);
  useEffect(() => () => settling.current?.cancel(), []);

  function finish(commit: boolean, releasedX = 0) {
    const gesture = start.current;
    start.current = null;
    if (!gesture) return;
    const { track, dx } = gesture;
    const direction = releasedX < 0 ? 1 : -1;
    if (!track || !dx) {
      if (track) { track.style.removeProperty("translate"); preview?.(null); }
      if (commit) go(direction, false);
      return;
    }
    const end = commit ? -direction * track.clientWidth : 0;
    const animation = track.animate([{ translate: dx + "px" }, { translate: end + "px" }],
      { duration: 240, easing: "cubic-bezier(.2,.75,.25,1)", fill: "forwards" });
    settling.current = animation;
    animation.onfinish = () => {
      track.style.removeProperty("translate");
      animation.cancel();
      settling.current = null;
      flushSync(() => {
        preview?.(null);
        if (commit) go(direction, true);
      });
    };
  }

  return {
    onTouchStart(e: React.TouchEvent) {
      if (start.current) finish(false);
      swiped.current = false;
      const t = e.touches[0];
      if (!enabled || !t || e.touches.length !== 1 || settling.current ||
          (e.target as Element).closest(".figure-drag > svg")) return;
      const track = preview && !matchMedia("(prefers-reduced-motion: reduce)").matches
        ? e.currentTarget.querySelector<HTMLElement>("[data-swipe-track]") : null;
      start.current = { x: t.clientX, y: t.clientY, track, dx: 0 };
    },
    onTouchMove(e: React.TouchEvent) {
      const gesture = start.current;
      const t = e.touches[0];
      if (!gesture?.track || !t || e.touches.length !== 1) return;
      const dx = t.clientX - gesture.x;
      const dy = t.clientY - gesture.y;
      if (!swiped.current) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.4) { start.current = null; return; }
        swiped.current = true;
      }
      const width = gesture.track.clientWidth;
      gesture.dx = Math.max(-width, Math.min(dx, width));
      preview?.(dx < 0 ? 1 : -1);
      gesture.track.style.translate = gesture.dx + "px";
    },
    onTouchCancel() { finish(false); },
    onTouchEnd(e: React.TouchEvent) {
      const origin = start.current;
      const t = e.changedTouches[0];
      if (!origin || !t || !enabled || e.touches.length) return finish(false);
      const dx = t.clientX - origin.x, dy = t.clientY - origin.y;
      const commit = Math.abs(dx) >= 32 && Math.abs(dx) >= Math.abs(dy) * 1.4;
      if (commit || swiped.current) {
        swiped.current = true;
        e.preventDefault();
      }
      finish(commit, dx);
    },
    onClickCapture(e: React.MouseEvent) {
      if (swiped.current && e.detail && (e.nativeEvent as PointerEvent).pointerType !== "mouse") {
        e.preventDefault();
        e.stopPropagation();
      }
      swiped.current = false;
    },
  };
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
  const [direction, setDirection] = useState<Direction>();
  const [peek, setPeek] = useState<Direction | null>(null);
  const [zoom, setZoom] = useState(1);
  const active = Math.min(index, photos.length - 1);
  const current = photos[active]!;
  const multiple = photos.length > 1;
  const { src, width, height, alt } = current;
  const responsive = open && src.startsWith("/api/guide-images/") && width && width > 800;
  function go(direction: Direction, dragged = false) {
    setDirection(dragged ? undefined : direction);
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
  const swipe = useFigureSwipe(multiple && zoom === 1, go, setPeek);
  const [natural, setNatural] = useState<{ src: string; ratio: number }>();
  const ratio = natural?.src === src ? natural.ratio : width && height ? width / height : undefined;
  const neighbor = peek && photos[(active + peek + photos.length) % photos.length];
  const image = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={`${active}:${src}`} data-direction={natural?.src === src ? direction : undefined} className="rich-guide-image" src={src} alt={alt || current.title || ""}
        onLoad={e => {
          const img = e.currentTarget;
          if (img.naturalHeight) setNatural({ src, ratio: img.naturalWidth / img.naturalHeight });
        }}
        width={width ?? undefined} height={height ?? undefined}
        srcSet={responsive ? src + "?size=small 800w, " + src + " " + width + "w" : undefined}
        sizes={responsive ? "(max-width: 800px) 100vw, 800px" : undefined}
        loading={open ? "lazy" : "eager"} decoding="async" />
      {neighbor && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="rich-guide-image figure-neighbor" alt="" src={neighbor.src}
          style={{ left: peek === 1 ? "100%" : "-100%" }} />
      )}
    </>
  );
  return <figure className="guide-figure" aria-label={title(current)} data-multiple={multiple}
    onKeyDown={e => {
      if (!multiple || !["ArrowRight", "ArrowLeft"].includes(e.key)) return;
      e.preventDefault();
      go(e.key === "ArrowRight" ? 1 : -1);
    }}>
    {open && <figcaption className="reading-figure-title">
      <strong aria-live="polite">{title(current)}</strong>
      <button type="button" aria-label="Ver pantalla completa" onClick={() => open({ photos, index: active })}>
        <CornersOut size={16} /><span>Ver pantalla completa</span>
      </button>
    </figcaption>}
    <div className="figure-frame">
      <div ref={track} {...swipe} className="figure-track" data-zoomed={zoom > 1}
        style={open ? undefined : { aspectRatio: ratio }} tabIndex={open ? undefined : 0}>
        {open ? <button data-swipe-track type="button" aria-label={"Ampliar " + title(current)}
          onClick={() => open({ photos, index: active })}>{image}</button>
          : <div data-swipe-track style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}>{image}</div>}
      </div>
      {multiple && <>
        <button type="button" className="figure-prev" aria-label="Imagen anterior" onClick={event => { event.stopPropagation(); go(-1); }}><CaretLeft weight="bold" /></button>
        <button type="button" className="figure-next" aria-label="Imagen siguiente" onClick={event => { event.stopPropagation(); go(1); }}><CaretRight weight="bold" /></button>
      </>}
    </div>
    {multiple && <FigureDots count={photos.length} active={active} />}
    {!open && <figcaption aria-live="polite" key={active}>
      {title(current)}
      {current.caption && <span>{current.caption}</span>}
      {current.source && <span className="figure-source">{current.source}</span>}
    </figcaption>}
    {open && (current.caption || current.source) && <div className="reading-caption">
      {current.caption}
      {current.source && <small>{current.source}</small>}
    </div>}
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
