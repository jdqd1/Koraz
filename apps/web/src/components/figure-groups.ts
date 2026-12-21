import { ActiveSelection, Canvas, FabricObject } from "fabric";

// Keep the canvas flat: grouping must not change layer order, object identity
// or the coordinate system used by the saved anchors.
export class FigureGroups {
  private groups: FabricObject[][] = [];

  save(items: FabricObject[]) {
    const indices = new Map(items.map((o, i) => [o, i]));
    return this.groups.map(group => group.map(item => indices.get(item)!));
  }

  restore(items: FabricObject[], groups: number[][] = []) {
    this.groups = groups.map(group => group.map(i => items[i]!));
  }

  members(item: FabricObject) {
    return this.groups.find(group => group.includes(item));
  }

  expand(items: FabricObject[]) {
    return [...new Set(items.flatMap(item => this.members(item) ?? [item]))];
  }

  ungroup(items: FabricObject[]) {
    this.groups = this.groups.filter(group => !group.some(item => items.includes(item)));
  }

  group(items: FabricObject[]) {
    this.ungroup(items);
    this.groups.push([...items]);
  }

  duplicate(copies: Map<FabricObject, FabricObject>) {
    for (const group of this.groups.slice()) {
      if (group.every(item => copies.has(item))) this.groups.push(group.map(item => copies.get(item)!));
    }
  }
}

export function selectItems(canvas: Canvas, items: FabricObject[]) {
  canvas.discardActiveObject();
  if (items.length === 1) canvas.setActiveObject(items[0]!);
  if (items.length > 1) {
    const ordered = canvas.getObjects().filter(item => items.includes(item));
    canvas.setActiveObject(new ActiveSelection(ordered, { canvas }));
  }
  canvas.requestRenderAll();
}
