"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Send } from "lucide-react";
import { Button } from "@/components/button";
import { initials } from "@/lib/initials";
import { commentMaxLength, type TaskComment } from "@/lib/task-comments";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function TaskComments({ path, revision, generation, active, live }: {
  path: string;
  revision: number;
  generation: number;
  active: boolean;
  live: boolean;
}) {
  const router = useRouter();
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [readError, setReadError] = useState<string>();
  const [writeError, setWriteError] = useState<string>();
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState("");
  const postId = useRef<string | undefined>(undefined);
  const [editing, setEditing] = useState<{ id: string; body: string }>();
  const [confirm, setConfirm] = useState<string>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(path, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          if (controller.signal.aborted) return;
          if ([401, 403, 404].includes(response.status)) {
            setAvailable(false);
            setComments([]);
          }
          setReadError(body?.error || "Could not load comments. Try again.");
          return;
        }
        const data = await response.json() as { comments: TaskComment[] };
        if (!controller.signal.aborted) {
          setAvailable(true);
          setLoaded(true);
          setReadError(undefined);
          setComments(data.comments);
        }
      } catch {
        if (!controller.signal.aborted) setReadError("Could not load comments. Try again.");
      }
    }
    void load();
    return () => controller.abort();
  }, [path, revision, refresh, active]);

  async function submit(method: "POST" | "PATCH" | "DELETE", id: string, body?: string) {
    setPending(true);
    setWriteError(undefined);
    setMessage("");
    try {
      const response = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, body, generation }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setWriteError(result?.error || "Could not save the comment. Try again.");
        if (response.status === 404) setRefresh((value) => value + 1);
        return;
      }
      if (method === "POST") {
        postId.current = undefined;
        setDraft("");
        setMessage("Comment posted.");
      } else if (method === "PATCH") {
        setEditing(undefined);
        setMessage("Comment updated.");
      } else {
        setConfirm(undefined);
        setMessage("Comment deleted.");
      }
      setRefresh((value) => value + 1);
      if (!live) router.refresh();
    } catch {
      setWriteError("Could not confirm the change. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="task-discussion" aria-label="Task discussion">
      <div className="comment-list-area">
        {readError && (
          <div className="comment-load-error">
            <p className="form-error" role="alert">{readError}</p>
            {available && <Button type="button" variant="secondary" onClick={() => setRefresh((value) => value + 1)}>Retry</Button>}
          </div>
        )}
        {!loaded && !readError && <p className="comments-empty" role="status">Loading comments…</p>}
        {loaded && available && !comments.length && !readError && (
          <div className="comments-empty"><MessageSquare size={21} /><p>No comments yet.</p></div>
        )}
        {!!comments.length && (
          <ol className="comment-list" aria-label="Comments">
            {comments.map((comment) => (
              <li key={comment.id} className="task-comment">
                <span className="user-avatar" aria-hidden="true">{initials(comment.author)}</span>
                <article aria-label={`Comment by ${comment.author}`}>
                  <header>
                    <strong>{comment.author}</strong>
                    <time dateTime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time>
                    {comment.editedAt && <span className="comment-edited">Edited</span>}
                  </header>
                  {editing?.id === comment.id ? (
                    <form className="comment-inline-edit" onSubmit={(event) => {
                      event.preventDefault();
                      if (editing.body.trim()) void submit("PATCH", editing.id, editing.body);
                    }}>
                      <label className="sr-only" htmlFor={`comment-edit-${comment.id}`}>Edit comment</label>
                      <textarea id={`comment-edit-${comment.id}`} value={editing.body} rows={3} maxLength={commentMaxLength}
                        disabled={pending} required autoFocus onChange={(event) => setEditing({ id: comment.id, body: event.target.value })} />
                      <div className="comment-actions">
                        <Button type="button" variant="secondary" disabled={pending} onClick={() => setEditing(undefined)}>Cancel edit</Button>
                        <Button type="submit" disabled={pending || !editing.body.trim()}>Save comment</Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="comment-text">{comment.body}</p>
                      {confirm === comment.id ? (
                        <div className="comment-actions">
                          <span>Delete this comment?</span>
                          <Button type="button" variant="secondary" disabled={pending} onClick={() => setConfirm(undefined)}>Keep comment</Button>
                          <Button type="button" className="task-danger" disabled={pending} onClick={() => void submit("DELETE", comment.id)}>Delete comment</Button>
                        </div>
                      ) : (
                        <div className="comment-actions">
                          {comment.canEdit && <button type="button" disabled={pending} onClick={() => {
                            setConfirm(undefined); setWriteError(undefined); setEditing({ id: comment.id, body: comment.body });
                          }}>Edit comment</button>}
                          {comment.canDelete && <button type="button" disabled={pending} onClick={() => {
                            setEditing(undefined); setWriteError(undefined); setConfirm(comment.id);
                          }}>Remove comment</button>}
                        </div>
                      )}
                    </>
                  )}
                </article>
              </li>
            ))}
          </ol>
        )}
      </div>
      {writeError && <p className="comment-write-error form-error" role="alert">{writeError}</p>}
      <p className="sr-only" role="status">{message}</p>
      {available && (
        <form className="comment-composer" onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          postId.current ??= crypto.randomUUID();
          void submit("POST", postId.current, draft);
        }}>
          <label htmlFor="task-comment-draft">Add a comment</label>
          <textarea id="task-comment-draft" value={draft} rows={2} maxLength={commentMaxLength} required disabled={pending}
            placeholder="Write a comment…" onChange={(event) => { postId.current = undefined; setDraft(event.target.value); }} />
          <Button type="submit" disabled={pending || !draft.trim()}><Send size={16} /> Post comment</Button>
        </form>
      )}
    </section>
  );
}
