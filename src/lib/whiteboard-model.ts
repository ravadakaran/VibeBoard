import { z } from "zod";

export const canvasColors = {
  yellow: { label: "Lemon", fill: "#ffe79b", stroke: "#aa7200" },
  lilac: { label: "Lilac", fill: "#ded2ff", stroke: "#7552cb" },
  mint: { label: "Mint", fill: "#bce8d0", stroke: "#288263" },
  rose: { label: "Rose", fill: "#ffd1da", stroke: "#bb4568" },
  sky: { label: "Sky", fill: "#c8e3ff", stroke: "#3973b2" },
  ink: { label: "Ink", fill: "#e1dfea", stroke: "#302942" },
};

export const canvasMaxPoints = 2048;
export const stickyMaxText = 600;
const id = z.uuid();
const color = z.enum(["yellow", "lilac", "mint", "rose", "sky", "ink"]);
const coordinate = z.number().min(-10_000_000).max(10_000_000);
const position = { x: coordinate, y: coordinate };
const common = { id, color, ...position };

export const canvasStrokePreviewSchema = z.object({
  ...position, color,
  points: z.array(coordinate).min(4).max(256).refine((points) => points.length % 2 === 0),
});

export const canvasElementSchema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("sticky"), text: z.string().max(stickyMaxText) }),
  z.object({ ...common, kind: z.literal("shape"), shape: z.enum(["rectangle", "ellipse", "diamond"]) }),
  z.object({ ...common, kind: z.literal("stroke"), points: z.array(coordinate).min(4).max(canvasMaxPoints * 2).refine((points) => points.length % 2 === 0) }),
  z.object({ id, color, kind: z.literal("connector"), from: id, to: id }),
]);

export const canvasEditSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), element: canvasElementSchema }),
  z.object({ action: z.literal("move"), id, ...position }),
  z.object({ action: z.literal("text"), id, text: z.string().max(stickyMaxText) }),
  z.object({ action: z.literal("color"), id, color }),
  z.object({ action: z.literal("delete"), id }),
]);

export type CanvasElement = z.infer<typeof canvasElementSchema>;
export type CanvasEdit = z.infer<typeof canvasEditSchema>;
export type CanvasColor = keyof typeof canvasColors;
export type Point = { x: number; y: number };
export type CanvasStrokePreview = z.infer<typeof canvasStrokePreviewSchema>;

export const noteSize = { width: 190, height: 156 };
export const shapeSize = { width: 160, height: 112 };

export function isNode(element: CanvasElement | undefined): element is Extract<CanvasElement, { kind: "shape" | "sticky" }> {
  return element?.kind === "shape" || element?.kind === "sticky";
}
