import type { TaskStatus } from "@prisma/client";
import type { BoardMember } from "@/lib/kanban";

export const frame = { board: 1, awareness: 2 };

export type LiveCursor = { column: TaskStatus; x: number; y: number };
export type LiveTeammate = { user: BoardMember; cursor: LiveCursor | null };
export type LivePeer = LiveTeammate & { peerId: number };

export const presenceColors = ["#5735b5", "#15644d", "#9f3a32", "#295497", "#8f3b79", "#795214"];

export function presenceColor(userId: string) {
  let index = 0;
  for (const character of userId) index = (index * 31 + character.charCodeAt(0)) % presenceColors.length;
  return presenceColors[index];
}
