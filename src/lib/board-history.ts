import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import * as Y from "yjs";
import { prisma } from "@/lib/db";
import { lockKanbanBoard, setHistoryContext } from "@/lib/history-context";
import { whiteboardElements } from "@/lib/whiteboards";
import type { BoardAccess } from "@/lib/boards";
import type { RoomKind } from "@/lib/realtime-protocol";

type HistoryAccess = BoardAccess & { kind: RoomKind };
type SavedTask = Omit<Prisma.TaskCreateManyInput, "boardId" | "workspaceId" | "createdAt" | "updatedAt" | "positionedAt" | "dueDate"> & {
  id: string;
  createdAt: string;
  updatedAt: string;
  positionedAt: string;
  dueDate: string | null;
};
type SavedComment = { taskId: string; authorId: string | null; body: string; createdAt: string; editedAt: string | null };
type KanbanContents = {
  tasks: SavedTask[];
  assignments: { taskId: string; userId: string }[];
  comments: SavedComment[];
};

const pageSize = 20;
const versionList = { revision: true, createdAt: true, label: true, author: true };

function accessFilter(access: HistoryAccess) {
  return { id: access.boardId, workspaceId: access.workspaceId, workspace: { memberships: { some: { userId: access.userId } } } };
}

async function historyTarget(access: HistoryAccess) {
  const query = {
    where: accessFilter(access),
    select: {
      revision: true,
      workspace: { select: { memberships: { where: { userId: access.userId }, select: { role: true } } } },
    },
  } as const;
  return access.kind === "kanban" ? prisma.board.findFirst(query) : prisma.whiteboard.findFirst(query);
}

export async function listHistory(access: HistoryAccess, before?: number) {
  const board = await historyTarget(access);
  if (!board) return null;
  const options = {
    select: versionList,
    orderBy: { revision: "desc" as const },
    take: pageSize + 1,
  };
  const revision = before === undefined ? undefined : { lt: before };
  const rows = access.kind === "kanban"
    ? await prisma.boardVersion.findMany({ ...options, where: { boardId: access.boardId, revision } })
    : await prisma.whiteboardVersion.findMany({ ...options, where: { whiteboardId: access.boardId, revision } });
  const versions = rows.slice(0, pageSize);
  return {
    versions,
    next: rows.length > pageSize ? versions.at(-1)!.revision : null,
    current: board.revision,
    canRestore: board.workspace.memberships[0]?.role === "OWNER",
  };
}

export async function previewVersion(access: HistoryAccess, revision: number) {
  if (!(await historyTarget(access))) return null;
  if (access.kind === "kanban") {
    const version = await prisma.boardVersion.findUnique({
      where: { boardId_revision: { boardId: access.boardId, revision } },
      select: { contents: true },
    });
    if (!version) return null;
    const { tasks, comments } = version.contents as unknown as KanbanContents;
    return {
      count: tasks.length, commentCount: comments.length,
      items: tasks.slice(0, 20).map((task) => ({ id: task.id, name: task.title, status: task.status })),
    };
  }
  const version = await prisma.whiteboardVersion.findUnique({
    where: { whiteboardId_revision: { whiteboardId: access.boardId, revision } },
    select: { document: true },
  });
  if (!version) return null;
  const elements = whiteboardElements(version.document);
  return {
    count: elements.length,
    items: elements.slice(0, 20).map((item) => ({
      id: item.id,
      name: item.kind === "sticky" ? item.text.trim().split("\n")[0].slice(0, 72) || "Empty sticky note"
        : item.kind === "shape" ? item.shape[0].toUpperCase() + item.shape.slice(1)
        : item.kind === "stroke" ? "Freehand stroke" : "Connector",
    })),
  };
}

type RestoreOutcome = "restored" | "missing" | "forbidden" | "changed" | "current";

const utc = (value: string) => new Date(`${value}Z`);

function restoreKanban(access: HistoryAccess, revision: number, expected: number): Promise<RestoreOutcome> {
  return prisma.$transaction(async (transaction) => {
    const board = await lockKanbanBoard(transaction, access);
    if (!board) return "missing";
    if (board.role !== "OWNER") return "forbidden";
    if (board.revision !== expected) return "changed";
    if (board.revision === revision) return "current";
    const version = await transaction.boardVersion.findUnique({
      where: { boardId_revision: { boardId: access.boardId, revision } },
      select: { contents: true },
    });
    if (!version) return "missing";
    const contents = version.contents as unknown as KanbanContents;

    await setHistoryContext(transaction, access.userId, `Restored version ${revision}`);
    await transaction.task.deleteMany({ where: { boardId: access.boardId } });
    await transaction.task.createMany({
      data: contents.tasks.map(({ dueDate, createdAt, updatedAt, positionedAt, ...task }) => ({
        ...task, boardId: access.boardId, workspaceId: access.workspaceId,
        dueDate: dueDate ? new Date(`${dueDate}T00:00:00Z`) : null,
        createdAt: utc(createdAt), updatedAt: utc(updatedAt), positionedAt: utc(positionedAt),
      })),
    });
    const memberships = await transaction.membership.findMany({ where: { workspaceId: access.workspaceId }, select: { userId: true } });
    const memberIds = new Set(memberships.map(({ userId }) => userId));
    await transaction.taskAssignee.createMany({
      data: contents.assignments.filter(({ userId }) => memberIds.has(userId)).map((item) => ({ ...item, workspaceId: access.workspaceId })),
    });
    const authors = await transaction.user.findMany({
      where: { id: { in: [...new Set(contents.comments.flatMap(({ authorId }) => authorId ? [authorId] : []))] } },
      select: { id: true },
    });
    const authorIds = new Set(authors.map(({ id }) => id));
    await transaction.taskComment.createMany({
      data: contents.comments.map(({ authorId, createdAt, editedAt, ...comment }) => ({
        ...comment, id: randomUUID(), authorId: authorId && authorIds.has(authorId) ? authorId : null,
        createdAt: utc(createdAt), editedAt: editedAt ? utc(editedAt) : null,
      })),
    });
    await transaction.board.update({
      where: { id: access.boardId },
      data: { generation: { increment: 1 }, revision: { increment: 1 } },
    });
    await transaction.$queryRaw`SELECT pg_notify('vibeboard_board', ${access.boardId})::text`;
    return "restored";
  }, { timeout: 20_000 });
}

function restoreWhiteboard(access: HistoryAccess, revision: number, expected: number): Promise<RestoreOutcome> {
  return prisma.$transaction(async (transaction) => {
    const where = accessFilter(access);
    const current = await transaction.whiteboard.findFirst({
      where,
      select: { revision: true, workspace: { select: { memberships: { where: { userId: access.userId }, select: { role: true } } } } },
    });
    if (!current) return "missing";
    if (current.workspace.memberships[0]?.role !== "OWNER") return "forbidden";
    if (current.revision !== expected) return "changed";
    if (current.revision === revision) return "current";
    const version = await transaction.whiteboardVersion.findUnique({
      where: { whiteboardId_revision: { whiteboardId: access.boardId, revision } },
      select: { document: true },
    });
    if (!version) return "missing";
    const elements = whiteboardElements(version.document);
    const doc = new Y.Doc();
    let document: Uint8Array<ArrayBuffer> | null = null;
    try {
      if (elements.length) {
        const map = doc.getMap("elements");
        doc.transact(() => { for (const item of elements) map.set(item.id, item); });
        document = new Uint8Array(Y.encodeStateAsUpdate(doc));
      }
    } finally { doc.destroy(); }

    await setHistoryContext(transaction, access.userId, `Restored version ${revision}`);
    const result = await transaction.whiteboard.updateMany({
      where: {
        ...where,
        revision: expected,
        workspace: { memberships: { some: { userId: access.userId, role: "OWNER" } } },
      },
      data: { document, generation: { increment: 1 }, revision: { increment: 1 } },
    });
    return result.count ? "restored" : "changed";
  });
}

export function restoreVersion(access: HistoryAccess, revision: number, expected: number) {
  return access.kind === "kanban" ? restoreKanban(access, revision, expected) : restoreWhiteboard(access, revision, expected);
}
