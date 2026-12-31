import { z } from "zod";
import { auth } from "@/auth";
import { idSchema } from "@/lib/boards";
import { addTaskComment, editTaskComment, listTaskComments, removeTaskComment } from "@/lib/comments-db";
import { commentMaxLength } from "@/lib/task-comments";

const target = z.object({ workspaceId: idSchema, boardId: idSchema, taskId: idSchema });
const commentId = z.uuid();
const text = z.string().trim().min(1).max(commentMaxLength);
const generation = z.number().int().min(0).default(0);
const writeInput = z.object({ id: commentId, body: text, generation });
const removeInput = z.object({ id: commentId, generation });
type Context = { params: Promise<z.infer<typeof target>> };

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

async function getAccess(context: Context) {
  const session = await auth();
  if (!session) return fail(401, "Sign in to view task comments.");
  const params = target.safeParse(await context.params);
  if (!params.success) return fail(404, "This task is unavailable.");
  return { ...params.data, userId: session.user.id };
}

export async function GET(_request: Request, context: Context) {
  const access = await getAccess(context);
  if (access instanceof Response) return access;
  const comments = await listTaskComments(access);
  if (!comments) return fail(404, "This task is unavailable.");
  return Response.json({ comments }, { headers: { "Cache-Control": "no-store" } });
}

async function mutate(request: Request, context: Context) {
  const access = await getAccess(context);
  if (access instanceof Response) return access;
  const origin = new URL(process.env.AUTH_URL || request.url).origin;
  if (request.headers.get("Origin") !== origin) return fail(403, "This request could not be verified.");
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return fail(415, "Send the comment as JSON.");
  }
  const body = await request.json().catch(() => null);

  if (request.method === "DELETE") {
    const input = removeInput.safeParse(body);
    if (!input.success) return fail(400, "Select a comment to delete.");
    const outcome = await removeTaskComment(access, input.data.id, input.data.generation);
    if (outcome === "stale") return fail(409, "The board was restored. Reopen the task before editing comments.");
    if (outcome === "missing") return fail(404, "This comment is unavailable.");
    if (outcome === "forbidden") return fail(403, "Only the author or a workspace owner can delete this comment.");
    return new Response(null, { status: 204 });
  }

  const input = writeInput.safeParse(body);
  if (!input.success) return fail(400, `Enter a comment between 1 and ${commentMaxLength} characters.`);
  if (request.method === "POST") {
    const outcome = await addTaskComment(access, input.data.id, input.data.body, input.data.generation);
    if (outcome === "stale") return fail(409, "The board was restored. Reopen the task before posting a comment.");
    if (outcome === "missing") return fail(404, "This task is unavailable.");
    if (outcome === "conflict") return fail(409, "Could not save this comment. Check the discussion before trying again.");
    return new Response(null, { status: outcome === "created" ? 201 : 204 });
  }

  const outcome = await editTaskComment(access, input.data.id, input.data.body, input.data.generation);
  if (outcome === "stale") return fail(409, "The board was restored. Reopen the task before editing comments.");
  if (outcome === "missing") return fail(404, "This comment is unavailable.");
  if (outcome === "forbidden") return fail(403, "Only the author can edit this comment.");
  return new Response(null, { status: 204 });
}

export { mutate as POST, mutate as PATCH, mutate as DELETE };
