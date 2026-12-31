import type { TaskPriority, TaskStatus } from "@prisma/client";

export const columns = [
  { status: "TODO", name: "To Do" },
  { status: "IN_PROGRESS", name: "In Progress" },
  { status: "DONE", name: "Done" },
] as const satisfies readonly { status: TaskStatus; name: string }[];

export const priorities = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
} as const satisfies Record<TaskPriority, string>;

export const taskLimits = { title: 120, description: 4000, label: 24, labels: 8 };

export type BoardMember = { id: string; name: string };

export type BoardTask = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  labels: string[];
  assigneeIds: string[];
  commentCount: number;
};

export type BoardSnapshot = { revision: number; generation: number; tasks: BoardTask[]; members: BoardMember[] };

const dueDateFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDueDate(date: string) {
  return dueDateFormat.format(new Date(`${date}T00:00:00Z`));
}
