"use client";

import { useEffect, useRef, useState } from "react";
import { Canvas, Ellipse, FabricImage, FabricObject, IText, Path, Rect, controlsUtils } from "fabric";
import { ArrowsHorizontal, ArrowBendUpLeft, ArrowBendUpRight, ArrowRight, Circle, Copy, Crop, LineSegment, Minus, Plus, Rectangle, TextT, Trash, X, BezierCurve, Eyedropper } from "@phosphor-icons/react";

type CropBox = { left: number; top: number; width: number; height: number };
type Scene = { objects: Record<string, unknown>[]; crop: CropBox | null };
type Result = { src: string; width: number; height: number };

const ink = "#b32044";
const clear = "transparent";
const fonts = ["Arial", "Georgia", "Verdana", "Times New Roman", "Courier New"];
const tools = [
  ["Texto", TextT], ["Línea", LineSegment], ["Curva", BezierCurve], ["Flecha", ArrowRight], ["Doble flecha", ArrowsHorizontal],
  ["Óvalo", Circle], ["Rectángulo", Rectangle], ["Recortar", Crop],
] as const;

function setup(obj: FabricObject) {
  if (obj instanceof IText) obj.hiddenTextareaContainer = document.querySelector<HTMLDialogElement>("dialog.drawing");
  obj.set({ cornerStyle: "circle", cornerColor: "#902642", transparentCorners: false,
    borderColor: "#902642", cornerSize: 11, touchCornerSize: 25 });
  return obj;
}

export default function FigureEditor({ src, close, save }: {
  src: string; close: () => void; save: (result: Result) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const element = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<Canvas | null>(null);
  const base = useRef(src);
  const initial = useRef("");
  const history = useRef<Scene[]>([]);
  const index = useRef(0);
  const crop = useRef<CropBox | null>(null);
  const trimming = useRef<Rect | null>(null);
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [status, setStatus] = useState("Cargando…");
  const [error, setError] = useState("");
  const [buttons, setButtons] = useState({ undo: false, redo: false, crop: false });
  const redraw = () => setButtons({ undo: index.current > 0, redo: index.current < history.current.length - 1, crop: !!trimming.current });
  const [object, select] = useState<FabricObject>();
  const [points, setPoints] = useState(false);

  function snapshot(): Scene {
    const c = canvas.current!;
    return { objects: c.getObjects().filter(o => o !== trimming.current).map(o => o.toObject()), crop: crop.current };
  }
  function record() {
    const stack = history.current.slice(0, index.current + 1);
    stack.push(snapshot());
    history.current = stack.slice(-50);
    index.current = history.current.length - 1;
    redraw();
  }
  function fit() {
    const c = canvas.current;
    const bg = c?.backgroundImage;
    if (!c || !bg || !area.current) return;
    const box = crop.current ?? { width: bg.width, height: bg.height, left: 0, top: 0 };
    const scale = Math.min((area.current.clientWidth - 24) / box.width, (area.current.clientHeight - 24) / box.height) * zoom;
    c.setDimensions({ width: Math.max(1, Math.round(box.width * scale)), height: Math.max(1, Math.round(box.height * scale)) });
    c.setViewportTransform([scale, 0, 0, scale, -box.left * scale, -box.top * scale]);
    c.requestRenderAll();
  }

  async function restore(scene: Scene, c: Canvas) {
    const objects = await Promise.all(scene.objects.map(async (o) => {
      if (o.type === "IText") return IText.fromObject(o);
      if (o.type === "Rect") return Rect.fromObject(o);
      if (o.type === "Ellipse") return Ellipse.fromObject(o);
      if (o.type === "Path") return Path.fromObject(o);
      throw new Error("Objeto desconocido");
    }));
    if (canvas.current !== c) return;
    c.discardActiveObject();
    c.remove(...c.getObjects());
    crop.current = scene.crop;
    objects.forEach(o => c.add(setup(o as FabricObject)));
    fit();
    redraw();
  }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const c = new Canvas(element.current!, { selection: false, preserveObjectStacking: true, enableRetinaScaling: true });
    canvas.current = c;
    const abort = new AbortController();
    function changed() {
      select(c.getActiveObject());
      setPoints(false);
    }
    c.on("selection:created", changed);
    c.on("selection:updated", changed);
    c.on("selection:cleared", changed);
    c.on("object:modified", ({ target }) => { if (target !== trimming.current) record(); });
    c.on("object:moving", ({ target }) => {
      const bg = c.backgroundImage!;
      const gap = 5 / c.getZoom();
      const box = crop.current ?? { left: 0, top: 0, width: bg.width, height: bg.height };
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      if (Math.abs(target.left - x) < gap) target.left = x;
      if (Math.abs(target.top - y) < gap) target.top = y;
      area.current?.classList.toggle("aligned-x", target.left === x);
      area.current?.classList.toggle("aligned-y", target.top === y);
    });
    c.on("mouse:up", () => {
      area.current?.classList.remove("aligned-x", "aligned-y");
    });
    async function load() {
      const response = await fetch(src + "/composition", { signal: abort.signal });
      if (!response.ok) throw new Error();
      const data: { base: string; scene: Scene | null } = await response.json();
      base.current = data.base;
      const img = await FabricImage.fromURL(data.base, { signal: abort.signal });
      if (abort.signal.aborted) return;
      img.set({ originX: "left", originY: "top", selectable: false, evented: false });
      c.backgroundImage = img;
      if (data.scene) await restore(data.scene, c);
      if (abort.signal.aborted) return;
      history.current = [snapshot()];
      initial.current = JSON.stringify(history.current[0]);
      index.current = 0;
      setStatus("");
      fit();
    }
    void load().catch(() => { if (!abort.signal.aborted) setStatus("No se pudo abrir la imagen."); });
    return () => {
      abort.abort();
      canvas.current = null;
      el.close();
      void c.dispose();
    };
    // Canvas events live for the lifetime of this image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  useEffect(() => {
    const observer = new ResizeObserver(fit);
    observer.observe(area.current!);
    fit();
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  function add(tool: string) {
    const c = canvas.current!;
    const bg = c.backgroundImage!;
    const box = crop.current ?? { left: 0, top: 0, width: bg.width, height: bg.height };
    const size = Math.max(1, Math.min(box.width, box.height) / 18);
    const style = { left: box.left + box.width / 2, top: box.top + box.height / 2, fill: clear,
      stroke: ink, strokeWidth: size / 10, strokeUniform: true, strokeLineCap: "round" as const };
    let item: FabricObject;
    if (tool === "Texto") {
      item = new IText("Texto", { ...style, stroke: null, strokeWidth: 0, fill: ink, fontSize: size, fontFamily: fonts[0] });
    } else if (tool === "Rectángulo") item = new Rect({ ...style, width: size * 4, height: size * 4 });
    else if (tool === "Óvalo") item = new Ellipse({ ...style, rx: size * 2, ry: size * 2 });
    else if (tool === "Recortar") {
      item = trimming.current = new Rect({ ...style, width: box.width * .8, height: box.height * .8,
        stroke: "#ffffff", fill: "#77777733", lockRotation: true });
      item.setControlsVisibility({ mtr: false });
      c.getObjects().forEach(o => o.set({ selectable: false, evented: false }));
    } else {
      const line = "M 0 0 L " + 6 * size + " 0";
      const arrow = line + " M " + 5 * size + " " + -size + " L " + 6 * size + " 0 L " + 5 * size + " " + size;
      item = new Path(tool === "Curva" ? "M 0 0 Q " + 3 * size + " " + -3 * size + " " + 6 * size + " 0"
        : tool === "Flecha" ? arrow
        : tool === "Doble flecha" ? arrow + " M " + size + " " + -size + " L 0 0 L " + size + " " + size : line, style);
    }
    c.add(setup(item));
    c.setActiveObject(item);
    if (item instanceof IText) { item.enterEditing(); item.selectAll(); }
    if (!trimming.current) record(); else redraw();
    c.requestRenderAll();
  }
  function change(values: Record<string, unknown>) {
    object?.set(values);
    object?.setCoords();
    canvas.current?.requestRenderAll();
    record();
  }
  function trim(apply: boolean) {
    const c = canvas.current!;
    const rect = trimming.current!;
    if (apply) {
      const b = rect.getBoundingRect();
      const left = Math.max(0, Math.round(b.left));
      const top = Math.max(0, Math.round(b.top));
      const width = Math.min(c.backgroundImage!.width, Math.round(b.left + b.width)) - left;
      const height = Math.min(c.backgroundImage!.height, Math.round(b.top + b.height)) - top;
      if (width < 1 || height < 1) return;
      crop.current = { left, top, width, height };
    }
    c.remove(rect);
    trimming.current = null;
    c.getObjects().forEach(o => o.set({ selectable: true, evented: true }));
    if (apply) record();
    fit();
    redraw();
  }
  async function step(delta: number) {
    const dest = index.current + delta;
    const scene = history.current[dest];
    if (!scene) return;
    setStatus("Actualizando…");
    await restore(scene, canvas.current!);
    index.current = dest;
    redraw();
    setStatus("");
  }
  function remove() {
    if (!object) return;
    canvas.current!.remove(object);
    record();
  }
  async function duplicate() {
    if (!object) return;
    const copy = await object.clone();
    const c = canvas.current;
    if (!c) return;
    const offset = 16 / c.getZoom();
    copy.set({ left: copy.left + offset, top: copy.top + offset });
    c.add(setup(copy));
    c.setActiveObject(copy);
    record();
  }
  async function submit() {
    const c = canvas.current!;
    c.discardActiveObject();
    const scene = snapshot();
    if (JSON.stringify(scene) === initial.current) return close();
    setStatus("Guardando…");
    setError("");
    try {
      const bg = c.backgroundImage!;
      const box = scene.crop ?? { width: bg.width, height: bg.height, left: 0, top: 0 };
      const scale = c.getZoom();
      const image = c.toDataURL({ format: "webp", quality: .97, multiplier: 1 / scale,
        width: box.width * scale, height: box.height * scale });
      const response = await fetch("/api/guide-images", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base: base.current, scene, image }), signal: AbortSignal.timeout(35000),
      });
      if (!response.ok) throw new Error();
      save(await response.json());
      close();
    } catch {
      setError("No se pudo guardar. Comprueba la conexión y el límite de 8 MB.");
      setStatus("");
    }
  }
  const text = object instanceof IText ? object : null;
  const color = text ? "fill" : "stroke";
  const trimmingNow = buttons.crop;
  const available = !status && !trimmingNow;
  return <dialog className="drawing" ref={dialog} aria-label="Editar imagen"
    onCancel={(e) => { e.preventDefault(); if (status !== "Guardando…") close(); }}
    onKeyDown={(e) => {
      e.stopPropagation();
      if (!available || text?.isEditing || (e.target as Element).matches("input, select, textarea")) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(); }
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "z") { e.preventDefault(); void step(e.shiftKey ? 1 : -1); }
        if (e.key.toLowerCase() === "d") { e.preventDefault(); void duplicate(); }
      }
    }}>
    <header className="figure-tools">
      <button type="button" aria-label="Cerrar editor" onClick={close} disabled={status === "Guardando…"}><X /></button>
      <strong>Editar imagen</strong>
      <button type="button" aria-label="Deshacer" disabled={!available || !buttons.undo} onClick={() => void step(-1)}><ArrowBendUpLeft /></button>
      <button type="button" aria-label="Rehacer" disabled={!available || !buttons.redo} onClick={() => void step(1)}><ArrowBendUpRight /></button>
      <button type="button" disabled={!available} className="drawing-save" onClick={() => void submit()}>Guardar</button>
    </header>
    <div className="drawing-area" ref={area}
      onTouchMoveCapture={e => {
        if (e.touches.length !== 2) return;
        const a = e.touches[0]!, b = e.touches[1]!;
        const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (!distance) return;
        e.stopPropagation();
        pinch.current ??= { distance, zoom };
        setZoom(Math.max(.5, Math.min(5, distance * pinch.current.zoom / pinch.current.distance)));
      }}
      onTouchEndCapture={() => { pinch.current = null; }}
      onTouchCancel={() => { pinch.current = null; }}>
      <canvas ref={element} />
    </div>
    {status && <div role="status">{status}</div>}
    {error && <div role="alert">{error}</div>}
    <div className="figure-tools">
      {trimmingNow ? <>
        <button type="button" onClick={() => trim(false)}>Cancelar</button>
        <button type="button" onClick={() => trim(true)}>Aplicar recorte</button>
      </> : <>
        {tools.map(([label, Icon]) => <button type="button" key={label} disabled={!available}
          aria-label={label} title={label} onClick={() => add(label)}><Icon size={19} /></button>)}
        <button type="button" aria-label="Alejar" onClick={() => setZoom(Math.max(.5, zoom - .25))}><Minus /></button>
        <button type="button" onClick={() => setZoom(1)} title="Ajustar">{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Acercar" onClick={() => setZoom(Math.min(5, zoom + .25))}><Plus /></button>
      </>}
    </div>
    {object && available && <div className="figure-tools drawing-properties">
      <input aria-label="Color" type="color" value={String(object[color])} onChange={e => change({ [color]: e.target.value })} />
      {"EyeDropper" in window && <button type="button" aria-label="Cuentagotas" onClick={async () => {
        const Picker = Reflect.get(window, "EyeDropper") as new () => { open(): Promise<{ sRGBHex: string }> };
        const result = await new Picker().open().catch(() => null);
        if (result) change({ [color]: result.sRGBHex });
      }}><Eyedropper /></button>}
      {text ? <>
        <select aria-label="Fuente" value={text.fontFamily} onChange={e => change({ fontFamily: e.target.value })}>
          {fonts.map(f => <option key={f}>{f}</option>)}
        </select>
        <input type="number" min="1" max="600" aria-label="Tamaño de fuente" value={Math.round(text.fontSize)}
          onChange={e => change({ fontSize: Math.min(600, Math.max(1, +e.target.value)) })} />
        <button type="button" aria-label="Negrita" aria-pressed={text.fontWeight === "bold"}
          onClick={() => change({ fontWeight: text.fontWeight === "bold" ? "normal" : "bold" })}><b>B</b></button>
        <button type="button" aria-label="Cursiva" aria-pressed={text.fontStyle === "italic"}
          onClick={() => change({ fontStyle: text.fontStyle === "italic" ? "normal" : "italic" })}><i>I</i></button>
        <select aria-label="Alineación" value={text.textAlign} onChange={e => change({ textAlign: e.target.value })}>
          <option value="left">Izquierda</option><option value="center">Centro</option><option value="right">Derecha</option>
        </select>
        <button type="button" aria-pressed={!!text.backgroundColor} onClick={() => change({ backgroundColor: text.backgroundColor ? "" : "#ffffff" })}>Fondo</button>
      </> : <>
        <input aria-label="Grosor" title="Grosor" type="range" min=".5" max="50" step=".5" value={object.strokeWidth}
          onChange={e => change({ strokeWidth: +e.target.value })} />
        {object instanceof Path ? <>
          <select aria-label="Extremos" value={object.strokeLineCap} onChange={e => change({ strokeLineCap: e.target.value })}>
            <option value="round">Redondos</option><option value="butt">Rectos</option>
          </select>
          <button type="button" aria-pressed={!!object.strokeDashArray} onClick={() =>
            change({ strokeDashArray: object.strokeDashArray ? null : [object.strokeWidth * 3, object.strokeWidth * 2] })}>Discontinua</button>
          <button type="button" aria-pressed={points} onClick={() => {
            const current = canvas.current?.getActiveObject();
            if (!(current instanceof Path)) return;
            current.controls = points ? controlsUtils.createObjectDefaultControls() : controlsUtils.createPathControls(current);
            current.setCoords();
            canvas.current!.requestRenderAll();
            setPoints(!points);
          }}>Puntos</button>
        </> : <>
          <button type="button" aria-pressed={object.fill !== clear} onClick={() =>
            change({ fill: object.fill === clear ? object.stroke : clear })}>Relleno</button>
          {object.fill !== clear && <input aria-label="Color de relleno" type="color" value={String(object.fill)} onChange={e => change({ fill: e.target.value })} />}
          {object instanceof Rect && <input aria-label="Radio de esquinas" type="range" min="0" max={Math.min(object.width, object.height) / 2}
            value={object.rx} onChange={e => change({ rx: +e.target.value, ry: +e.target.value })} />}
        </>}
      </>}
      <input type="range" aria-label="Opacidad" title="Opacidad" min=".05" max="1" step=".05" value={object.opacity}
        onChange={e => change({ opacity: +e.target.value })} />
      <button type="button" onClick={() => { canvas.current!.bringObjectToFront(object); record(); }}>Al frente</button>
      <button type="button" onClick={() => { canvas.current!.sendObjectToBack(object); record(); }}>Al fondo</button>
      <button type="button" aria-label="Duplicar elemento" onClick={() => void duplicate()}><Copy /></button>
      <button type="button" aria-label="Eliminar elemento" onClick={remove}><Trash /></button>
    </div>}
  </dialog>;
}
