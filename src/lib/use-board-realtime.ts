"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyAwarenessUpdate, Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { BoardMember, BoardSnapshot, BoardTask } from "@/lib/kanban";
import { frame, type CanvasCursor, type LiveCursor, type LivePeer, type LiveTeammate, type RoomKind } from "@/lib/realtime-protocol";
import type { CanvasEdit, CanvasElement } from "@/lib/whiteboard-model";

type Status = "connecting" | "live" | "reconnecting" | "unavailable";
type Ticket = { url: string; ticket: string; userId: string };

function snapshotFrom(doc: Y.Doc): BoardSnapshot | null {
  const board = doc.getMap("board");
  const revision = board.get("revision") as number | undefined;
  if (revision === undefined) return null;
  const tasks = doc.getMap<BoardTask>("tasks");
  const order = board.get("order") as string[];
  return {
    revision,
    generation: (board.get("generation") as number | undefined) ?? 0,
    tasks: order.flatMap((id) => {
      const task = tasks.get(id);
      return task ? [task] : [];
    }),
    members: board.get("members") as BoardMember[],
  };
}

function canvasFrom(doc: Y.Doc) {
  const generation = doc.getMap("canvas").get("generation");
  return typeof generation === "number" ? { generation, items: [...doc.getMap<CanvasElement>("elements").values()] } : null;
}

type EditResult = { error?: string };

function useRealtimeRoom<Snapshot, Cursor>(
  workspaceId: string, boardId: string, kind: RoomKind, getSnapshot: (doc: Y.Doc) => Snapshot | null,
) {
  const [status, setStatus] = useState<Status>("connecting");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [peers, setPeers] = useState<LivePeer<Cursor>[]>([]);
  const sendCursorRef = useRef<(cursor: Cursor | null) => void>(undefined);
  const editRef = useRef<(edit: CanvasEdit) => Promise<EditResult>>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let socket: WebSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let connectionTimeout: ReturnType<typeof setTimeout> | undefined;
    let cursorTimer: ReturnType<typeof setTimeout> | undefined;
    let pendingCursor: Cursor | null = null;
    let lastCursor = "null";
    let lastSent = 0;
    let attempt = 0;
    let connected = false;
    const awaiting = new Map<string, { finish: (result: EditResult) => void; timer: ReturnType<typeof setTimeout> }>();
    function finishEdits(error: string) {
      for (const entry of awaiting.values()) {
        clearTimeout(entry.timer);
        entry.finish({ error });
      }
      awaiting.clear();
    }

    editRef.current = (edit) => {
      if (!connected || socket?.readyState !== WebSocket.OPEN) return Promise.resolve({ error: "Wait for the whiteboard to reconnect before editing." });
      const id = crypto.randomUUID();
      const connection = socket;
      return new Promise((finish) => {
        const timer = setTimeout(() => {
          awaiting.delete(id);
          finish({ error: "The edit timed out. Check the whiteboard before trying again." });
        }, 12_000);
        awaiting.set(id, { finish, timer });
        connection.send(JSON.stringify({ type: "edit", id, edit }));
      });
    };

    function clearCursorSend() {
      clearTimeout(cursorTimer);
      cursorTimer = undefined;
      pendingCursor = null;
      lastCursor = "null";
      lastSent = 0;
    }

    function flushCursor() {
      clearTimeout(cursorTimer);
      cursorTimer = undefined;
      if (!connected || socket?.readyState !== WebSocket.OPEN) return;
      const serialized = JSON.stringify(pendingCursor);
      if (serialized === lastCursor) return;
      socket.send(JSON.stringify({ type: "cursor", cursor: pendingCursor }));
      lastCursor = serialized;
      lastSent = Date.now();
    }

    sendCursorRef.current = (cursor) => {
      pendingCursor = cursor;
      const wait = 50 - (Date.now() - lastSent);
      if (!cursor || wait <= 0) flushCursor();
      else if (!cursorTimer) cursorTimer = setTimeout(flushCursor, wait);
    };

    function retry() {
      if (controller.signal.aborted) return;
      setStatus("reconnecting");
      const backoff = Math.min(750 * 2 ** attempt++, 15_000);
      reconnectTimer = setTimeout(connect, backoff + Math.random() * 250);
    }

    async function connect() {
      try {
        const response = await fetch("/api/realtime/ticket", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspaceId, boardId, kind }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
        });
        if ([401, 403, 503].includes(response.status)) {
          if (!controller.signal.aborted) setStatus("unavailable");
          return;
        }
        if (!response.ok) throw new Error("Ticket request failed.");
        const ticket: Ticket = await response.json();
        if (controller.signal.aborted) return;

        const connection = new WebSocket(ticket.url);
        const doc = new Y.Doc();
        const awareness = new Awareness(doc);
        awareness.setLocalState(null);
        connection.binaryType = "arraybuffer";
        socket = connection;
        connectionTimeout = setTimeout(() => connection.close(), 10_000);
        const updatePresence = () => {
          if (controller.signal.aborted) return;
          const states = [...awareness.getStates()] as [number, LiveTeammate<Cursor>][];
          setPeers(states.flatMap(([peerId, state]) => state.user.id === ticket.userId ? [] : [{ peerId, ...state }]));
        };
        awareness.on("change", updatePresence);
        connection.onopen = () => connection.send(JSON.stringify({ type: "hello", ticket: ticket.ticket }));
        connection.onmessage = ({ data }) => {
          if (controller.signal.aborted) return;
          if (typeof data === "string") {
            const ack = JSON.parse(data) as { type: string; id: string; error?: string };
            const entry = ack.type === "ack" && awaiting.get(ack.id);
            if (entry) {
              awaiting.delete(ack.id);
              clearTimeout(entry.timer);
              entry.finish({ error: ack.error });
            }
            return;
          }
          if (!(data instanceof ArrayBuffer)) return;
          const packet = new Uint8Array(data);
          const body = packet.subarray(1);
          try {
            if (packet[0] === (kind === "whiteboard" ? frame.whiteboard : frame.board)) {
              Y.applyUpdate(doc, body);
              const next = getSnapshot(doc);
              if (!next) return;
              clearTimeout(connectionTimeout);
              connected = true;
              attempt = 0;
              setSnapshot(next);
              setStatus("live");
            } else if (packet[0] === frame.awareness) {
              applyAwarenessUpdate(awareness, body, connection);
            }
          } catch {
            connection.close(1000, "Invalid live frame");
          }
        };
        connection.onclose = ({ code }) => {
          clearTimeout(connectionTimeout);
          clearCursorSend();
          connected = false;
          finishEdits("The connection closed before the edit was confirmed.");
          awareness.off("change", updatePresence);
          awareness.destroy();
          doc.destroy();
          if (controller.signal.aborted) return;
          setPeers([]);
          if (code === 1008) {
            setSnapshot(null);
            setStatus("unavailable");
          } else retry();
        };
      } catch {
        retry();
      }
    }

    function hideCursor() {
      if (document.hidden) sendCursorRef.current?.(null);
    }
    document.addEventListener("visibilitychange", hideCursor);
    void connect();
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", hideCursor);
      clearTimeout(reconnectTimer);
      clearTimeout(connectionTimeout);
      clearCursorSend();
      sendCursorRef.current = undefined;
      editRef.current = undefined;
      finishEdits("The whiteboard closed before the edit was confirmed.");
      socket?.close();
    };
  }, [workspaceId, boardId, kind, getSnapshot]);

  const sendCursor = useCallback((cursor: Cursor | null) => sendCursorRef.current?.(cursor), []);
  const sendEdit = useCallback((edit: CanvasEdit) =>
    editRef.current?.(edit) ?? Promise.resolve({ error: "Wait for the whiteboard to connect before editing." }), []);
  return { status, snapshot, peers, sendCursor, sendEdit };
}

export function useBoardRealtime(workspaceId: string, boardId: string) {
  return useRealtimeRoom<BoardSnapshot, LiveCursor>(workspaceId, boardId, "kanban", snapshotFrom);
}

export function useWhiteboardRealtime(workspaceId: string, whiteboardId: string) {
  return useRealtimeRoom<{ generation: number; items: CanvasElement[] }, CanvasCursor>(workspaceId, whiteboardId, "whiteboard", canvasFrom);
}
