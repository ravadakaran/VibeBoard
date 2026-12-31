import type { Prisma, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { lockKanbanBoard, setHistoryContext } from "@/lib/history-context";
import { taskLimits, type BoardSnapshot } from "@/lib/kanban";

export const statusSchema = z.enum(["TODO", "IN_PROGRESS", "DONE"]);
export const idSchema = z.cuid();
export const boardNameSchema = z.string().trim().min(1).max(70);

export function parseTask(form: FormData) {
  const input = z.object({
    title: z.string().trim().min(1).max(taskLimits.title),
    description: z.string().trim().max(taskLimits.description),
    status: statusSchema,
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
    dueDate: z.union([z.literal(""), z.iso.date().refine((value) => !value.startsWith("0000"))]),
    labels: z.array(z.string().min(1).max(taskLimits.label)).max(taskLimits.labels),
    assigneeIds: z.array(idSchema),
  });
  const labels = new Map<string, string>();
  for (const value of String(form.get("labels") ?? "").split(",")) {
    const label = value.trim();
    if (label && !labels.has(label.toLowerCase())) labels.set(label.toLowerCase(), label);
  }
  return input.safeParse({
    title: form.get("title"),
    description: form.get("description") ?? "",
    status: form.get("status"),
    priority: form.get("priority"),
    dueDate: form.get("dueDate") ?? "",
    labels: [...labels.values()],
    assigneeIds: [...new Set(form.getAll("assignee"))],
  });
}

type TaskInput = NonNullable<ReturnType<typeof parseTask>["data"]>;
export type BoardAccess = { workspaceId: string; boardId: string; userId: string };

export function boardFilter({ workspaceId, boardId, userId }: BoardAccess): Prisma.BoardWhereInput {
  return { id: boardId, workspaceId, workspace: { memberships: { some: { userId } } } };
}

export async function createBoard(workspaceId: string, userId: string, name: string) {
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { workspaceId: true },
  });
  if (!membership) return null;
  return prisma.$transaction(async (transaction) => {
    await setHistoryContext(transaction, userId, "Board created");
    return transaction.board.create({ data: { workspaceId, name }, select: { id: true } });
  });
}

const boardSelect = {
  id: true,
  name: true,
  revision: true,
  generation: true,
  workspace: {
    select: {
      name: true,
      memberships: {
        orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
        select: { userId: true, user: { select: { name: true, email: true } } },
      },
    },
  },
  tasks: {
    orderBy: [{ positionedAt: "asc" }, { id: "asc" }],
    select: {
      id: true, title: true, description: true, status: true, priority: true,
      dueDate: true, labels: true, assignees: { orderBy: { userId: "asc" }, select: { userId: true } },
      _count: { select: { comments: true } },
    },
  },
} satisfies Prisma.BoardSelect;

export function boardSnapshot(board: Prisma.BoardGetPayload<{ select: typeof boardSelect }>): BoardSnapshot {
  return {
    revision: board.revision,
    generation: board.generation,
    members: board.workspace.memberships.map(({ userId, user }) => ({
      id: userId, name: user.name || user.email || "Workspace member",
    })),
    tasks: board.tasks.map(({ assignees, dueDate, _count, ...task }) => ({
      ...task,
      dueDate: dueDate?.toISOString().slice(0, 10) ?? null,
      assigneeIds: assignees.map(({ userId }) => userId),
      commentCount: _count.comments,
    })),
  };
}

function readBoard(where: Prisma.BoardWhereInput) {
  return prisma.$transaction(
    (transaction) => transaction.board.findFirst({ where, select: boardSelect }),
    { isolationLevel: "RepeatableRead" },
  );
}

export function findBoard(access: BoardAccess) {
  return readBoard(boardFilter(access));
}

export async function readLiveBoard(boardId: string, workspaceId: string) {
  const board = await readBoard({ id: boardId, workspaceId });
  return board && boardSnapshot(board);
}

export async function findBoardMember(access: BoardAccess) {
  const membership = await prisma.membership.findFirst({
    where: {
      userId: access.userId,
      workspaceId: access.workspaceId,
      workspace: { boards: { some: { id: access.boardId } } },
    },
    select: {
      user: { select: { id: true, name: true, email: true } },
    },
  });
  const user = membership?.user;
  return user ? { id: user.id, name: user.name || user.email || "Workspace member" } : null;
}

type TaskEdit = { id: string; originalStatus: TaskStatus };

export function saveTask(access: BoardAccess, input: TaskInput, generation: number, edit?: TaskEdit) {
  return prisma.$transaction(async (transaction) => {
    const board = boardFilter(access);
    const found = await lockKanbanBoard(transaction, access);
    if (!found) return "unavailable";
    if (found.generation !== generation) return "stale";
    const { assigneeIds, dueDate, description, status, ...fields } = input;
    const memberCount = await transaction.membership.count({
      where: { workspaceId: access.workspaceId, userId: { in: assigneeIds } },
    });
    if (memberCount !== assigneeIds.length) return "assignees";
    await setHistoryContext(transaction, access.userId, edit ? "Task edited" : "Task added");

    const data = {
      ...fields,
      description: description || null,
      dueDate: dueDate ? new Date(`${dueDate}T00:00:00Z`) : null,
    };
    let taskId: string;
    if (edit) {
      const statusChange = status !== edit.originalStatus ? { status, positionedAt: new Date() } : {};
      const result = await transaction.task.updateMany({
        where: { id: edit.id, board },
        data: { ...data, ...statusChange },
      });
      if (!result.count) return "unavailable";
      taskId = edit.id;
      await transaction.taskAssignee.deleteMany({ where: { taskId } });
    } else {
      const task = await transaction.task.create({
        data: { ...data, status, boardId: access.boardId, workspaceId: access.workspaceId },
        select: { id: true },
      });
      taskId = task.id;
    }
    if (assigneeIds.length) {
      await transaction.taskAssignee.createMany({
        data: assigneeIds.map((userId) => ({ taskId, userId, workspaceId: access.workspaceId })),
      });
    }
    return "saved";
  });
}

export function changeTaskStatus(access: BoardAccess, taskId: string, status: TaskStatus, generation: number) {
  return prisma.$transaction(async (transaction) => {
    const found = await lockKanbanBoard(transaction, access);
    if (!found) return "unavailable";
    if (found.generation !== generation) return "stale";
    const where = { id: taskId, boardId: access.boardId };
    await setHistoryContext(transaction, access.userId, "Task moved");
    const result = await transaction.task.updateMany({
      where: { ...where, status: { not: status } },
      data: { status, positionedAt: new Date() },
    });
    return result.count > 0 || await transaction.task.findFirst({ where, select: { id: true } }) ? "saved" : "unavailable";
  });
}

export function removeTask(access: BoardAccess, taskId: string, generation: number) {
  return prisma.$transaction(async (transaction) => {
    const found = await lockKanbanBoard(transaction, access);
    if (!found) return "unavailable";
    if (found.generation !== generation) return "stale";
    await setHistoryContext(transaction, access.userId, "Task removed");
    const result = await transaction.task.deleteMany({ where: { id: taskId, boardId: access.boardId } });
    return result.count > 0 ? "saved" : "unavailable";
  });
}
