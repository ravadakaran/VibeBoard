import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

const issuer = "vibeboard";
const audience = "vibeboard-realtime";
const claimsSchema = z.object({ sub: z.cuid(), boardId: z.cuid(), workspaceId: z.cuid() });

export function realtimeKey() {
  const value = process.env.REALTIME_SECRET;
  if (!value || value.length < 32) return null;
  return new TextEncoder().encode(value);
}

export function issueRealtimeTicket(
  key: Uint8Array,
  { userId, boardId, workspaceId }: { userId: string; boardId: string; workspaceId: string },
) {
  return new SignJWT({ boardId, workspaceId })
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
