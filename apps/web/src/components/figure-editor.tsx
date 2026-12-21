"use client";

import { useEffect, useRef, useState } from "react";
import { Canvas, Ellipse, FabricImage, FabricObject, IText, Path, Rect, Point } from "fabric";
import { resizeArrow, strokeControls, strokeData, strokes, updateStroke, type Stroke } from "./figure-strokes";
import { ArrowClockwise, ArrowCounterClockwise, SelectionBackground, SelectionForeground, TextAlignLeft, TextAlignCenter, TextAlignRight, Cursor, ImageSquare, LineSegments, PaintBucket, TextB, TextItalic, ArrowsHorizontal, ArrowBendUpLeft, ArrowBendUpRight, ArrowRight, Circle, Copy, Crop, LineSegment, Minus, Plus, Rectangle, TextT, Trash, X, BezierCurve, Eyedropper } from "@phosphor-icons/react";

type CropBox = { left: number; top: number; width: number; height: number };
const original = { angle: 0, scale: 1 };
type Scene = { image?: typeof original; objects: Record<string, unknown>[]; crop: CropBox | null };
type Result = { src: string; width: number; height: number };

const ink = "#b32044";
const clear = "transparent";
const fonts = ["Arial", "Georgia", "Verdana", "Times New Roman", "Courier New"];
const tools = [
  ["Texto", TextT], ["Línea", LineSegment], ["Curva", BezierCurve], ["Flecha", ArrowRight], ["Doble flecha", ArrowsHorizontal],
  ["Óvalo", Circle], ["Rectángulo", Rectangle], ["Recortar", Crop],
] as const;

function setup(obj: FabricObject) {
  if (obj instanceof Path) {
    obj.controls = strokeControls(obj);
    obj.set({ hasBorders: false, perPixelTargetFind: true });
  }
  if (obj instanceof IText) obj.hiddenTextareaContainer = document.querySelector<HTMLDialogElement>("dialog.drawing");
  obj.set({ cornerStyle: "circle", cornerColor: "#175cca", transparentCorners: false,
    borderColor: "#175cca", cornerSize: 11, touchCornerSize: 25 });
  return obj;
}

const palette = ["#b32044", "#ef4444", "#f97316", "#facc15", "#16a34a", "#0891b2", "#175cca", "#7c3aed", "#171923", "#ffffff"];

function NumberField({ label, value, min, max, onChange }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void;
}) {
  return <input aria-label={label} title={label} type="number" min={min} max={max} step={min < 1 ? .5 : 1}
    key={value} defaultValue={value}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
    onBlur={e => {
      const next = Math.min(max, Math.max(min, e.target.value === "" ? value : +e.target.value));
      e.target.value = String(next);
      if (value !== next) onChange(next);
    }} />;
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
  const [image, setImage] = useState(original);
  const imageState = useRef(original);
  const draftRef = useRef<{ start: Point; path: Path; kind: Stroke } | null>(null);
  const drawing = useRef<Stroke | null>(null);
  const [tool, setTool] = useState<Stroke | null>(null);
  const zoomRef = useRef(1);
  function mode(next: Stroke | null) {
    const c = canvas.current!;
    c.discardActiveObject();
    if (draftRef.current) {
      c.remove(draftRef.current.path);
      draftRef.current = null;
    }
    c.skipTargetFind = !!next;
    c.defaultCursor = next ? "crosshair" : "default";
    drawing.current = next;
    setTool(next);
    c.requestRenderAll();
  }
  function transformImage(value: typeof original, remember = true) {
    const bg = canvas.current!.backgroundImage!;
    const fitScale = value.angle % 180 ? Math.min(bg.width / bg.height, bg.height / bg.width) : 1;
    const scale = value.scale * fitScale;
    bg.set({ scaleX: scale, scaleY: scale, angle: value.angle });
    bg.setCoords();
    imageState.current = value;
    setImage(value);
    canvas.current!.requestRenderAll();
    if (remember) record();
  }

  function snapshot(): Scene {
    const c = canvas.current!;
    return { image: imageState.current, objects: c.getObjects().filter(o => o !== trimming.current).map(o => o.toObject()), crop: crop.current };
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
    const scale = Math.min((area.current.clientWidth - 24) / box.width, (area.current.clientHeight - 24) / box.height) * zoomRef.current;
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
    transformImage(scene.image ?? original, false);
    objects.forEach(o => c.add(setup(o as FabricObject)));
    fit();
    redraw();
  }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const c = new Canvas(element.current!, { selection: false, targetFindTolerance: 6, preserveObjectStacking: true, enableRetinaScaling: true });
    canvas.current = c;
    const abort = new AbortController();
    function changed() {
      select(c.getActiveObject());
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
    c.on("mouse:down", ({ scenePoint, e }) => {
      if (!drawing.current || draftRef.current || ("button" in e && e.button !== 0)) return;
      const box = crop.current ?? c.backgroundImage!;
      const width = Math.max(1, Math.round(Math.min(box.width, box.height) / 180));
      const path = new Path(strokeData(drawing.current, scenePoint, scenePoint, width), {
        fill: clear, stroke: ink, strokeWidth: width, strokeUniform: true, strokeLineCap: "round",
      });
      draftRef.current = { path, start: scenePoint, kind: drawing.current };
      c.add(path);
    });
    c.on("mouse:move", ({ scenePoint }) => {
      const draft = draftRef.current;
      if (!draft) return;
      const { path, kind, start } = draft;
      updateStroke(path, strokeData(kind, start, scenePoint, path.strokeWidth));
      c.requestRenderAll();
    });
    c.on("mouse:up", ({ scenePoint }) => {
      const draft = draftRef.current;
      if (draft) {
        const { path, kind, start } = draft;
        draftRef.current = null;
        if (start.distanceFrom(scenePoint) * c.getZoom() < 4) c.remove(path);
        else {
          updateStroke(path, strokeData(kind, start, scenePoint, path.strokeWidth));
          mode(null);
          c.setActiveObject(setup(path));
          record();
          c.requestRenderAll();
        }
      }
      area.current?.classList.remove("aligned-x", "aligned-y");
    });
    async function load() {
      const response = await fetch(src + "/composition", { signal: abort.signal });
      if (!response.ok) throw new Error();
      const data: { base: string; scene: Scene | null } = await response.json();
      base.current = data.base;
      const img = await FabricImage.fromURL(data.base, { signal: abort.signal });
      if (abort.signal.aborted) return;
      img.set({ originX: "center", originY: "center", left: img.width / 2, top: img.height / 2, selectable: false, evented: false });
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
    zoomRef.current = zoom;
    const observer = new ResizeObserver(fit);
    observer.observe(area.current!);
    fit();
    return () => observer.disconnect();
  }, [zoom]);

  function add(tool: string) {
    const c = canvas.current!;
    const kind = strokes.find(name => name === tool);
    mode(kind && drawing.current !== kind ? kind : null);
    if (kind) return;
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
    } else return;
    c.add(setup(item));
    c.setActiveObject(item);
    if (item instanceof IText) { item.enterEditing(); item.selectAll(); }
    if (!trimming.current) record(); else redraw();
    c.requestRenderAll();
  }
  function change(values: Record<string, unknown>) {
    object?.set(values);
    if (object instanceof Path && "strokeWidth" in values) resizeArrow(object);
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
    mode(null);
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
    onCancel={(e) => { e.preventDefault(); if (tool) mode(null); else if (trimmingNow) trim(false); else if (status !== "Guardando…") close(); }}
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
      <button type="button" title="Deshacer" aria-label="Deshacer" disabled={!available || !buttons.undo} onClick={() => void step(-1)}><ArrowBendUpLeft /></button>
      <button type="button" title="Rehacer" aria-label="Rehacer" disabled={!available || !buttons.redo} onClick={() => void step(1)}><ArrowBendUpRight /></button>
      <button type="button" disabled={!available || !!tool} className="drawing-save" onClick={() => void submit()}>Guardar</button>
    </header>
    <div className="figure-tools drawing-main">
      {trimmingNow ? <>
        <button type="button" onClick={() => trim(false)}>Cancelar</button>
        <button type="button" onClick={() => trim(true)}>Aplicar recorte</button>
      </> : <>
        <button type="button" aria-label="Seleccionar" title="Seleccionar" disabled={!available} aria-pressed={!tool} onClick={() => mode(null)}><Cursor /></button>
        {tools.map(([label, Icon]) => <button type="button" key={label} disabled={!available}
          aria-pressed={tool === label} aria-label={label} title={label} onClick={() => add(label)}><Icon /></button>)}
      </>}
    </div>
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
    {available && !object && !tool && <div className="figure-tools drawing-properties">
      <button type="button" aria-label="Girar a la izquierda" title="Girar a la izquierda" onClick={() => transformImage({ ...image, angle: (image.angle + 270) % 360 })}><ArrowCounterClockwise /></button>
      <button type="button" aria-label="Girar a la derecha" title="Girar a la derecha" onClick={() => transformImage({ ...image, angle: (image.angle + 90) % 360 })}><ArrowClockwise /></button>
      <label><ImageSquare /> Escala <NumberField label="Escala de imagen" value={Math.round(image.scale * 100)} min={10} max={400}
        onChange={scale => transformImage({ ...image, scale: scale / 100 })} />%</label>
      <button type="button" disabled={image.angle === 0 && image.scale === 1} onClick={() => transformImage(original)}>Restablecer</button>
    </div>}
    {tool && <div className="drawing-hint">{tool} · Pulsa y arrastra sobre el lienzo</div>}
    {object && available && <div className="figure-tools drawing-properties">
      <div className="drawing-colors">
        {palette.map(hex => <button type="button" key={hex} aria-label={"Color " + hex} title={hex}
          aria-pressed={object[color] === hex} onClick={() => change({ [color]: hex })}><span style={{ background: hex }} /></button>)}
        <input aria-label="Color personalizado" type="color" value={String(object[color])} onChange={e => change({ [color]: e.target.value })} />
      </div>
      {"EyeDropper" in window && <button type="button" title="Cuentagotas" aria-label="Cuentagotas" onClick={async () => {
        const Picker = Reflect.get(window, "EyeDropper") as new () => { open(): Promise<{ sRGBHex: string }> };
        const result = await new Picker().open().catch(() => null);
        if (result) change({ [color]: result.sRGBHex });
      }}><Eyedropper /></button>}
      {text ? <>
        <select aria-label="Fuente" value={text.fontFamily} onChange={e => change({ fontFamily: e.target.value })}>
          {fonts.map(f => <option key={f}>{f}</option>)}
        </select>
        <NumberField label="Tamaño de fuente" value={Math.round(text.fontSize)} min={1} max={600} onChange={fontSize => change({ fontSize })} />
        <button type="button" title="Negrita" aria-label="Negrita" aria-pressed={text.fontWeight === "bold"}
          onClick={() => change({ fontWeight: text.fontWeight === "bold" ? "normal" : "bold" })}><TextB /></button>
        <button type="button" title="Cursiva" aria-label="Cursiva" aria-pressed={text.fontStyle === "italic"}
          onClick={() => change({ fontStyle: text.fontStyle === "italic" ? "normal" : "italic" })}><TextItalic /></button>
        {([["left", "Izquierda", TextAlignLeft], ["center", "Centro", TextAlignCenter], ["right", "Derecha", TextAlignRight]] as const).map(([align, label, Icon]) =>
          <button type="button" key={align} aria-label={label} title={label} aria-pressed={text.textAlign === align} onClick={() => change({ textAlign: align })}><Icon /></button>)}
        <button type="button" aria-label="Fondo" title="Fondo" aria-pressed={!!text.backgroundColor} onClick={() => change({ backgroundColor: text.backgroundColor ? "" : "#ffffff" })}><PaintBucket /></button>
      </> : <>
        <label>Grosor <NumberField label="Grosor" value={+object.strokeWidth.toFixed(2)} min={.5} max={100}
          onChange={strokeWidth => change({ strokeWidth, strokeDashArray: object.strokeDashArray ? [strokeWidth * 3, strokeWidth * 2] : null })} /></label>
        {object instanceof Path ? <>
          <select aria-label="Extremos" value={object.strokeLineCap} onChange={e => change({ strokeLineCap: e.target.value })}>
            <option value="round">Redondos</option><option value="butt">Rectos</option>
          </select>
          <button type="button" aria-label="Discontinua" title="Discontinua" aria-pressed={!!object.strokeDashArray} onClick={() =>
            change({ strokeDashArray: object.strokeDashArray ? null : [object.strokeWidth * 3, object.strokeWidth * 2] })}><LineSegments /></button>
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
      <button type="button" aria-label="Al frente" title="Al frente" onClick={() => { canvas.current!.bringObjectToFront(object); record(); }}><SelectionForeground /></button>
      <button type="button" aria-label="Al fondo" title="Al fondo" onClick={() => { canvas.current!.sendObjectToBack(object); record(); }}><SelectionBackground /></button>
      <button type="button" title="Duplicar elemento" aria-label="Duplicar elemento" onClick={() => void duplicate()}><Copy /></button>
      <button type="button" title="Eliminar elemento" aria-label="Eliminar elemento" onClick={remove}><Trash /></button>
    </div>}
    <div className="figure-tools drawing-zoom">
      <button type="button" aria-label="Alejar" onClick={() => setZoom(Math.max(.5, zoom - .25))}><Minus /></button>
      <button type="button" onClick={() => setZoom(1)} title="Ajustar vista">{Math.round(zoom * 100)}%</button>
      <button type="button" aria-label="Acercar" onClick={() => setZoom(Math.min(5, zoom + .25))}><Plus /></button>
    </div>
  </dialog>;
}
