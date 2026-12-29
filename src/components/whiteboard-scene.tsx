"use client";

import type Konva from "konva";
import { Arrow, Ellipse, Group, Layer, Line, Rect, Stage, Text } from "react-konva";
import type { RefObject } from "react";
import { canvasColors, isNode, noteSize, shapeSize, type CanvasElement, type CanvasStrokePreview, type Point } from "@/lib/whiteboard-model";

export type Camera = Point & { zoom: number };
type NodeElement = Extract<CanvasElement, { kind: "shape" | "sticky" }>;

function center(item: NodeElement) {
  const { width, height } = item.kind === "sticky" ? noteSize : shapeSize;
  return { x: item.x + width / 2, y: item.y + height / 2 };
}

function edge(item: NodeElement, target: Point) {
  const middle = center(item);
  const size = item.kind === "sticky" ? noteSize : shapeSize;
  const dx = target.x - middle.x;
  const dy = target.y - middle.y;
  const rx = Math.abs(dx) / (size.width / 2);
  const ry = Math.abs(dy) / (size.height / 2);
  const distance = item.kind === "shape" && item.shape === "ellipse" ? Math.hypot(rx, ry)
    : item.kind === "shape" && item.shape === "diamond" ? rx + ry : Math.max(rx, ry);
  const scale = distance ? 1 / distance : 0;
  return { x: middle.x + dx * scale, y: middle.y + dy * scale };
}

export function itemName(item: CanvasElement) {
  if (item.kind === "sticky") return item.text.trim().split("\n")[0].slice(0, 55) || "Empty sticky note";
  if (item.kind === "shape") return item.shape[0].toUpperCase() + item.shape.slice(1);
  return item.kind === "stroke" ? "Freehand stroke" : "Connector";
}

export function itemBounds(item: CanvasElement) {
  if (item.kind === "connector") return null;
  if (item.kind !== "stroke") return { x: item.x, y: item.y, ...(item.kind === "sticky" ? noteSize : shapeSize) };
  let left = 0, right = 0, top = 0, bottom = 0;
  for (let index = 0; index < item.points.length; index += 2) {
    left = Math.min(left, item.points[index]);
    right = Math.max(right, item.points[index]);
    top = Math.min(top, item.points[index + 1]);
    bottom = Math.max(bottom, item.points[index + 1]);
  }
  return { x: item.x + left, y: item.y + top, width: right - left, height: bottom - top };
}

function Item({ item, selected, byId }: { item: CanvasElement; selected: boolean; byId: Map<string, CanvasElement> }) {
  const colors = canvasColors[item.color];
  const selectionStroke = selected ? "#6748cc" : colors.stroke;
  const props = { id: item.id, name: "whiteboard-item" };
  if (item.kind === "connector") {
    const from = byId.get(item.from);
    const to = byId.get(item.to);
    if (!isNode(from) || !isNode(to)) return null;
    const start = edge(from, center(to));
    const end = edge(to, center(from));
    return (
      <Arrow {...props} points={[start.x, start.y, end.x, end.y]} stroke={selectionStroke} fill={selectionStroke}
        strokeWidth={selected ? 4 : 2.5} hitStrokeWidth={18} pointerLength={11} pointerWidth={10} lineCap="round" />
    );
  }
  if (item.kind === "stroke") {
    return (
      <Line {...props} x={item.x} y={item.y} points={item.points} stroke={selectionStroke}
        strokeWidth={selected ? 5 : 3.5} hitStrokeWidth={15} lineCap="round" lineJoin="round" />
    );
  }
  if (item.kind === "sticky") {
    return (
      <Group {...props} x={item.x} y={item.y}>
        <Rect {...noteSize} fill={colors.fill} cornerRadius={8} shadowColor="#211e37" shadowBlur={8}
          shadowOffsetY={3} shadowOpacity={0.16} stroke={selected ? selectionStroke : undefined} strokeWidth={2} />
        <Text x={14} y={14} width={noteSize.width - 28} height={noteSize.height - 27} text={item.text || "Empty note"}
          fontFamily="Manrope Variable, sans-serif" fontSize={17} lineHeight={1.35} wrap="word" ellipsis
          fill={item.text ? "#262138" : "#625976"} listening={false} />
      </Group>
    );
  }
  const { width, height } = shapeSize;
  const style = { fill: colors.fill, stroke: selectionStroke, strokeWidth: selected ? 4 : 2 };
  return (
    <Group {...props} x={item.x} y={item.y}>
      {item.shape === "rectangle" && <Rect width={width} height={height} cornerRadius={9} {...style} />}
      {item.shape === "ellipse" && <Ellipse x={width / 2} y={height / 2} radiusX={width / 2} radiusY={height / 2} {...style} />}
      {item.shape === "diamond" && <Line points={[width / 2, 0, width, height / 2, width / 2, height, 0, height / 2]} closed {...style} />}
    </Group>
  );
}

export function WhiteboardScene({ stage, size, camera, elements, selected, from, draft, remoteStrokes }: {
  stage: RefObject<Konva.Stage | null>;
  size: { width: number; height: number };
  camera: Camera;
  elements: CanvasElement[];
  selected?: string;
  from?: string;
  draft?: Extract<CanvasElement, { kind: "stroke" }>;
  remoteStrokes: { peerId: number; stroke: CanvasStrokePreview }[];
}) {
  const byId = new Map(elements.map((item) => [item.id, item]));
  const drawingOrder = [...elements.filter((item) => item.kind === "connector"), ...elements.filter((item) => item.kind !== "connector")];
  return (
    <Stage ref={stage} width={size.width} height={size.height}>
      <Layer>
        <Group x={camera.x} y={camera.y} scaleX={camera.zoom} scaleY={camera.zoom}>
          {drawingOrder.map((item) => <Item key={item.id} item={item} byId={byId} selected={selected === item.id || from === item.id} />)}
          {remoteStrokes.map(({ peerId, stroke }) => (
            <Line key={peerId} x={stroke.x} y={stroke.y} points={stroke.points} stroke={canvasColors[stroke.color].stroke}
              opacity={0.7} strokeWidth={3.5} lineCap="round" lineJoin="round" listening={false} />
          ))}
          {draft && <Line x={draft.x} y={draft.y} points={draft.points} stroke={canvasColors[draft.color].stroke}
            strokeWidth={3.5} lineCap="round" lineJoin="round" listening={false} />}
        </Group>
      </Layer>
    </Stage>
  );
}
