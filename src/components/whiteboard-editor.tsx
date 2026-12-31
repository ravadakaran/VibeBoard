"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type Konva from "konva";
import { ArrowUpRight, Circle, Diamond, Focus, Hand, List, Minus, MousePointer2, Pencil, Plus, Square, StickyNote, Trash2, X } from "lucide-react";
import { Button } from "@/components/button";
import { LivePresence } from "@/components/live-presence";
import { WhiteboardScene, itemBounds, itemName, type Camera } from "@/components/whiteboard-scene";
import { presenceColor } from "@/lib/realtime-protocol";
import { useWhiteboardRealtime } from "@/lib/use-board-realtime";
import { canvasColors, canvasMaxPoints, isNode, noteSize, shapeSize, stickyMaxText, type CanvasColor, type CanvasEdit, type CanvasElement, type Point } from "@/lib/whiteboard-model";

const tools = [
  { id: "select", name: "Select", key: "v", icon: MousePointer2 },
  { id: "pan", name: "Pan", key: "h", icon: Hand },
  { id: "sticky", name: "Sticky note", key: "n", icon: StickyNote },
  { id: "rectangle", name: "Rectangle", key: "r", icon: Square },
  { id: "ellipse", name: "Ellipse", key: "o", icon: Circle },
  { id: "diamond", name: "Diamond", key: "d", icon: Diamond },
  { id: "pen", name: "Freehand", key: "p", icon: Pencil },
  { id: "connector", name: "Connector", key: "c", icon: ArrowUpRight },
] as const;
type Tool = typeof tools[number]["id"];
type Stroke = Extract<CanvasElement, { kind: "stroke" }>;
type Gesture =
  | { kind: "pinch"; center: Point; distance: number; camera: Camera }
  | { kind: "pan"; pointer: number; start: Point; camera: Camera }
  | { kind: "move"; pointer: number; start: Point; item: CanvasElement & Point }
  | { kind: "draw"; pointer: number; stroke: Stroke }
  | { kind: "tap"; pointer: number; start: Point };

const limitZoom = (value: number) => Math.max(0.12, Math.min(4, value));
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const worldPoint = (point: Point, camera: Camera) => ({ x: (point.x - camera.x) / camera.zoom, y: (point.y - camera.y) / camera.zoom });
const roundPoint = ({ x, y }: Point) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });

function strokePreview({ x, y, color, points }: Stroke) {
  if (points.length < 4) return undefined;
  const stride = Math.ceil(points.length / 252) * 2;
  const sample: number[] = [];
  for (let index = 0; index < points.length - 2; index += stride) sample.push(points[index], points[index + 1]);
  return { x, y, color, points: [...sample, points.at(-2)!, points.at(-1)!] };
}

export function WhiteboardEditor({ workspaceId, whiteboardId, initialItems, initialGeneration }: {
  workspaceId: string;
  whiteboardId: string;
  initialItems: CanvasElement[];
  initialGeneration: number;
}) {
  const realtime = useWhiteboardRealtime(workspaceId, whiteboardId);
  const current = realtime.snapshot && realtime.snapshot.generation >= initialGeneration ? realtime.snapshot : null;
  return <CanvasEditor key={current?.generation ?? initialGeneration} items={current?.items ?? initialItems} realtime={realtime} current={!!current} />;
}

function CanvasEditor({ items, realtime, current }: {
  items: CanvasElement[];
  realtime: ReturnType<typeof useWhiteboardRealtime>;
  current: boolean;
}) {
  const { status, peers, sendCursor, sendEdit } = realtime;
  const viewport = useRef<HTMLDivElement>(null);
  const stage = useRef<Konva.Stage>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const space = useRef(false);
  const centered = useRef(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const view = useRef(camera);
  const [tool, setTool] = useState<Tool>("select");
  const [color, setColor] = useState<CanvasColor>("yellow");
  const [selected, setSelected] = useState<string>();
  const [from, setFrom] = useState<string>();
  const [draft, setDraft] = useState<Stroke>();
  const [moving, setMoving] = useState<(Point & { id: string })>();
  const [note, setNote] = useState<{ id: string; text: string }>();
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string>();
  const [showItems, setShowItems] = useState(false);
  const selection = items.find((item) => item.id === selected);
  const rendered = useMemo(() => moving ? items.map((item) => item.id === moving.id ? { ...item, x: moving.x, y: moving.y } : item) : items, [items, moving]);
  const live = status === "live" && current;

  function updateView(next: Camera) {
    view.current = next;
    setCamera(next);
  }

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
      if (!centered.current && width && height) {
        centered.current = true;
        updateView({ x: width / 2, y: height / 2, zoom: 1 });
      }
    });
    observer.observe(element);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const current = view.current;
      const world = worldPoint(point, current);
      const zoom = limitZoom(current.zoom * Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.035 : 0.0015)));
      updateView({ x: point.x - world.x * zoom, y: point.y - world.y * zoom, zoom });
      sendCursor(null);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", wheel);
    };
  }, [sendCursor]);

  async function commit(edit: CanvasEdit) {
    setError(undefined);
    setPending((value) => value + 1);
    try {
      const result = await sendEdit(edit);
      if (result.error) setError(result.error);
      return !result.error;
    } catch {
      setError("Could not confirm the edit.");
      return false;
    } finally {
      setPending((value) => value - 1);
    }
  }

  function chooseTool(next: Tool) {
    setTool(next);
    setFrom(undefined);
    setNote(undefined);
  }

  function editNote(item: Extract<CanvasElement, { kind: "sticky" }>) {
    setShowItems(false);
    setNote({ id: item.id, text: item.text });
  }

  function fitCanvas() {
    const bounds = items.flatMap((item) => {
      const box = itemBounds(item);
      return box ? [box] : [];
    });
    if (!bounds.length) {
      updateView({ x: size.width / 2, y: size.height / 2, zoom: 1 });
      return;
    }
    const left = Math.min(...bounds.map(({ x }) => x));
    const top = Math.min(...bounds.map(({ y }) => y));
    const right = Math.max(...bounds.map(({ x, width }) => x + width));
    const bottom = Math.max(...bounds.map(({ y, height }) => y + height));
    const zoom = limitZoom(Math.min(1.35, (size.width - 95) / Math.max(1, right - left), (size.height - 115) / Math.max(1, bottom - top)));
    updateView({ x: size.width / 2 - (left + right) * zoom / 2, y: size.height / 2 - (top + bottom) * zoom / 2, zoom });
  }

  function stepZoom(factor: number) {
    const point = { x: size.width / 2, y: size.height / 2 };
    const world = worldPoint(point, view.current);
    const zoom = limitZoom(view.current.zoom * factor);
    updateView({ x: point.x - world.x * zoom, y: point.y - world.y * zoom, zoom });
  }

  function getPoint(event: { clientX: number; clientY: number }) {
    const bounds = viewport.current?.getBoundingClientRect();
    return { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) };
  }

  function hit(point: Point) {
    const id = stage.current?.getIntersection(point)?.findAncestor(".whiteboard-item", true)?.id();
    return items.find((item) => item.id === id);
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.button !== 1) return;
    if (event.button === 1) event.preventDefault();
    const point = getPoint(event);
    pointers.current.set(event.pointerId, point);
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const [first, second] = pointers.current.values();
    if (second) {
      gesture.current = { kind: "pinch", center: midpoint(first, second), distance: Math.max(1, distance(first, second)), camera: view.current };
      setDraft(undefined);
      setMoving(undefined);
      sendCursor(null);
      return;
    }
    if (tool === "pan" || space.current || event.button === 1) {
      gesture.current = { kind: "pan", pointer: event.pointerId, start: point, camera: view.current };
    } else if (tool === "select") {
      const item = hit(point);
      setSelected(item?.id);
      if (item && item.kind !== "connector" && live) {
        gesture.current = { kind: "move", pointer: event.pointerId, start: worldPoint(point, view.current), item };
      } else if (!item) {
        gesture.current = { kind: "pan", pointer: event.pointerId, start: point, camera: view.current };
      }
    } else if (tool === "pen" && live) {
      const start = roundPoint(worldPoint(point, view.current));
      const stroke: Stroke = { id: crypto.randomUUID(), kind: "stroke", ...start, color, points: [0, 0] };
      gesture.current = { kind: "draw", pointer: event.pointerId, stroke };
      setDraft(stroke);
    } else {
      gesture.current = { kind: "tap", pointer: event.pointerId, start: point };
    }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const point = getPoint(event);
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, point);
    const current = gesture.current;
    if (current?.kind === "pinch") {
      const [a, b] = pointers.current.values();
      if (a && b) {
        const center = midpoint(a, b);
        const world = worldPoint(current.center, current.camera);
        const zoom = limitZoom(current.camera.zoom * distance(a, b) / current.distance);
        updateView({ x: center.x - world.x * zoom, y: center.y - world.y * zoom, zoom });
      }
      return;
    }
    if (current?.kind === "pan") {
      updateView({ ...current.camera, x: current.camera.x + point.x - current.start.x, y: current.camera.y + point.y - current.start.y });
      sendCursor(null);
      return;
    }
    const world = roundPoint(worldPoint(point, view.current));
    if (current?.kind === "move") {
      setMoving({ id: current.item.id, x: current.item.x + world.x - current.start.x, y: current.item.y + world.y - current.start.y });
    } else if (current?.kind === "draw" && current.stroke.points.length < canvasMaxPoints * 2) {
      const { points, x, y } = current.stroke;
      const next = { x: world.x - x, y: world.y - y };
      if (Math.hypot(next.x - points.at(-2)!, next.y - points.at(-1)!) * view.current.zoom >= 2) {
        current.stroke = { ...current.stroke, points: [...points, next.x, next.y] };
        setDraft(current.stroke);
      }
    }
    sendCursor({ ...world, stroke: current?.kind === "draw" ? strokePreview(current.stroke) : undefined });
  }

  async function putItem(point: Point) {
    if (!live) return;
    if (tool === "connector") {
      const target = hit(point);
      if (!isNode(target)) return;
      if (!from || from === target.id) { setFrom(target.id); return; }
      const id = crypto.randomUUID();
      if (await commit({ action: "add", element: { id, kind: "connector", color, from, to: target.id } })) {
        setFrom(undefined);
        setSelected(id);
        setTool("select");
      }
      return;
    }
    if (tool === "select" || tool === "pan" || tool === "pen") return;
    const size = tool === "sticky" ? noteSize : shapeSize;
    const world = worldPoint(point, view.current);
    const position = roundPoint({ x: world.x - size.width / 2, y: world.y - size.height / 2 });
    const id = crypto.randomUUID();
    const element: CanvasElement = tool === "sticky"
      ? { id, kind: "sticky", ...position, text: "", color }
      : { id, kind: "shape", ...position, color, shape: tool };
    if (await commit({ action: "add", element })) {
      setSelected(id);
      setTool("select");
      if (element.kind === "sticky") editNote(element);
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    pointers.current.delete(event.pointerId);
    if (event.pointerType !== "mouse" || cancelled) sendCursor(null);
    const current = gesture.current;
    if (current?.kind === "pinch") {
      const remaining = pointers.current.entries().next().value;
      gesture.current = remaining ? { kind: "pan", pointer: remaining[0], start: remaining[1], camera: view.current } : null;
      return;
    }
    if (!current || current.pointer !== event.pointerId) return;
    gesture.current = null;
    setDraft(undefined);
    setMoving(undefined);
    if (cancelled) return;
    const point = getPoint(event);
    if (event.pointerType === "mouse") sendCursor(roundPoint(worldPoint(point, view.current)));
    if (current.kind === "tap" && distance(point, current.start) < 10) void putItem(point);
    if (current.kind === "draw" && current.stroke.points.length >= 4) void commit({ action: "add", element: current.stroke });
    if (current.kind === "move") {
      const end = worldPoint(point, view.current);
      if (distance(end, current.start) * view.current.zoom >= 3) {
        const next = roundPoint({ x: current.item.x + end.x - current.start.x, y: current.item.y + end.y - current.start.y });
        setMoving({ id: current.item.id, ...next });
        void commit({ action: "move", id: current.item.id, ...next }).finally(() => {
          setMoving((preview) => preview?.id === current.item.id && preview.x === next.x && preview.y === next.y ? undefined : preview);
        });
      }
    }
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === " ") { event.preventDefault(); space.current = true; return; }
    if (key === "escape") { setSelected(undefined); chooseTool("select"); return; }
    if (key === "delete" || key === "backspace") {
      event.preventDefault();
      if (selection && live) void commit({ action: "delete", id: selection.id });
      return;
    }
    if (key === "enter") {
      event.preventDefault();
      if (tool === "select" && selection?.kind === "sticky") editNote(selection);
      else void putItem({ x: size.width / 2, y: size.height / 2 });
      return;
    }
    const shortcut = tools.find((entry) => entry.key === key);
    if (shortcut) { chooseTool(shortcut.id); return; }
    if (key === "+" || key === "=" || key === "-") { event.preventDefault(); stepZoom(key === "-" ? 0.8 : 1.25); }
    if (key === "0") fitCanvas();
    if (key.startsWith("arrow")) {
      event.preventDefault();
      const current = view.current;
      updateView({
        ...current,
        x: current.x + (key === "arrowleft" ? 50 : key === "arrowright" ? -50 : 0),
        y: current.y + (key === "arrowup" ? 50 : key === "arrowdown" ? -50 : 0),
      });
    }
  }

  const instruction = tool === "connector" ? (from ? "Select the destination note or shape." : "Select the first note or shape.")
    : !items.length && live ? "Choose a tool, then click or tap the canvas." : null;

  return (
    <section className="canvas-editor" aria-label="Collaborative whiteboard">
      <div className="canvas-topbar">
        <LivePresence status={status} peers={peers} />
        <button type="button" className="task-icon-button" onClick={() => setShowItems(!showItems)} aria-expanded={showItems} aria-label="Show whiteboard items" title="Whiteboard items"><List size={19} /></button>
      </div>
      <div
        ref={viewport}
        className="canvas-viewport"
        role="region"
        tabIndex={0}
        aria-label="Whiteboard canvas"
        aria-describedby="canvas-keys"
        data-tool={tool}
        style={{ backgroundSize: `${24 * camera.zoom}px ${24 * camera.zoom}px`, backgroundPosition: `${camera.x}px ${camera.y}px` }}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={(event) => finish(event, true)}
        onPointerLeave={() => sendCursor(null)}
        onDoubleClick={(event) => {
          const item = hit(getPoint(event));
          if (tool === "select" && item?.kind === "sticky") editNote(item);
        }}
        onKeyDown={keyDown}
        onKeyUp={(event) => { if (event.key === " ") space.current = false; }}
        onBlur={() => { space.current = false; sendCursor(null); }}
      >
        <p id="canvas-keys" className="sr-only">Use the toolbar to choose a tool. Arrow keys pan, plus and minus zoom, and zero fits items. Press Enter to place the selected shape or sticky note at the center.</p>
        {size.width > 0 && <WhiteboardScene stage={stage} size={size} camera={camera} elements={rendered} selected={selected} from={from} draft={draft}
          remoteStrokes={peers.flatMap(({ peerId, cursor }) => cursor?.stroke ? [{ peerId, stroke: cursor.stroke }] : [])} />}
        {instruction && <p className="canvas-instruction">{instruction}</p>}
        {peers.map(({ peerId, user, cursor }) => {
          if (!cursor) return null;
          const x = cursor.x * camera.zoom + camera.x, y = cursor.y * camera.zoom + camera.y;
          if (x < 0 || x >= size.width || y < 0 || y >= size.height) return null;
          return <div key={peerId} className="live-cursor canvas-live-cursor" data-live-cursor={user.name} data-edge={x > size.width - 130}
            style={{ left: x, top: y, color: presenceColor(user.id) }} aria-hidden="true">
            <MousePointer2 size={18} fill="currentColor" stroke="white" strokeWidth={1.4} /><span style={{ backgroundColor: presenceColor(user.id) }}>{user.name}</span>
          </div>;
        })}
      </div>
      <div className="canvas-tools" role="toolbar" aria-label="Whiteboard tools">
        {tools.map(({ id, name, key, icon: Icon }) => (
          <button key={id} type="button" aria-label={name} aria-pressed={id === tool} title={`${name} (${key.toUpperCase()})`}
            onClick={() => { chooseTool(id); viewport.current?.focus({ preventScroll: true }); }}><Icon size={19} /></button>
        ))}
      </div>
      <div className="canvas-controls">
        <div className="canvas-palette" aria-label="Item colors" role="group">
          {Object.entries(canvasColors).map(([id, sample]) => (
            <button key={id} type="button" aria-label={sample.label} title={sample.label} style={{ backgroundColor: sample.fill }}
              aria-pressed={(tool === "select" && selection ? selection.color : color) === id} onClick={() => {
                const next = id as CanvasColor;
                setColor(next);
                if (selection && tool === "select" && live) void commit({ action: "color", id: selection.id, color: next });
              }} />
          ))}
        </div>
        <div className="canvas-zoom" aria-label="Zoom controls" role="group">
          <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => stepZoom(0.8)}><Minus size={17} /></button>
          <output aria-label="Zoom level">{Math.round(camera.zoom * 100)}%</output>
          <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => stepZoom(1.25)}><Plus size={17} /></button>
          <button type="button" aria-label="Fit to content" title="Fit to content (0)" onClick={fitCanvas}><Focus size={17} /></button>
        </div>
      </div>
      {showItems && (
        <aside className="canvas-items" aria-label="Whiteboard items">
          <header><h2>Items <span>{items.length}</span></h2><button type="button" className="task-icon-button" aria-label="Hide whiteboard items" onClick={() => setShowItems(false)}><X size={16} /></button></header>
          {items.length ? <ul>{items.map((item) => <li key={item.id}>
            <button type="button" aria-pressed={selection?.id === item.id} onClick={() => {
              chooseTool("select");
              setSelected(item.id);
              const box = itemBounds(item);
              if (box) updateView({ x: size.width / 2 - (box.x + box.width / 2) * camera.zoom, y: size.height / 2 - (box.y + box.height / 2) * camera.zoom, zoom: camera.zoom });
            }}><i style={{ backgroundColor: canvasColors[item.color].stroke }} />{itemName(item)}</button>
          </li>)}</ul> : <p>No items yet.</p>}
        </aside>
      )}
      {selection && !note && (
        <div className="canvas-selection">
          <span>{itemName(selection)}</span>
          {selection.kind === "sticky" && <Button type="button" variant="secondary" disabled={!live} onClick={() => editNote(selection)}><Pencil size={15} /> Edit note</Button>}
          <button type="button" className="task-icon-button" aria-label="Delete selected item" title="Delete selected item" disabled={!live}
            onClick={() => void commit({ action: "delete", id: selection.id })}><Trash2 size={17} /></button>
        </div>
      )}
      {note && (
        <form className="canvas-note-editor form-stack" onSubmit={(event) => {
          event.preventDefault();
          void commit({ action: "text", id: note.id, text: note.text }).then((saved) => {
            if (saved) { setNote(undefined); viewport.current?.focus({ preventScroll: true }); }
          });
        }}>
          <label>Sticky note text<textarea autoFocus rows={4} maxLength={stickyMaxText} value={note.text} onChange={(event) => setNote({ ...note, text: event.target.value })} /></label>
          <div><Button type="button" variant="secondary" onClick={() => setNote(undefined)}>Cancel</Button><Button type="submit" disabled={!live || pending > 0}>Save note</Button></div>
        </form>
      )}
      {error && <p className="canvas-message form-error" role="alert">{error}</p>}
      {!error && pending > 0 && <p className="canvas-message" role="status">Saving…</p>}
      {!error && !live && status !== "connecting" && <p className="canvas-message" role="status">Editing resumes when the whiteboard reconnects.</p>}
    </section>
  );
}
