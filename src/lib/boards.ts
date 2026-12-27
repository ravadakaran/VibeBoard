import type { Prisma, TaskStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { taskLimits } from "@/lib/kanban";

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
type BoardAccess = { workspaceId: string; boardId: string; userId: string };

function boardFilter({ workspaceId, boardId, userId }: BoardAccess): Prisma.BoardWhereInput {
  return { id: boardId, workspaceId, workspace: { memberships: { some: { userId } } } };
}

export async function createBoard(workspaceId: string, userId: string, name: string) {
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { workspaceId: true },
  });
  if (!membership) return null;
  return prisma.board.create({ data: { workspaceId, name }, select: { id: true } });
}

export function findBoard(access: BoardAccess) {
  return prisma.board.findFirst({
    where: boardFilter(access),
    select: {
      id: true,
      name: true,
      workspace: {
        select: {
          name: true,
          memberships: {
            orderBy: { joinedAt: "asc" },
            select: { userId: true, user: { select: { name: true, email: true } } },
          },
        },
      },
      tasks: {
        orderBy: [{ positionedAt: "asc" }, { id: "asc" }],
        select: {
          id: true, title: true, description: true, status: true, priority: true,
          dueDate: true, labels: true, assignees: { select: { userId: true } },
        },
      },
    },
  });
}

type TaskEdit = { id: string; originalStatus: TaskStatus };

export function saveTask(access: BoardAccess, input: TaskInput, edit?: TaskEdit) {
  return prisma.$transaction(async (transaction) => {
    const board = boardFilter(access);
    const found = await transaction.board.findFirst({ where: board, select: { id: true } });
    if (!found) return "unavailable";
    const { assigneeIds, dueDate, description, status, ...fields } = input;
    const memberCount = await transaction.membership.count({
      where: { workspaceId: access.workspaceId, userId: { in: assigneeIds } },
    });
    if (memberCount !== assigneeIds.length) return "assignees";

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

export async function changeTaskStatus(access: BoardAccess, taskId: string, status: TaskStatus) {
  const where = { id: taskId, board: boardFilter(access) };
  const result = await prisma.task.updateMany({
    where: { ...where, status: { not: status } },
    data: { status, positionedAt: new Date() },
  });
  return result.count > 0 || !!(await prisma.task.findFirst({ where, select: { id: true } }));
}

export async function removeTask(access: BoardAccess, taskId: string) {
  const result = await prisma.task.deleteMany({ where: { id: taskId, board: boardFilter(access) } });
  return result.count > 0;
}
