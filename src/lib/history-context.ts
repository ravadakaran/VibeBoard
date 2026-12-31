import type { Prisma, WorkspaceRole } from "@prisma/client";
import type { BoardAccess } from "@/lib/boards";

export function setHistoryContext(transaction: Prisma.TransactionClient, actorId: string, label: string) {
  return transaction.$queryRaw`SELECT set_config('vibeboard.history_actor', ${actorId}, true), set_config('vibeboard.history_label', ${label}, true)`;
}

export async function lockKanbanBoard(transaction: Prisma.TransactionClient, access: BoardAccess) {
  const [board] = await transaction.$queryRaw<{ generation: number; revision: number; role: WorkspaceRole }[]>`
    SELECT b."generation", b."revision", m."role"
    FROM "Board" b JOIN "Membership" m ON m."workspaceId" = b."workspaceId"
    WHERE b."id" = ${access.boardId} AND b."workspaceId" = ${access.workspaceId} AND m."userId" = ${access.userId}
    FOR UPDATE OF b
  `;
  return board;
}
