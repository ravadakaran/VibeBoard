import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import type { RoomKind } from "@/lib/realtime-protocol";

const issuer = "vibeboard";
const audience = "vibeboard-realtime";
export const roomKindSchema = z.enum(["kanban", "whiteboard"]).default("kanban");
const claimsSchema = z.object({ sub: z.cuid(), boardId: z.cuid(), workspaceId: z.cuid(), kind: roomKindSchema });

export function realtimeKey() {
  const value = process.env.REALTIME_SECRET;
  if (!value || value.length < 32) return null;
  return new TextEncoder().encode(value);
}

export function issueRealtimeTicket(
  key: Uint8Array,
  { userId, boardId, workspaceId, kind }: { userId: string; boardId: string; workspaceId: string; kind: RoomKind },
) {
  return new SignJWT({ boardId, workspaceId, kind })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("30s")
    .sign(key);
}

export async function readRealtimeTicket(key: Uint8Array, ticket: string) {
  const { payload } = await jwtVerify(ticket, key, { algorithms: ["HS256"], issuer, audience });
  return claimsSchema.parse(payload);
}
