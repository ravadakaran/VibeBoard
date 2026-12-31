import type { Prisma } from "@prisma/client";
import * as Y from "yjs";
import { prisma } from "@/lib/db";
import { setHistoryContext } from "@/lib/history-context";
import { isNode, type CanvasEdit, type CanvasElement } from "@/lib/whiteboard-model";

type CanvasAccess = { workspaceId: string; boardId: string; userId: string };

function allowedCanvas({ workspaceId, boardId, userId }: CanvasAccess): Prisma.WhiteboardWhereInput {
  return { id: boardId, workspaceId, workspace: { memberships: { some: { userId } } } };
}

export function findWhiteboard(access: CanvasAccess) {
  return prisma.whiteboard.findFirst({
    where: allowedCanvas(access),
    select: { id: true, name: true, document: true, generation: true, workspace: { select: { name: true } } },
  });
}

export function whiteboardElements(document: Uint8Array | null) {
  if (!document) return [];
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, document);
    return [...doc.getMap<CanvasElement>("elements").values()];
  } finally {
    doc.destroy();
  }
}

export async function findWhiteboardMember({ workspaceId, boardId, userId }: CanvasAccess) {
  const membership = await prisma.membership.findFirst({
    where: { workspaceId, userId, workspace: { whiteboards: { some: { id: boardId } } } },
    select: { user: { select: { id: true, name: true, email: true } } },
  });
  const user = membership?.user;
  return user ? { id: user.id, name: user.name || user.email || "Workspace member" } : null;
}

export async function createWhiteboard(workspaceId: string, userId: string, name: string) {
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { workspaceId: true },
  });
  if (!membership) return null;
  return prisma.$transaction(async (transaction) => {
    await setHistoryContext(transaction, userId, "Whiteboard created");
    return transaction.whiteboard.create({ data: { workspaceId, name }, select: { id: true } });
  });
}

export function readLiveWhiteboard(boardId: string, workspaceId: string) {
  return prisma.$transaction((transaction) => transaction.whiteboard.findFirst({
    where: { id: boardId, workspaceId },
    select: {
      revision: true,
      generation: true,
      document: true,
      workspace: { select: { memberships: { select: { userId: true } } } },
    },
  }), { isolationLevel: "RepeatableRead" });
}

type EditResult = { error?: string };

function applyEdit(elements: Y.Map<CanvasElement>, edit: CanvasEdit): EditResult {
  if (edit.action === "add") {
    const element = edit.element;
    if (elements.has(element.id)) return {};
    if (elements.size >= 1000) return { error: "This whiteboard has reached its item limit." };
    if (element.kind === "connector" && (
      element.from === element.to || !isNode(elements.get(element.from)) || !isNode(elements.get(element.to))
    )) return { error: "Choose two different notes or shapes to connect." };
    elements.set(element.id, element);
    return {};
  }
  const item = elements.get(edit.id);
  if (edit.action === "delete") {
    if (!item) return {};
    elements.delete(item.id);
    for (const edge of elements.values()) {
      if (edge.kind === "connector" && (edge.from === item.id || edge.to === item.id)) elements.delete(edge.id);
    }
    return {};
  }
  if (!item) return { error: "This item was removed by a teammate." };
  if (edit.action === "color") {
    if (item.color !== edit.color) elements.set(item.id, { ...item, color: edit.color });
  } else if (edit.action === "text" && item.kind === "sticky") {
    if (item.text !== edit.text) elements.set(item.id, { ...item, text: edit.text });
  } else if (edit.action === "move" && item.kind !== "connector") {
    if (item.x !== edit.x || item.y !== edit.y) elements.set(item.id, { ...item, x: edit.x, y: edit.y });
  }
  return {};
}

export async function saveCanvasEdit(access: CanvasAccess, edit: CanvasEdit, generation: number): Promise<EditResult> {
  const where = allowedCanvas(access);
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await prisma.whiteboard.findFirst({ where, select: { document: true, revision: true, generation: true } });
    if (!current) return { error: "You no longer have access to this whiteboard." };
    if (current.generation !== generation) return { error: "The whiteboard was restored. Wait for it to reconnect before editing." };

    const doc = new Y.Doc();
    let changed = false;
    let outcome: EditResult = {};
    let snapshot: Uint8Array<ArrayBuffer>;
    try {
      if (current.document) Y.applyUpdate(doc, current.document);
      doc.on("update", () => { changed = true; });
      doc.transact(() => { outcome = applyEdit(doc.getMap<CanvasElement>("elements"), edit); });
      if (outcome.error || !changed) return outcome;
      snapshot = new Uint8Array(Y.encodeStateAsUpdate(doc));
      if (snapshot.byteLength > 1_250_000) return { error: "This whiteboard has reached its storage limit." };
    } finally {
      doc.destroy();
    }
    const result = await prisma.$transaction(async (transaction) => {
      const label = { add: "Item added", move: "Item moved", text: "Note edited", color: "Color changed", delete: "Item removed" }[edit.action];
      await setHistoryContext(transaction, access.userId, label);
      return transaction.whiteboard.updateMany({
        where: { ...where, revision: current.revision, generation },
        data: { document: snapshot, revision: { increment: 1 } },
      });
    });
    if (result.count) return {};
  }
  return { error: "Several changes arrived at once. Try this edit again." };
}
