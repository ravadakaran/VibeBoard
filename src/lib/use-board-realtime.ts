"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyAwarenessUpdate, Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { BoardMember, BoardSnapshot, BoardTask } from "@/lib/kanban";
import { frame, type LiveCursor, type LivePeer, type LiveTeammate } from "@/lib/realtime-protocol";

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
    tasks: order.flatMap((id) => {
      const task = tasks.get(id);
      return task ? [task] : [];
    }),
    members: board.get("members") as BoardMember[],
  };
}

export function useBoardRealtime(workspaceId: string, boardId: string) {
  const [status, setStatus] = useState<Status>("connecting");
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null>(null);
  const [peers, setPeers] = useState<LivePeer[]>([]);
  const sendCursorRef = useRef<(cursor: LiveCursor | null) => void>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    let socket: WebSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let connectionTimeout: ReturnType<typeof setTimeout> | undefined;
    let cursorTimer: ReturnType<typeof setTimeout> | undefined;
    let pendingCursor: LiveCursor | null = null;
    let lastCursor = "null";
    let lastSent = 0;
    let attempt = 0;
    let connected = false;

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
          body: JSON.stringify({ workspaceId, boardId }),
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
          const states = [...awareness.getStates()] as [number, LiveTeammate][];
          setPeers(states.flatMap(([peerId, state]) => state.user.id === ticket.userId ? [] : [{ peerId, ...state }]));
        };
        awareness.on("change", updatePresence);
        connection.onopen = () => connection.send(JSON.stringify({ type: "hello", ticket: ticket.ticket }));
        connection.onmessage = ({ data }) => {
          if (controller.signal.aborted || !(data instanceof ArrayBuffer)) return;
          const packet = new Uint8Array(data);
          const body = packet.subarray(1);
          try {
            if (packet[0] === frame.board) {
              Y.applyUpdate(doc, body);
              const next = snapshotFrom(doc);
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
      socket?.close();
    };
  }, [workspaceId, boardId]);

  const sendCursor = useCallback((cursor: LiveCursor | null) => sendCursorRef.current?.(cursor), []);
  return { status, snapshot, peers, sendCursor };
}
