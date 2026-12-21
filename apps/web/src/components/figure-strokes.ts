import { Path, Point, controlsUtils, type TSimplePathData } from "fabric";

export const strokes = ["Línea", "Flecha", "Doble flecha", "Curva"] as const;
export type Stroke = typeof strokes[number];

function tip(a: Point, b: Point, width: number): TSimplePathData {
  const delta = b.subtract(a);
  const length = Math.hypot(delta.x, delta.y);
  const vector = delta.scalarMultiply(Math.min(.32, Math.max(10, width * 4) / (length || 1)));
  const base = b.subtract(vector);
  const side = new Point(-vector.y, vector.x).scalarMultiply(.55);
  return [["M", base.x + side.x, base.y + side.y], ["L", b.x, b.y], ["L", base.x - side.x, base.y - side.y]];
}

export function strokeData(tool: Stroke, a: Point, b: Point, width: number): TSimplePathData {
  const data: TSimplePathData = [["M", a.x, a.y]];
  if (tool === "Curva") {
    const delta = b.subtract(a);
    const bend = new Point(delta.y, -delta.x).scalarMultiply(.25);
    const p = a.add(delta.scalarMultiply(1/3)).add(bend);
    const q = b.subtract(delta.scalarMultiply(1/3)).add(bend);
    data.push(["C", p.x, p.y, q.x, q.y, b.x, b.y]);
  } else {
    data.push(["L", b.x, b.y]);
    if (tool !== "Línea") data.push(...tip(a, b, width));
    if (tool === "Doble flecha") data.push(...tip(b, a, width));
  }
  return data;
}

export function updateStroke(path: Path, data: TSimplePathData) {
  path.set({ path: data, dirty: true });
  path.setBoundingBox(true);
  // Stroke data is in scene coordinates even when Fabric is dragging a selection.
  if (path.group) path.setXY(path.pathOffset, "center", "center");
  path.setCoords();
}

// Work in scene coordinates so a changed bounding box never moves the other end.
// This also handles rotated or resized strokes from earlier compositions.
function scenePoint(path: Path, x: number, y: number) {
  return new Point(x, y).subtract(path.pathOffset).transform(path.calcTransformMatrix());
}

function rebuildLine(path: Path, a: Point, b: Point) {
  const tool = path.path.length === 8 ? "Doble flecha" : path.path.length === 5 ? "Flecha" : "Línea";
  return strokeData(tool, a, b, path.strokeWidth);
}

export function resizeArrow(path: Path) {
  const [start, end] = path.path;
  if (start?.[0] !== "M" || end?.[0] !== "L" || path.path.length < 5) return;
  const data = rebuildLine(path, scenePoint(path, start[1], start[2]), scenePoint(path, end[1], end[2]));
  path.set({ angle: 0, scaleX: 1, scaleY: 1, flipX: false, flipY: false });
  updateStroke(path, data);
}

export function ends(path: Path) {
  const [a, b] = path.path;
  if (a?.[0] !== "M" || !b) return [];
  return [scenePoint(path, a[1], a[2]), scenePoint(path, Number(b.at(-2)), Number(b.at(-1)))];
}

export function editPoint(path: Path, key: string, point: Point) {
  const [first, last] = path.path;
  if (first?.[0] !== "M" || !last || !["L", "Q", "C"].includes(last[0])) return false;
  const a = key === "start" ? point : scenePoint(path, first[1], first[2]);
  const b = key === "end" ? point : scenePoint(path, Number(last.at(-2)), Number(last.at(-1)));
  let data: TSimplePathData;
  if (last[0] === "C" || last[0] === "Q") {
    const p = key.endsWith("CP_1") ? point : scenePoint(path, last[1], last[2]);
    data = [["M", a.x, a.y]];
    if (last[0] === "C") {
      const q = key.endsWith("CP_2") ? point : scenePoint(path, last[3], last[4]);
      data.push(["C", p.x, p.y, q.x, q.y, b.x, b.y]);
    } else data.push(["Q", p.x, p.y, b.x, b.y]);
  } else data = rebuildLine(path, a, b);
  path.set({ angle: 0, scaleX: 1, scaleY: 1, flipX: false, flipY: false });
  updateStroke(path, data);
  return true;
}

export function strokeControls(path: Path, snap: (end: 0 | 1, point: Point, origin?: Point) => Point) {
  const controls = controlsUtils.createPathControls(path, {
    cursorStyle: "crosshair",
    controlPointStyle: { controlFill: "#ffffff", controlStroke: "#175cca", connectionDashArray: [4, 3] },
  });
  for (const [key, control] of Object.entries(controls)) {
    // The remaining subpaths are the wings of an arrow, not independent anchors.
    if (!/^c_[01]_/.test(key)) { delete controls[key]; continue; }
    control.actionHandler = (event, __, x, y) => {
      const point = new Point(x, y);
      if (key.includes("_CP_")) return editPoint(path, key, point);
      const end = key === "c_0_M" ? 0 : 1;
      const other = event.shiftKey ? ends(path)[1 - end] : undefined;
      return editPoint(path, end ? "end" : "start", snap(end, point, other));
    };
  }
  return { ...controls, mtr: controlsUtils.createObjectDefaultControls().mtr };
}
