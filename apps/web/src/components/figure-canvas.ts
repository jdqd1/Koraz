import { Canvas, controlsUtils, FabricImage, type FabricObject, Path, Point, type Rect, type TPointerEvent, util } from "fabric";
import type { FigureGroups } from "./figure-groups";

export const board = { width: 1200, height: 900 };
export const center = new Point(board.width / 2, board.height / 2);
export type CropBox = { left: number; top: number; width: number; height: number };

// Drag selection is for annotations only. Reuse Fabric's hit list for the
// preview so the highlighted objects match the selection on release.
export class FigureCanvas extends Canvas {
  groups?: FigureGroups;

  protected override handleMultiSelection(event: TPointerEvent, target?: FabricObject) {
    if (target instanceof FabricImage || this.getActiveObject() instanceof FabricImage) return false;
    return super.handleMultiSelection(event, target);
  }

  override collectObjects(...args: Parameters<Canvas["collectObjects"]>) {
    return super.collectObjects(...args).filter(item => !(item instanceof FabricImage));
  }

  override _drawSelection(ctx: CanvasRenderingContext2D) {
    super._drawSelection(ctx);
    const { x, y, deltaX, deltaY } = this._groupSelector!;
    const items = this.collectObjects({
      left: Math.min(x, x + deltaX), top: Math.min(y, y + deltaY),
      width: Math.abs(deltaX), height: Math.abs(deltaY),
    });
    ctx.save();
    ctx.fillStyle = "#175cca38";
    ctx.strokeStyle = "#175cca99";
    ctx.lineJoin = ctx.lineCap = "round";
    for (const item of this.groups?.expand(items as FabricObject[]) ?? items) {
      ctx.save();
      ctx.transform(...this.viewportTransform);
      if (item instanceof Path) {
        ctx.transform(...item.calcTransformMatrix());
        ctx.translate(-item.pathOffset.x, -item.pathOffset.y);
        ctx.lineWidth = item.strokeWidth + 7 / this.getZoom();
        ctx.stroke(new Path2D(util.joinPath(item.path)));
      } else {
        ctx.beginPath();
        for (const p of item.getCoords()) ctx.lineTo(p.x, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1 / this.getZoom();
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

// Crop in original pixel coordinates, even after rotating or cropping again.
export function photoCrop(img: FabricImage, frame: Rect) {
  const matrix = img.calcTransformMatrix();
  const offset = frame.getCenterPoint().transform(util.invertTransform(matrix));
  const halfW = frame.width * frame.scaleX / img.scaleX / 2;
  const halfH = frame.height * frame.scaleY / img.scaleY / 2;
  const x = offset.x + img.width / 2, y = offset.y + img.height / 2;
  const left = Math.max(0, x - halfW), top = Math.max(0, y - halfH);
  const width = Math.min(img.width, x + halfW) - left;
  const height = Math.min(img.height, y + halfH) - top;
  if (width < 1 || height < 1) return;
  const pos = new Point(left + (width - img.width) / 2, top + (height - img.height) / 2).transform(matrix);
  return { left: pos.x, top: pos.y, width, height, cropX: img.cropX + left, cropY: img.cropY + top };
}

// Keep the initial transform fixed while the visible image shrinks. Each handle
// changes source pixels directly, so neither the board nor annotations move.
export function beginCrop(img: FabricImage) {
  const { left, top, width, height, cropX, cropY, controls, cornerStyle } = img;
  const matrix = img.calcTransformMatrix();
  const inverse = util.invertTransform(matrix);
  const handles = controlsUtils.createObjectDefaultControls();
  for (const [key, control] of Object.entries(handles)) {
    if (key === "mtr") continue;
    control.actionName = "crop";
    control.actionHandler = (_, __, x, y) => {
      const point = new Point(x, y).transform(inverse);
      let l = img.cropX - cropX, t = img.cropY - cropY;
      let r = l + img.width, b = t + img.height;
      const px = point.x + width / 2, py = point.y + height / 2;
      if (control.x < 0) l = Math.max(0, Math.min(r - 1, px));
      if (control.x > 0) r = Math.min(width, Math.max(l + 1, px));
      if (control.y < 0) t = Math.max(0, Math.min(b - 1, py));
      if (control.y > 0) b = Math.min(height, Math.max(t + 1, py));
      const pos = new Point((l + r - width) / 2, (t + b - height) / 2).transform(matrix);
      img.set({ left: pos.x, top: pos.y, cropX: cropX + l, cropY: cropY + t, width: r - l, height: b - t });
      img.setCoords();
      return true;
    };
  }
  img.controls = handles;
  img.setControlsVisibility({ mtr: false, mt: true, mb: true, ml: true, mr: true });
  img.set({ lockMovementX: true, lockMovementY: true, cornerStyle: "rect" });
  img.setCoords();
  return (apply: boolean) => {
    if (!apply) img.set({ left, top, width, height, cropX, cropY });
    img.controls = controls;
    img.setControlsVisibility({ mtr: true, mt: false, mb: false, ml: false, mr: false });
    img.set({ lockMovementX: false, lockMovementY: false, cornerStyle });
    img.setCoords();
  };
}
