import { Canvas, FabricObject, IText, Path, Point } from "fabric";
import { editPoint, ends } from "./figure-strokes";

export type Anchor = { line: number; end: 0 | 1; target: number; point: number };
type Link = { line: Path; end: 0 | 1; target: Path | IText; point: number };

// The center and four equally spaced stops per side are local to the text box.
function points(target: Path | IText) {
  if (target instanceof Path) return ends(target);
  const w = target.width / 2, h = target.height / 2;
  const stops = [new Point(0, 0)];
  for (let i = 0; i < 4; i++) {
    const t = i / 2 - 1;
    stops.push(new Point(w*t, -h), new Point(w, h*t), new Point(-w*t, h), new Point(-w, -h*t));
  }
  return stops.map(p => p.transform(target.calcTransformMatrix()));
}

export class Anchors {
  private links: Link[] = [];
  private hints: Point[] = [];
  private hit?: Point;

  save(objects: FabricObject[]): Anchor[] {
    return this.links.map(({ line, end, target, point }) =>
      ({ line: objects.indexOf(line), end, target: objects.indexOf(target), point }))
      .filter(a => a.line >= 0 && a.target >= 0);
  }

  restore(objects: FabricObject[], anchors: Anchor[] = []) {
    this.links = [];
    for (const a of anchors) {
      const line = objects[a.line], target = objects[a.target];
      if (line instanceof Path && (target instanceof IText || target instanceof Path) &&
          points(target)[a.point] && !this.dependsOn(target, line)) {
        this.unlink(line, a.end);
        this.links.push({ line, end: a.end, target, point: a.point });
      }
    }
    this.sync();
  }

  private dependsOn(target: FabricObject, line: Path, seen = new Set<FabricObject>()): boolean {
    if (target === line) return true;
    if (seen.has(target)) return false;
    seen.add(target);
    return this.links.some(l => l.line === target && this.dependsOn(l.target, line, seen));
  }

  private unlink(line: Path, end: number) {
    this.links = this.links.filter(l => l.line !== line || l.end !== end);
  }

  duplicate(copies: Map<FabricObject, FabricObject>) {
    for (const link of this.links.slice()) {
      const line = copies.get(link.line);
      const target = copies.get(link.target) ?? link.target;
      if (line instanceof Path && (target instanceof Path || target instanceof IText))
        this.links.push({ ...link, line, target });
    }
    this.sync();
  }

  remove(obj: FabricObject) {
    this.links = this.links.filter(l => l.line !== obj && l.target !== obj);
  }

  clearHints() {
    this.hints = [];
    this.hit = undefined;
  }

  snap(c: Canvas, cursor: Point, line?: Path, end: 0 | 1 = 0, origin?: Point) {
    // A nearby anchor must not pull a Shift-constrained endpoint off its axis.
    const axis = origin && (Math.abs(cursor.x - origin.x) >= Math.abs(cursor.y - origin.y) ? "y" : "x");
    if (axis && origin) {
      cursor = cursor.clone();
      cursor[axis] = origin[axis];
    }
    this.clearHints();
    if (line) this.unlink(line, end);
    let best = 12;
    let match: Link | undefined;
    for (const target of c.getObjects()) {
      if (!(target instanceof Path || target instanceof IText) || target === line) continue;
      const stops = points(target);
      const distances = stops.map(p => cursor.distanceFrom(p) * c.getZoom());
      if (Math.min(...distances) > 45 || (line && this.dependsOn(target, line))) continue;
      // Keep saved indices stable. Hide quarter stops, then midpoints on short sides.
      const visible = (index: number) => {
        if (!(target instanceof IText) || index <= 4) return true;
        const side = (index - 1) % 4;
        const length = stops[side + 1]!.distanceFrom(stops[(side + 1) % 4 + 1]!) * c.getZoom();
        return length >= (index >= 9 && index <= 12 ? 36 : 72);
      };
      this.hints.push(...stops.filter((_, i) => visible(i)));
      for (const [point, distance] of distances.entries()) {
        if (!visible(point) || distance > best) continue;
        if (axis && Math.abs(stops[point]![axis] - cursor[axis]) > .001) continue;
        best = distance;
        this.hit = stops[point];
        if (line) match = { line, end, target, point };
      }
    }
    if (match) this.links.push(match);
    return this.hit ?? cursor;
  }

  draw(c: Canvas, ctx: CanvasRenderingContext2D) {
    if (!this.hints.length) return;
    ctx.save();
    ctx.strokeStyle = "#175cca";
    ctx.lineWidth = 1.5;
    for (const stop of this.hints) {
      const p = stop.transform(c.viewportTransform);
      ctx.fillStyle = stop === this.hit ? "#175cca" : "#fff";
      ctx.beginPath();
      ctx.arc(p.x, p.y, stop === this.hit ? 6 : 3, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  sync() {
    // Resolve chains from the target outwards, regardless of layer order.
    const done = new Set<Path>();
    const visit = (line: Path) => {
      if (done.has(line)) return;
      done.add(line);
      for (const link of this.links) {
        if (link.line !== line) continue;
        if (link.target instanceof Path) visit(link.target);
        const point = points(link.target)[link.point];
        const current = ends(line)[link.end];
        if (point && current && current.distanceFrom(point) > .001)
          editPoint(line, link.end ? "end" : "start", point);
      }
    };
    this.links.forEach(l => visit(l.line));
  }
}
