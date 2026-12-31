import { z } from "zod";
import { auth } from "@/auth";
import { listHistory, previewVersion, restoreVersion } from "@/lib/board-history";
import { idSchema } from "@/lib/boards";

const number = z.number().int().min(0).max(2147483647);
const target = z.object({ workspaceId: idSchema, boardId: idSchema, kind: z.enum(["kanban", "whiteboard"]) });
type Context = { params: Promise<{ workspaceId: string; kind: string; boardId: string }> };

const privateResponse = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, error: string) => privateResponse({ error }, status);

async function access(context: Context) {
  const session = await auth();
  if (!session) return fail(401, "Sign in to view version history.");
  const params = target.safeParse(await context.params);
  return params.success ? { ...params.data, userId: session.user.id } : fail(404, "This board is unavailable.");
}

export async function GET(request: Request, context: Context) {
  const board = await access(context);
  if (board instanceof Response) return board;
  const params = new URL(request.url).searchParams;
  const preview = params.get("revision");
  const before = params.get("before");
  const value = preview ?? before;
  if (value !== null && (!/^\d+$/.test(value) || !number.safeParse(Number(value)).success)) return fail(400, "Choose a valid version.");
  const result = preview !== null ? await previewVersion(board, Number(preview)) : await listHistory(board, before === null ? undefined : Number(before));
  return result ? privateResponse(result) : fail(404, "This board or version is unavailable.");
}

export async function POST(request: Request, context: Context) {
  const board = await access(context);
  if (board instanceof Response) return board;
  if (request.headers.get("Origin") !== new URL(process.env.AUTH_URL || request.url).origin) return fail(403, "This request could not be verified.");
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(415, "Send the version as JSON.");
  const input = z.object({ revision: number, expected: number }).safeParse(await request.json().catch(() => null));
  if (!input.success) return fail(400, "Choose a valid version to restore.");
  try {
    const outcome = await restoreVersion(board, input.data.revision, input.data.expected);
    if (outcome === "restored") return new Response(null, { status: 204 });
    if (outcome === "forbidden") return fail(403, "Only workspace owners can restore a version.");
    if (outcome === "changed") return fail(409, "The board changed. Review the history before restoring.");
    if (outcome === "current") return fail(409, "This version is already current.");
    return fail(404, "This board or version is unavailable.");
  } catch {
    return fail(500, "Could not restore the version. Try again.");
  }
}
