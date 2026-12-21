import { z } from "zod";

const coord = z.number().min(-100000).max(100000);
const size = z.number().nonnegative().max(20000);
const color = z.string().regex(/^(?:#[0-9a-f]{6}|transparent|)$/i);
const shape = z.object({
  left: coord, top: coord, width: size, height: size,
  scaleX: coord.positive(), scaleY: coord.positive(), angle: coord,
  flipX: z.boolean(), flipY: z.boolean(), opacity: z.number().min(0).max(1),
  fill: color, backgroundColor: color, stroke: color.nullable(), strokeWidth: size,
  strokeLineCap: z.enum(["round", "butt"]), strokeUniform: z.boolean(),
  strokeDashArray: z.array(size).max(8).nullable(),
});

// Persist only the primitives the editor can create. Never revive remote images,
// arbitrary Fabric classes, filters or nested objects from a submitted scene.
const drawing = z.discriminatedUnion("type", [
  shape.extend({ type: z.literal("Rect"), rx: size, ry: size }),
  shape.extend({ type: z.literal("Ellipse"), rx: size, ry: size }),
  shape.extend({ type: z.literal("Path"), path: z.array(z.union([
    z.tuple([z.enum(["M", "L"]), coord, coord]),
    z.tuple([z.literal("C"), coord, coord, coord, coord, coord, coord]),
    z.tuple([z.literal("Q"), coord, coord, coord, coord]),
  ])).min(2).max(16) }),
  shape.extend({
    type: z.enum(["IText", "Textbox"]), text: z.string().max(4000),
    fontSize: size.positive().max(600),
    fontFamily: z.enum(["Arial", "Verdana", "Georgia", "Courier New", "Times New Roman"]),
    fontStyle: z.enum(["italic", "normal"]), fontWeight: z.enum(["bold", "normal"]),
    textAlign: z.enum(["left", "center", "right"]),
  }),
]);

export const composition = z.object({
  base: z.string().startsWith("/api/guide-images/").refine(s => z.uuid().safeParse(s.slice("/api/guide-images/".length)).success),
  scene: z.object({
    version: z.literal(2).optional(),
    image: z.object({
      angle: z.number().min(0).lt(360), scale: z.number().positive().max(1200),
      x: coord.optional(), y: coord.optional(), locked: z.boolean().optional(),
    }).optional(),
    crop: z.object({ left: size, top: size, width: size.positive(), height: size.positive() }).nullable(),
    anchors: z.array(z.object({
      line: z.number().int().min(0).max(299), end: z.union([z.literal(0), z.literal(1)]),
      target: z.number().int().min(0).max(299), point: z.number().int().min(0).max(16),
    })).max(600).optional(),
    groups: z.array(z.array(z.number().int().min(0).max(299)).min(2).max(300)).max(150).optional(),
    objects: z.array(drawing).max(300),
  }).refine(({ objects, groups }) => {
    const members = groups?.flat() ?? [];
    return members.every(i => i < objects.length) && new Set(members).size === members.length;
  }, "Invalid figure group"),
});
export const editedImage = composition.extend({
  image: z.string().startsWith("data:image/webp;base64,").max(11200000),
});
