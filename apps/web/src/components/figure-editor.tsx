"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FigureGroups, selectItems } from "./figure-groups";
import { Anchors, type Anchor } from "./figure-anchors";
import { ActiveSelection, Canvas, Ellipse, FabricImage, FabricObject, IText, Path, Rect, Point } from "fabric";
import { resizeArrow, strokeControls, strokeData, strokes, updateStroke, type Stroke } from "./figure-strokes";
import { UniteSquare, ExcludeSquare, Prohibit, FrameCorners, Stack, DropHalf, ArrowClockwise, ArrowCounterClockwise, SelectionBackground, SelectionForeground, TextAlignLeft, TextAlignCenter, TextAlignRight, Cursor, ImageSquare, LineSegments, PaintBucket, TextB, TextItalic, ArrowsHorizontal, ArrowBendUpLeft, ArrowBendUpRight, ArrowRight, Circle, Copy, Crop, LineSegment, Minus, Plus, Rectangle, TextT, Trash, X, BezierCurve, Eyedropper } from "@phosphor-icons/react";

type CropBox = { left: number; top: number; width: number; height: number };
const original = { angle: 0, scale: 1, x: 0, y: 0 };
type Tool = Stroke | "Óvalo" | "Rectángulo";
type Scene = { groups?: number[][]; anchors?: Anchor[]; image?: typeof original; objects: Record<string, unknown>[]; crop: CropBox | null };
type Result = { src: string; width: number; height: number };

const ink = "#b32044";
const clear = "transparent";
const fonts = ["Arial", "Georgia", "Verdana", "Times New Roman", "Courier New"];
const tools = [
  ["Texto", TextT], ["Línea", LineSegment], ["Curva", BezierCurve], ["Flecha", ArrowRight], ["Doble flecha", ArrowsHorizontal],
  ["Óvalo", Circle], ["Rectángulo", Rectangle], ["Recortar", Crop],
] as const;

function setup(obj: FabricObject, anchors: Anchors) {
  if (obj instanceof Path) {
    obj.controls = strokeControls(obj, (end, p) => anchors.snap(obj.canvas as Canvas, p, obj, end));
    obj.set({ hasBorders: false, perPixelTargetFind: true });
  }
  if (obj instanceof IText) obj.hiddenTextareaContainer = document.querySelector<HTMLDialogElement>("dialog.drawing");
  obj.set({ cornerStyle: "circle", cornerColor: "#175cca", transparentCorners: false,
    borderColor: "#175cca", cornerSize: 11, touchCornerSize: 25 });
  return obj;
}

const palette = ["#b32044", "#ef4444", "#f97316", "#facc15", "#16a34a", "#0891b2", "#175cca", "#7c3aed", "#171923", "#ffffff"];

function NumberField({ label, value, min, max, onChange }: {
  label: string; value: number | undefined; min: number; max: number; onChange: (n: number) => void;
}) {
  return <input aria-label={label} title={label} type="number" min={min} max={max} step={min < 1 ? .5 : 1}
    placeholder={value === undefined ? "—" : undefined} defaultValue={value ?? ""}
    ref={el => { if (el && document.activeElement !== el) el.value = String(value ?? ""); }}
    onChange={e => {
      const n = e.target.valueAsNumber;
      if (n >= min && n <= max && n !== value) onChange(n);
    }}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
    onBlur={e => {
      if (e.target.value === "") {
        e.target.value = String(value ?? "");
        return;
      }
      const next = Math.min(max, Math.max(min, +e.target.value));
      e.target.value = String(next);
      if (value !== next) onChange(next);
    }} />;
}

function Menu({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return <>
    <button type="button" aria-label={label} title={label} popoverTarget={id}>{icon}</button>
    <div popover="auto" id={id} className="drawing-menu" onToggle={event => {
      const panel = event.currentTarget;
      if (!panel.matches(":popover-open")) return;
      const rect = panel.previousElementSibling!.getBoundingClientRect();
      panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, rect.left + (rect.width - panel.offsetWidth) / 2)) + "px";
      panel.style.top = Math.max(8, rect.top - panel.offsetHeight - 8) + "px";
    }} onClick={event => {
      if ((event.target as Element).closest("button")) event.currentTarget.hidePopover();
    }}>{children}</div>
  </>;
}

function ColorMenu({ value, apply }: { value: string; apply: (color: string) => void }) {
  return (
      <Menu label="Color" icon={<span className="drawing-swatch" style={{ background: String(value) }} />}>
      <div className="drawing-colors">
        {palette.map(hex => <button type="button" key={hex} aria-label={"Color " + hex} title={hex}
          aria-pressed={value === hex} onClick={() => apply(hex)}><span style={{ background: hex }} /></button>)}
        <input aria-label="Color personalizado" type="color" value={String(value)} onChange={e => apply(e.target.value)} />
      </div>
      {"EyeDropper" in window && <button type="button" title="Cuentagotas" aria-label="Cuentagotas" onClick={async () => {
        const Picker = Reflect.get(window, "EyeDropper") as new () => { open(): Promise<{ sRGBHex: string }> };
        const result = await new Picker().open().catch(() => null);
        if (result) apply(result.sRGBHex);
      }}><Eyedropper /></button>}
      </Menu>
  );
}

export default function FigureEditor({ src, close, save }: {
  src: string; close: () => void; save: (result: Result) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const element = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<Canvas | null>(null);
  const photo = useRef<FabricImage | null>(null);
  const groups = useRef(new FigureGroups());
  const anchors = useRef(new Anchors());
  const styles = useRef({ text: {}, stroke: {}, shape: {}, corners: {} });
  const [movingImage, setMovingImage] = useState(false);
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
  const draftRef = useRef<{ start: Point; path: Path | Rect | Ellipse; kind: Tool } | null>(null);
  const drawing = useRef<Tool | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const zoomRef = useRef(1);
  function mode(next: Tool | null) {
    const c = canvas.current!;
    c.discardActiveObject();
    if (draftRef.current) {
      c.remove(draftRef.current.path);
      draftRef.current = null;
    }
    anchors.current.clearHints();
    photo.current?.set({ selectable: false, evented: false });
    if (!trimming.current) c.getObjects().slice(1).forEach(item => item.set({ selectable: true, evented: true }));
    setMovingImage(false);
    c.selection = !next;
    c.skipTargetFind = !!next;
    c.defaultCursor = next ? "crosshair" : "default";
    drawing.current = next;
    setTool(next);
    c.requestRenderAll();
  }
  function movePhoto() {
    mode(null);
    if (movingImage) return;
    const c = canvas.current!;
    const img = photo.current!;
    c.getObjects().slice(1).forEach(item => item.set({ selectable: false, evented: false }));
    img.set({ selectable: true, evented: true });
    c.selection = false;
    c.setActiveObject(img);
    c.requestRenderAll();
    setMovingImage(true);
  }
  function transformImage(value: typeof original, remember = true) {
    const bg = photo.current!;
    const fitScale = value.angle % 180 ? Math.min(bg.width / bg.height, bg.height / bg.width) : 1;
    const scale = value.scale * fitScale;
    bg.set({ left: bg.width / 2 + value.x, top: bg.height / 2 + value.y, scaleX: scale, scaleY: scale, angle: value.angle });
    bg.setCoords();
    imageState.current = value;
    setImage(value);
    canvas.current!.requestRenderAll();
    if (remember) record();
  }

  function snapshot(): Scene {
    const c = canvas.current!;
    const items = c.getObjects().slice(1);
    return { image: imageState.current, groups: groups.current.save(items), anchors: anchors.current.save(items),
      objects: c.toObject().objects.slice(1), crop: crop.current };
  }
  function record() {
    anchors.current.sync();
    const stack = history.current.slice(0, index.current + 1);
    stack.push(snapshot());
    history.current = stack.slice(-50);
    index.current = history.current.length - 1;
    redraw();
  }
  function fit() {
    const c = canvas.current;
    const bg = photo.current;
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
    c.remove(...c.getObjects().slice(1));
    crop.current = scene.crop;
    transformImage({ ...original, ...scene.image }, false);
    objects.forEach(o => c.add(setup(o as FabricObject, anchors.current)));
    groups.current.restore(c.getObjects().slice(1), scene.groups);
    anchors.current.restore(c.getObjects().slice(1), scene.anchors);
    fit();
    redraw();
  }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const c = new Canvas(element.current!, { selection: true, targetFindTolerance: 6, preserveObjectStacking: true, enableRetinaScaling: true });
    canvas.current = c;
    const abort = new AbortController();
    el.addEventListener("wheel", e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      const areaEl = area.current!;
      const before = c.upperCanvasEl.getBoundingClientRect();
      const x = (e.clientX - before.left) / before.width;
      const y = (e.clientY - before.top) / before.height;
      const delta = Math.sign(e.deltaY) * Math.min(250, Math.abs(e.deltaY) * (e.deltaMode ? 32 : 1));
      zoomRef.current = Math.min(5, Math.max(.5, zoomRef.current * Math.exp(-delta * .002)));
      setZoom(zoomRef.current);
      fit();
      const after = c.upperCanvasEl.getBoundingClientRect();
      areaEl.scrollBy(after.left + x * after.width - e.clientX, after.top + y * after.height - e.clientY);
    }, { passive: false, capture: true, signal: abort.signal });
    // Select the whole group before Fabric chooses the drag target, including
    // on the first press after reopening the editor.
    function pickGroup(e: MouseEvent | TouchEvent) {
      if (!c.selection || e.shiftKey || ("touches" in e && e.touches.length > 1)) return;
      const { target } = c.findTarget(e);
      const members = target && groups.current.members(target);
      if (members) selectItems(c, members);
    }
    const capture = { capture: true, signal: abort.signal };
    c.upperCanvasEl.addEventListener("mousedown", pickGroup, capture);
    c.upperCanvasEl.addEventListener("touchstart", pickGroup, capture);
    function changed() {
      const current = c.getActiveObject();
      c.uniformScaling = !(current instanceof Rect || current instanceof Ellipse);
      if (current instanceof ActiveSelection) current.set({ lockScalingFlip: true, hasControls: false });
      if (photo.current?.selectable && current !== photo.current) {
        photo.current.set({ selectable: false, evented: false });
        c.getObjects().slice(1).forEach(item => item.set({ selectable: true, evented: true }));
        setMovingImage(false);
        c.selection = true;
      }
      select(current);
      if (current instanceof ActiveSelection) redraw();
    }
    c.on("selection:created", changed);
    c.on("selection:updated", changed);
    c.on("selection:cleared", changed);
    function sync(target: FabricObject) {
      if (target === photo.current) {
        const img = photo.current;
        const { angle } = imageState.current;
        const factor = angle % 180 ? Math.min(img.width / img.height, img.height / img.width) : 1;
        const scale = Math.max(.1, Math.min(4, img.scaleX / factor));
        transformImage({ angle, scale, x: img.left - img.width / 2, y: img.top - img.height / 2 }, false);
      }
      anchors.current.sync();
    }
    c.on("object:modified", ({ target }) => {
      if (target === trimming.current) return;
      sync(target);
      // Discarding a selection here would finalize the same transform again.
      if (target instanceof ActiveSelection) target.triggerLayout();
      record();
    });
    c.on("object:removed", ({ target }) => {
      groups.current.ungroup([target]);
      anchors.current.remove(target);
    });
    c.on("object:scaling", ({ target }) => sync(target));
    c.on("object:rotating", ({ target }) => sync(target));
    c.on("text:changed", () => anchors.current.sync());
    c.on("after:render", ({ ctx }) => anchors.current.draw(c, ctx));
    c.on("object:moving", ({ target }) => {
      const bg = photo.current!;
      const gap = 5 / c.getZoom();
      const box = crop.current ?? { left: 0, top: 0, width: bg.width, height: bg.height };
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      if (Math.abs(target.left - x) < gap) target.left = x;
      if (Math.abs(target.top - y) < gap) target.top = y;
      sync(target);
      area.current?.classList.toggle("aligned-x", target.left === x);
      area.current?.classList.toggle("aligned-y", target.top === y);
    });
    c.on("mouse:down", ({ scenePoint, e }) => {
      if (!drawing.current || draftRef.current || ("button" in e && e.button !== 0)) return;
      const box = crop.current ?? photo.current!;
      const width = Math.max(1, Math.round(Math.min(box.width, box.height) / 180));
      const style = { fill: clear, stroke: ink, strokeWidth: width, strokeUniform: true, strokeLineCap: "round" as const };
      const kind = drawing.current;
      const prefs = styles.current;
      const path = kind === "Óvalo" ? new Ellipse({ ...style, ...prefs.shape })
        : kind === "Rectángulo" ? new Rect({ ...style, ...prefs.shape, ...prefs.corners })
        : new Path(strokeData(kind, scenePoint, scenePoint, width), { ...style, ...prefs.stroke });
      const start = path instanceof Path ? anchors.current.snap(c, scenePoint, path, 0) : scenePoint;
      draftRef.current = { path, start, kind };
      c.add(path);
    });
    function preview(point: Point, shift: boolean) {
      const { path, kind, start } = draftRef.current!;
      if (path instanceof Path && kind !== "Óvalo" && kind !== "Rectángulo") {
        const end = anchors.current.snap(c, point, path, 1);
        updateStroke(path, strokeData(kind, start, end, path.strokeWidth));
        return start.distanceFrom(end);
      }
      const dx = point.x - start.x, dy = point.y - start.y;
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      const width = shift ? side : Math.abs(dx), height = shift ? side : Math.abs(dy);
      path.set({ left: start.x + (dx < 0 ? -width : width) / 2, top: start.y + (dy < 0 ? -height : height) / 2 });
      if (path instanceof Ellipse) path.set({ rx: width / 2, ry: height / 2 });
      else path.set({ width, height });
      path.setCoords();
      return Math.min(width, height);
    }
    c.on("mouse:move", ({ scenePoint, e }) => {
      if (draftRef.current) preview(scenePoint, e.shiftKey);
      else if (drawing.current && drawing.current !== "Rectángulo" && drawing.current !== "Óvalo")
        anchors.current.snap(c, scenePoint);
      else if (c.getActiveObject() instanceof Path) anchors.current.sync();
      else return;
      c.requestRenderAll();
    });
    c.on("mouse:up", ({ scenePoint, e }) => {
      const draft = draftRef.current;
      if (draft) {
        const length = preview(scenePoint, e.shiftKey);
        draftRef.current = null;
        if (length * c.getZoom() < 4) c.remove(draft.path);
        else {
          mode(null);
          c.setActiveObject(setup(draft.path, anchors.current));
          record();
        }
      }
      const selected = c.getActiveObjects();
      const expanded = groups.current.expand(selected);
      if (expanded.length > selected.length) selectItems(c, expanded);
      anchors.current.clearHints();
      c.requestRenderAll();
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
      photo.current = img;
      img.set({ lockRotation: true, lockScalingFlip: true, hasBorders: true });
      img.setControlsVisibility({ mtr: false, mt: false, mb: false, ml: false, mr: false });
      c.add(setup(img, anchors.current));
      if (data.scene) await restore(data.scene, c);
      for (const item of c.getObjects().slice(1)) rememberStyle(item);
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
    const kind = tool === "Óvalo" || tool === "Rectángulo" ? tool : strokes.find(name => name === tool);
    mode(kind && drawing.current !== kind ? kind : null);
    if (kind) return;
    const bg = photo.current!;
    const box = crop.current ?? { left: 0, top: 0, width: bg.width, height: bg.height };
    const size = Math.max(1, Math.min(box.width, box.height) / 18);
    const style = { left: box.left + box.width / 2, top: box.top + box.height / 2, fill: clear,
      stroke: ink, strokeWidth: size / 10, strokeUniform: true, strokeLineCap: "round" as const };
    let item: FabricObject;
    if (tool === "Texto") {
      item = new IText("Texto", { ...style, stroke: null, strokeWidth: 0, fill: ink, fontSize: size, fontFamily: fonts[0], ...styles.current.text });
    }
    else if (tool === "Recortar") {
      c.selection = false;
      item = trimming.current = new Rect({ ...style, width: box.width * .8, height: box.height * .8,
        stroke: "#ffffff", fill: "#77777733", lockRotation: true });
      item.setControlsVisibility({ mtr: false });
      c.getObjects().forEach(o => o.set({ selectable: false, evented: false }));
    } else return;
    c.add(setup(item, anchors.current));
    c.setActiveObject(item);
    if (item instanceof IText) { item.enterEditing(); item.selectAll(); }
    if (!trimming.current) record(); else redraw();
    c.requestRenderAll();
  }
  function rememberStyle(item: FabricObject) {
    const { opacity, fill, stroke, strokeWidth, strokeDashArray, strokeLineCap } = item;
    if (item instanceof IText) {
      const { fontSize, fontFamily, fontStyle, fontWeight, textAlign, backgroundColor } = item;
      styles.current.text = { opacity, fill, fontSize, fontFamily, fontStyle, fontWeight, textAlign, backgroundColor };
    } else if (item instanceof Path) {
      styles.current.stroke = { opacity, stroke, strokeWidth, strokeDashArray, strokeLineCap };
    } else if (item instanceof Rect || item instanceof Ellipse) {
      styles.current.shape = { opacity, stroke, strokeWidth, fill };
      if (item instanceof Rect) styles.current.corners = { rx: item.rx, ry: item.ry };
    }
  }
  function change(values: Record<string, unknown>) {
    if (!object) return;
    object.set(values);
    if (object instanceof Path && "strokeWidth" in values) resizeArrow(object);
    if (object instanceof IText) object.initDimensions();
    rememberStyle(object);
    object.setCoords();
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
      const width = Math.min(photo.current!.width, Math.round(b.left + b.width)) - left;
      const height = Math.min(photo.current!.height, Math.round(b.top + b.height)) - top;
      if (width < 1 || height < 1) return;
      crop.current = { left, top, width, height };
    }
    c.remove(rect);
    trimming.current = null;
    c.getObjects().slice(1).forEach(o => o.set({ selectable: true, evented: true }));
    c.selection = true;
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
    if (object === photo.current) return;
    const c = canvas.current!;
    const items = c.getActiveObjects();
    c.discardActiveObject();
    c.remove(...items);
    record();
  }
  function toggleGroup() {
    const items = canvas.current!.getActiveObjects();
    if (items.length < 2) return;
    if (groups.current.members(items[0]!)?.length === items.length) groups.current.ungroup(items);
    else groups.current.group(items);
    record();
  }
  function styleSelection(values: { color?: string; width?: number }) {
    const c = canvas.current!;
    const items = c.getActiveObjects();
    c.discardActiveObject();
    for (const item of items) {
      if (values.color) item.set(item instanceof IText ? "fill" : "stroke", values.color);
      if (values.width && !(item instanceof IText)) {
        const strokeWidth = values.width;
        item.set({ strokeWidth, strokeDashArray: item.strokeDashArray ? [strokeWidth * 3, strokeWidth * 2] : null });
        if (item instanceof Path) resizeArrow(item);
      }
      item.setCoords();
      rememberStyle(item);
    }
    record();
    selectItems(c, items);
  }
  async function duplicate() {
    const c = canvas.current;
    if (!c || !object || object === photo.current) return;
    const items = c.getActiveObjects();
    if (!items.length || items.includes(photo.current!)) return;
    // Clone in scene coordinates, then reconnect copied endpoints in a second pass.
    c.discardActiveObject();
    const copies = await Promise.all(items.map(item => item.clone()));
    if (canvas.current !== c || items.some(item => !c.contains(item))) return;
    const offset = 16 / c.getZoom();
    const mapping = new Map<FabricObject, FabricObject>();
    copies.forEach((copy, i) => {
      copy.set({ left: copy.left + offset, top: copy.top + offset });
      c.add(setup(copy, anchors.current));
      mapping.set(items[i]!, copy);
    });
    groups.current.duplicate(mapping);
    anchors.current.duplicate(mapping);
    selectItems(c, copies);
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
      const bg = photo.current!;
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
  const selection = object instanceof ActiveSelection ? object.getObjects() : [];
  const grouped = selection.length > 1 && groups.current.members(selection[0]!)?.length === selection.length;
  const strokesSelected = selection.filter(item => !(item instanceof IText));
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
        if (e.key.toLowerCase() === "g" && selection.length > 1) {
          e.preventDefault();
          if (e.shiftKey === grouped) toggleGroup();
        }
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
        <button type="button" aria-label="Seleccionar" title="Seleccionar" disabled={!available} aria-pressed={!tool && !movingImage} onClick={() => mode(null)}><Cursor /></button>
        <button type="button" aria-label="Mover imagen" title="Mover y escalar imagen" disabled={!available} aria-pressed={movingImage} onClick={movePhoto}><ImageSquare /></button>
        {tools.map(([label, Icon]) => <button type="button" key={label} disabled={!available}
          aria-pressed={tool === label} aria-label={label} title={label} onClick={() => add(label)}><Icon /></button>)}
      </>}
    <div className="figure-tools drawing-zoom">
      <button type="button" aria-label="Alejar" onClick={() => setZoom(Math.max(.5, zoom - .25))}><Minus /></button>
      <button type="button" onClick={() => setZoom(1)} title="Ajustar vista">{Math.round(zoom * 100)}%</button>
      <button type="button" aria-label="Acercar" onClick={() => setZoom(Math.min(5, zoom + .25))}><Plus /></button>
    </div>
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
    {available && (!object || movingImage) && !tool && <div className="figure-tools drawing-properties">
      <button type="button" aria-label="Girar a la izquierda" title="Girar a la izquierda" onClick={() => transformImage({ ...image, angle: (image.angle + 270) % 360 })}><ArrowCounterClockwise /></button>
      <button type="button" aria-label="Girar a la derecha" title="Girar a la derecha" onClick={() => transformImage({ ...image, angle: (image.angle + 90) % 360 })}><ArrowClockwise /></button>
      <label><ImageSquare /> Escala <NumberField label="Escala de imagen" value={Math.round(image.scale * 100)} min={10} max={400}
        onChange={scale => transformImage({ ...image, scale: scale / 100 })} />%</label>
      <button type="button" disabled={image.angle === 0 && image.scale === 1 && image.x === 0 && image.y === 0} onClick={() => transformImage(original)}>Restablecer</button>
    </div>}
    {tool && <div className="drawing-hint">{tool} · Pulsa y arrastra sobre el lienzo</div>}
    {object instanceof ActiveSelection && available && <div className="figure-tools drawing-properties">
      <span>{grouped ? "Grupo" : selection.length + " elementos"}</span>
      <button type="button" aria-label={grouped ? "Desagrupar" : "Agrupar"} title={grouped ? "Desagrupar (Ctrl+Shift+G)" : "Agrupar (Ctrl+G)"}
        onClick={toggleGroup}>{grouped ? <ExcludeSquare /> : <UniteSquare />}</button>
      <ColorMenu value={String(selection[0] instanceof IText ? selection[0].fill : selection[0]?.stroke)}
        apply={color => styleSelection({ color })} />
      {strokesSelected.length > 0 && <label>Grosor <NumberField label="Grosor" min={.5} max={100}
        value={strokesSelected.every(item => item.strokeWidth === strokesSelected[0]!.strokeWidth)
          ? +strokesSelected[0]!.strokeWidth.toFixed(2) : undefined} onChange={width => styleSelection({ width })} /></label>}
      <button type="button" title="Duplicar selección (Ctrl+D)" aria-label="Duplicar selección" onClick={() => void duplicate()}><Copy /></button>
      <button type="button" aria-label="Eliminar selección" title="Eliminar selección" onClick={remove}><Trash /></button>
    </div>}
    {object && !movingImage && !(object instanceof ActiveSelection) && !(object instanceof FabricImage) && available && <div className="figure-tools drawing-properties">
      <ColorMenu value={String(object[color])} apply={value => change({ [color]: value })} />
      {text ? <>
        <select aria-label="Fuente" value={text.fontFamily} onChange={e => change({ fontFamily: e.target.value })}>
          {fonts.map(f => <option key={f}>{f}</option>)}
        </select>
        <NumberField label="Tamaño de fuente" value={Math.round(text.fontSize)} min={1} max={600} onChange={fontSize => change({ fontSize })} />
        <button type="button" title="Negrita" aria-label="Negrita" aria-pressed={text.fontWeight === "bold"}
          onClick={() => change({ fontWeight: text.fontWeight === "bold" ? "normal" : "bold" })}><TextB /></button>
        <button type="button" title="Cursiva" aria-label="Cursiva" aria-pressed={text.fontStyle === "italic"}
          onClick={() => change({ fontStyle: text.fontStyle === "italic" ? "normal" : "italic" })}><TextItalic /></button>
        <Menu label="Alineación" icon={text.textAlign === "center" ? <TextAlignCenter /> : text.textAlign === "right" ? <TextAlignRight /> : <TextAlignLeft />}>
        {([["left", "Izquierda", TextAlignLeft], ["center", "Centro", TextAlignCenter], ["right", "Derecha", TextAlignRight]] as const).map(([align, label, Icon]) =>
          <button type="button" key={align} aria-label={label} title={label} aria-pressed={text.textAlign === align} onClick={() => change({ textAlign: align })}><Icon /></button>)}
        </Menu>
        <button type="button" aria-label="Fondo" title="Fondo" aria-pressed={!!text.backgroundColor} onClick={() => change({ backgroundColor: text.backgroundColor ? "" : "#ffffff" })}><PaintBucket /></button>
      </> : <>
        <label>Grosor <NumberField label="Grosor" value={+object.strokeWidth.toFixed(2)} min={.5} max={100}
          onChange={strokeWidth => change({ strokeWidth, strokeDashArray: object.strokeDashArray ? [strokeWidth * 3, strokeWidth * 2] : null })} /></label>
        {object instanceof Path ? <>
          {(["round", "butt"] as const).map(cap => {
            const label = cap === "round" ? "Extremos redondos" : "Extremos rectos";
            return <button key={cap} type="button" title={label} aria-label={label} aria-pressed={object.strokeLineCap === cap}
              onClick={() => change({ strokeLineCap: cap })}>
              <svg viewBox="0 0 24 24"><path d="M5 12H19" stroke="currentColor" strokeWidth={7} strokeLinecap={cap} /></svg>
            </button>;
          })}
          <button type="button" aria-label="Discontinua" title="Discontinua" aria-pressed={!!object.strokeDashArray} onClick={() =>
            change({ strokeDashArray: object.strokeDashArray ? null : [object.strokeWidth * 3, object.strokeWidth * 2] })}><LineSegments /></button>
        </> : <>
          <Menu label="Relleno" icon={<PaintBucket />}>
            <button type="button" aria-label="Sin relleno" title="Sin relleno" aria-pressed={object.fill === clear}
              onClick={() => change({ fill: clear })}><Prohibit /></button>
            <div className="drawing-colors">
              {palette.map(hex => <button type="button" key={hex} aria-label={"Relleno " + hex} title={hex}
                aria-pressed={object.fill === hex} onClick={() => change({ fill: hex })}><span style={{ background: hex }} /></button>)}
              <input aria-label="Color de relleno" type="color" value={String(object.fill === clear ? object.stroke : object.fill)}
                onChange={e => change({ fill: e.target.value })} />
            </div>
          </Menu>
          {object instanceof Rect && <Menu label="Esquinas" icon={<FrameCorners />}>
            <input aria-label="Radio de esquinas" type="range" min="0" max={Math.min(object.width, object.height) / 2}
              value={object.rx} onChange={e => change({ rx: +e.target.value, ry: +e.target.value })} />
          </Menu>}
        </>}
      </>}
      <Menu label="Transparencia" icon={<DropHalf />}>
      <input type="range" aria-label="Opacidad" title="Opacidad" min=".05" max="1" step=".05" value={object.opacity}
        onChange={e => change({ opacity: +e.target.value })} />
      <output>{Math.round(object.opacity * 100)}%</output>
      </Menu>
      <Menu label="Posición" icon={<Stack />}>
      <button type="button" aria-label="Al frente" title="Al frente" onClick={() => { canvas.current!.bringObjectToFront(object); record(); }}><SelectionForeground /></button>
      <button type="button" aria-label="Al fondo" title="Al fondo" onClick={() => { canvas.current!.moveObjectTo(object, 1); record(); }}><SelectionBackground /></button>
      </Menu>
      <button type="button" title="Duplicar elemento" aria-label="Duplicar elemento" onClick={() => void duplicate()}><Copy /></button>
      <button type="button" title="Eliminar elemento" aria-label="Eliminar elemento" onClick={remove}><Trash /></button>
    </div>}
  </dialog>;
}
