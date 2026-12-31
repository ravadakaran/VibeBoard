import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { createEncoder, toUint8Array, writeVarString, writeVarUint } from "lib0/encoding";
import { Client } from "pg";
import { WebSocket, WebSocketServer } from "ws";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { z } from "zod";
import { findBoardMember, readLiveBoard, statusSchema } from "@/lib/boards";
import type { BoardMember, BoardSnapshot, BoardTask } from "@/lib/kanban";
import { frame, type CanvasCursor, type LiveCursor, type RoomKind } from "@/lib/realtime-protocol";
import { readRealtimeTicket, realtimeKey } from "@/lib/realtime-ticket";
import { canvasEditSchema, canvasStrokePreviewSchema } from "@/lib/whiteboard-model";
import { findWhiteboardMember, readLiveWhiteboard, saveCanvasEdit } from "@/lib/whiteboards";

const key = realtimeKey();
const databaseUrl = process.env.DATABASE_URL;
const appOrigin = new URL(process.env.AUTH_URL ?? "http://localhost:3000").origin;
const host = process.env.REALTIME_HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3010);
if (!key || !databaseUrl) throw new Error("Set DATABASE_URL and a REALTIME_SECRET of at least 32 characters.");

const cursorMessage = z.object({
  type: z.literal("cursor"),
  cursor: z.object({ column: statusSchema, x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable(),
});
const canvasCursorMessage = z.object({
  type: z.literal("cursor"),
  cursor: z.object({
    x: z.number().min(-10_000_000).max(10_000_000),
    y: z.number().min(-10_000_000).max(10_000_000),
    stroke: canvasStrokePreviewSchema.optional(),
  }).nullable(),
});
const canvasCommand = z.object({ type: z.literal("edit"), id: z.uuid(), edit: canvasEditSchema });
const helloMessage = z.object({ type: z.literal("hello"), ticket: z.string().min(1).max(2048) });

type Peer = {
  socket: WebSocket;
  id: number;
  user: BoardMember;
  cursor: LiveCursor | CanvasCursor | null;
  clock: number;
  lastMove: number;
  joined: boolean;
  queued: number;
  edits: Promise<void>;
};

type Room = {
  id: string;
  workspaceId: string;
  kind: RoomKind;
  key: string;
  doc: Y.Doc;
  awareness: Awareness;
  peers: Map<WebSocket, Peer>;
  nextPeer: number;
  dirty: boolean;
  refreshing?: Promise<void>;
  revision: number;
  generation: number;
};

const rooms = new Map<string, Room>();
let listening = false;
let stopping = false;
let listener: Client | undefined;

const http = createServer((request, response) => {
  if (request.url === "/health") {
    response.writeHead(listening ? 200 : 503, { "Content-Type": "text/plain" }).end(listening ? "ok" : "database listener unavailable");
    return;
  }
  response.writeHead(404).end();
});
const sockets = new WebSocketServer({ noServer: true, maxPayload: 96_000 });

function send(socket: WebSocket, type: number, payload: Uint8Array) {
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 2_000_000) {
    socket.terminate();
    return;
  }
  socket.send(Buffer.concat([Buffer.from([type]), payload]));
}

function broadcast(room: Room, type: number, payload: Uint8Array) {
  for (const { socket, joined } of room.peers.values()) {
    if (joined) send(socket, type, payload);
  }
}

function getRoom(id: string, workspaceId: string, kind: RoomKind) {
  const roomKey = `${kind}:${id}`;
  const current = rooms.get(roomKey);
  if (current) return current;
  const doc = new Y.Doc({ gc: true });
  const awareness = new Awareness(doc);
  awareness.setLocalState(null);
  const room: Room = { id, workspaceId, kind, key: roomKey, doc, awareness, peers: new Map(), nextPeer: 1, dirty: false, revision: -1, generation: -1 };
  doc.on("update", (update: Uint8Array) => broadcast(room, kind === "whiteboard" ? frame.whiteboard : frame.board, update));
  awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
    broadcast(room, frame.awareness, encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]));
  });
  rooms.set(roomKey, room);
  return room;
}

function publishPresence(room: Room, peers: Iterable<Peer>, leaving = false) {
  const updates = [...peers].filter((peer) => peer.joined);
  if (!updates.length) return;
  const encoder = createEncoder();
  writeVarUint(encoder, updates.length);
  for (const peer of updates) {
    writeVarUint(encoder, peer.id);
    writeVarUint(encoder, ++peer.clock);
    writeVarString(encoder, JSON.stringify(leaving ? null : { user: peer.user, cursor: peer.cursor }));
  }
  applyAwarenessUpdate(room.awareness, toUint8Array(encoder), room);
}

function dropPeer(room: Room, peer: Peer) {
  room.peers.delete(peer.socket);
  if (room.peers.size) {
    publishPresence(room, [peer], true);
    room.awareness.meta.delete(peer.id);
  } else {
    rooms.delete(room.key);
    room.awareness.destroy();
    room.doc.destroy();
  }
  peer.joined = false;
}

function writeSnapshot(room: Room, snapshot: BoardSnapshot) {
  const state = room.doc.getMap("board");
  if (state.get("revision") === snapshot.revision) return;
  const tasks = room.doc.getMap<BoardTask>("tasks");
  const order = snapshot.tasks.map((task) => task.id);
  const ids = new Set(order);
  room.doc.transact(() => {
    for (const id of tasks.keys()) {
      if (!ids.has(id)) tasks.delete(id);
    }
    for (const task of snapshot.tasks) {
      if (JSON.stringify(tasks.get(task.id)) !== JSON.stringify(task)) tasks.set(task.id, task);
    }
    if (JSON.stringify(state.get("order")) !== JSON.stringify(order)) state.set("order", order);
    if (JSON.stringify(state.get("members")) !== JSON.stringify(snapshot.members)) state.set("members", snapshot.members);
    if (state.get("generation") !== snapshot.generation) state.set("generation", snapshot.generation);
    state.set("revision", snapshot.revision);
  });
}

function refreshRoom(room: Room) {
  room.dirty = true;
  if (room.refreshing) return room.refreshing;
  room.refreshing = (async () => {
    while (room.dirty && rooms.get(room.key) === room) {
      room.dirty = false;
      const snapshot = room.kind === "whiteboard"
        ? await readLiveWhiteboard(room.id, room.workspaceId)
        : await readLiveBoard(room.id, room.workspaceId);
      if (rooms.get(room.key) !== room) return;
      const members = new Set(snapshot && ("members" in snapshot
        ? snapshot.members.map((member) => member.id)
        : snapshot.workspace.memberships.map((membership) => membership.userId)));
      for (const peer of [...room.peers.values()]) {
        if (!members.has(peer.user.id)) {
          dropPeer(room, peer);
          peer.socket.close(1008, "Board access ended");
        }
      }
      if (!snapshot || rooms.get(room.key) !== room || snapshot.revision === room.revision) continue;
      if ("members" in snapshot) writeSnapshot(room, snapshot);
      else {
        if (room.generation !== -1 && room.generation !== snapshot.generation) {
          // An older Yjs document cannot be merged into a restored canvas.
          for (const peer of [...room.peers.values()]) {
            dropPeer(room, peer);
            peer.socket.close(1012, "Whiteboard restored");
          }
          return;
        }
        room.doc.transact(() => {
          if (room.generation === -1) room.doc.getMap("canvas").set("generation", snapshot.generation);
          if (snapshot.document) Y.applyUpdate(room.doc, snapshot.document);
        });
      }
      room.generation = snapshot.generation;
      room.revision = snapshot.revision;
    }
  })().finally(() => { room.refreshing = undefined; });
  return room.refreshing;
}

function refreshInBackground(room: Room) {
  void refreshRoom(room).catch(() => console.error("Could not refresh a live board."));
}

function queueCanvasEdit(room: Room, peer: Peer, command: z.infer<typeof canvasCommand>) {
  const generation = room.generation;
  function reply(error?: string) {
    if (peer.socket.readyState === WebSocket.OPEN) peer.socket.send(JSON.stringify({ type: "ack", id: command.id, error }));
  }
  if (peer.queued >= 16) {
    reply("Too many edits are waiting to save. Try again.");
    return;
  }
  peer.queued++;
  peer.edits = peer.edits.then(async () => {
    try {
      if (!peer.joined || peer.socket.readyState !== WebSocket.OPEN) return;
      const result = await saveCanvasEdit({ boardId: room.id, workspaceId: room.workspaceId, userId: peer.user.id }, command.edit, generation);
      if (!result.error) await refreshRoom(room);
      reply(result.error);
    } catch {
      reply("Could not confirm the edit. Check the whiteboard before trying again.");
    } finally {
      peer.queued--;
    }
  });
}

sockets.on("connection", (socket) => {
  let room: Room | undefined;
  let peer: Peer | undefined;
  let authenticating = false;
  const handshake = setTimeout(() => socket.close(1008, "Ticket required"), 8000);
  const lifetime = setTimeout(() => socket.close(1012, "Reconnect"), 15 * 60_000);
  socket.on("error", () => socket.terminate());
  socket.on("close", () => {
    clearTimeout(handshake);
    clearTimeout(lifetime);
    if (room && peer && room.peers.has(socket)) dropPeer(room, peer);
  });
  socket.on("message", async (body, binary) => {
    let input: unknown;
    try {
      if (binary) throw new Error("Expected JSON.");
      input = JSON.parse(body.toString());
    } catch {
      socket.close(1003, "Invalid message");
      return;
    }

    if (peer?.joined && room) {
      if (room.kind === "whiteboard") {
        const command = canvasCommand.safeParse(input);
        if (command.success) {
          queueCanvasEdit(room, peer, command.data);
          return;
        }
      }
      const parsed = (room.kind === "whiteboard" ? canvasCursorMessage : cursorMessage).safeParse(input);
      if (!parsed.success) return;
      const { cursor } = parsed.data;
      const now = Date.now();
      if (cursor && now - peer.lastMove < 30) return;
      if (JSON.stringify(peer.cursor) === JSON.stringify(cursor)) return;
      peer.lastMove = now;
      peer.cursor = cursor;
      publishPresence(room, [peer]);
      return;
    }
    if (authenticating) return;
    authenticating = true;
    let access: { userId: string; workspaceId: string; boardId: string; kind: RoomKind };
    try {
      const { ticket } = helloMessage.parse(input);
      const claims = await readRealtimeTicket(key, ticket);
      access = { userId: claims.sub, workspaceId: claims.workspaceId, boardId: claims.boardId, kind: claims.kind };
    } catch {
      socket.close(1008, "Invalid ticket");
      return;
    }

    try {
      const user = await (access.kind === "whiteboard" ? findWhiteboardMember(access) : findBoardMember(access));
      if (!user) {
        socket.close(1008, "Board access denied");
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return;
      room = getRoom(access.boardId, access.workspaceId, access.kind);
      let id = room.nextPeer++;
      if (id === room.doc.clientID) id = room.nextPeer++;
      peer = { socket, id, user, cursor: null, clock: 0, lastMove: 0, joined: false, queued: 0, edits: Promise.resolve() };
      room.peers.set(socket, peer);
      await refreshRoom(room);
      if (socket.readyState !== WebSocket.OPEN || !room.peers.has(socket)) return;
      if (room.revision < 0) throw new Error("Board not loaded.");
      clearTimeout(handshake);
      send(socket, room.kind === "whiteboard" ? frame.whiteboard : frame.board, Y.encodeStateAsUpdate(room.doc));
      const activeIds = [...room.awareness.getStates().keys()];
      if (activeIds.length) send(socket, frame.awareness, encodeAwarenessUpdate(room.awareness, activeIds));
      peer.joined = true;
      publishPresence(room, [peer]);
    } catch {
      socket.close(1011, "Board temporarily unavailable");
    }
  });
});

http.on("upgrade", (request, socket, head) => {
  if (request.url !== "/ws" || request.headers.origin !== appOrigin) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit("connection", ws));
});

const awaitingPong = new WeakSet<WebSocket>();
sockets.on("connection", (socket) => socket.on("pong", () => awaitingPong.delete(socket)));
const heartbeat = setInterval(() => {
  for (const socket of sockets.clients) {
    if (socket.readyState !== WebSocket.OPEN) continue;
    if (awaitingPong.has(socket)) socket.terminate();
    else {
      awaitingPong.add(socket);
      socket.ping();
    }
  }
  for (const room of rooms.values()) {
    publishPresence(room, room.peers.values());
    // Also reconcile open rooms if a database notification was missed.
    refreshInBackground(room);
  }
}, 12_000);

async function listenForChanges() {
  let retry = 1000;
  while (!stopping) {
    const client = new Client({ connectionString: databaseUrl, keepAlive: true, connectionTimeoutMillis: 4000 });
    listener = client;
    const closed = new Promise<void>((resolve) => {
      client.on("error", () => resolve());
      client.once("end", () => resolve());
    });
    client.on("notification", ({ channel, payload }) => {
      if ((channel === "vibeboard_board" || channel === "vibeboard_whiteboard") && payload) {
        const room = rooms.get(`${channel === "vibeboard_board" ? "kanban" : "whiteboard"}:${payload}`);
        if (room) refreshInBackground(room);
      }
      if (channel === "vibeboard_membership") {
        for (const room of rooms.values()) if (room.workspaceId === payload) refreshInBackground(room);
      }
    });
    try {
      await client.connect();
      await client.query("LISTEN vibeboard_board");
      await client.query("LISTEN vibeboard_whiteboard");
      await client.query("LISTEN vibeboard_membership");
      listening = true;
      retry = 1000;
      for (const room of rooms.values()) refreshInBackground(room);
      await closed;
    } catch {
      console.error("Database listener unavailable. Retrying.");
    } finally {
      listening = false;
      await client.end().catch(() => undefined);
    }
    if (!stopping) {
      await delay(retry);
      retry = Math.min(retry * 2, 15_000);
    }
  }
}

function stop() {
  stopping = true;
  clearInterval(heartbeat);
  for (const socket of sockets.clients) socket.terminate();
  void listener?.end().catch(() => undefined);
  http.close(() => process.exit(0));
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
http.listen(port, host, () => console.log(`VibeBoard realtime listening on http://${host}:${port}`));
void listenForChanges();
