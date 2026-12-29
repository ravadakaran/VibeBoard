import type { TaskStatus } from "@prisma/client";
import type { BoardMember } from "@/lib/kanban";
import type { CanvasStrokePreview } from "@/lib/whiteboard-model";

export const frame = { board: 1, awareness: 2, whiteboard: 3 };
export type RoomKind = "kanban" | "whiteboard";

export type LiveCursor = { column: TaskStatus; x: number; y: number };
export type CanvasCursor = { x: number; y: number; stroke?: CanvasStrokePreview };
export type LiveTeammate<Cursor = LiveCursor> = { user: BoardMember; cursor: Cursor | null };
export type LivePeer<Cursor = LiveCursor> = LiveTeammate<Cursor> & { peerId: number };

export const presenceColors = ["#5735b5", "#15644d", "#9f3a32", "#295497", "#8f3b79", "#795214"];

export function presenceColor(userId: string) {
  let index = 0;
  for (const character of userId) index = (index * 31 + character.charCodeAt(0)) % presenceColors.length;
  return presenceColors[index];
}
