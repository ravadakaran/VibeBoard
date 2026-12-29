import { auth } from "@/auth";
import { findBoardMember, idSchema } from "@/lib/boards";
import { issueRealtimeTicket, realtimeKey, roomKindSchema } from "@/lib/realtime-ticket";
import { findWhiteboardMember } from "@/lib/whiteboards";
import { z } from "zod";

const requestBody = z.object({ workspaceId: idSchema, boardId: idSchema, kind: roomKindSchema });

export async function POST(request: Request) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });

  const input = requestBody.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const access = { ...input.data, userId: session.user.id };
  const member = await (access.kind === "whiteboard" ? findWhiteboardMember(access) : findBoardMember(access));
  if (!member) return new Response(null, { status: 403 });

  const key = realtimeKey();
  const url = process.env.REALTIME_URL ?? (process.env.NODE_ENV === "development" ? "ws://localhost:3010/ws" : "");
  if (!key || !/^wss?:\/\//.test(url)) return new Response(null, { status: 503 });
  const ticket = await issueRealtimeTicket(key, access);
  return Response.json({ url, ticket, userId: session.user.id }, { headers: { "Cache-Control": "no-store" } });
}
