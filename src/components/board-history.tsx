"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { History, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/button";
import { columns } from "@/lib/kanban";
import type { RoomKind } from "@/lib/realtime-protocol";

type Version = { revision: number; createdAt: string; author: string | null; label: string };
type Versions = { versions: Version[]; next: number | null; current: number; canRestore: boolean };
type Preview = { count: number; commentCount?: number; items: { id: string; name: string; status?: string }[] };

const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function BoardHistory({ workspaceId, boardId, kind }: { workspaceId: string; boardId: string; kind: RoomKind }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [history, setHistory] = useState<Versions>();
  const [selected, setSelected] = useState<Version>();
  const [preview, setPreview] = useState<Preview>();
  const [confirm, setConfirm] = useState(false);
  const [restorePending, setRestorePending] = useState(false);
  const [pagePending, setPagePending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const endpoint = `/api/workspaces/${workspaceId}/history/${kind}/${boardId}`;

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const anchor = trigger.current;
    const controller = new AbortController();
    element?.showModal();
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result: Versions = await response.json();
        if (!controller.signal.aborted) setHistory(result);
      } catch {
        if (!controller.signal.aborted) setError("Could not load version history. Reopen history to try again.");
      }
    }
    void load();
    return () => {
      controller.abort();
      element?.close();
      anchor?.focus({ preventScroll: true });
    };
  }, [endpoint, open]);

  useEffect(() => {
    if (!open || !selected) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${endpoint}?revision=${selected?.revision}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result: Preview = await response.json();
        if (!controller.signal.aborted) setPreview(result);
      } catch {
        if (!controller.signal.aborted) setError("Could not load this version. Select it again to retry.");
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, open, selected]);

  async function loadEarlier() {
    if (history?.next == null) return;
    setPagePending(true);
    setError("");
    try {
      const response = await fetch(`${endpoint}?before=${history.next}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const next: Versions = await response.json();
      setHistory({ ...history, versions: [...history.versions, ...next.versions], next: next.next });
    } catch {
      setError("Could not load older versions. Try again.");
    } finally {
      setPagePending(false);
    }
  }

  function selectVersion(version: Version) {
    setSelected({ ...version });
    setConfirm(false);
    setPreview(undefined);
    setError("");
    setNotice("");
  }

  async function restore() {
    if (!selected || !history) return;
    setRestorePending(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: selected.revision, expected: history.current }),
      });
      setConfirm(false);
      if (response.ok) {
        setSelected(undefined);
        setPreview(undefined);
        setNotice(`Version ${selected.revision} restored as a new version.`);
        router.refresh();
      } else {
        const result = await response.json().catch(() => null);
        setError(result?.error || "Could not restore this version. Try again.");
      }
      if (response.ok || response.status === 409) {
        const updated = await fetch(endpoint, { cache: "no-store" });
        if (updated.ok) setHistory(await updated.json());
      }
    } catch {
      setError("Could not confirm the restore. Reopen history to check the latest version.");
    } finally {
      setRestorePending(false);
    }
  }

  return (
    <>
      <Button ref={trigger} type="button" variant="secondary" className="board-history-trigger" onClick={() => {
        setHistory(undefined); setSelected(undefined); setConfirm(false); setError(""); setNotice(""); setOpen(true);
      }}><History size={17} /> History</Button>
      {open && (
        <dialog ref={dialog} className="task-dialog version-dialog" aria-labelledby="version-history-title"
          onCancel={(event) => { event.preventDefault(); if (!restorePending) setOpen(false); }}>
          <header className="task-dialog-header">
            <h2 id="version-history-title">Version history</h2>
            <button type="button" className="task-icon-button" aria-label="Close history" disabled={restorePending || pagePending} onClick={() => setOpen(false)}><X size={20} /></button>
          </header>
          {error && <p className="version-message form-error" role="alert">{error}</p>}
          {notice && <p className="version-message" role="status">{notice}</p>}
          {!history && !error && <p className="version-message" role="status">Loading versions…</p>}
          {history && (
            <div className="version-content">
              <section aria-label="Saved versions" className="version-list">
                <ol>
                  {history.versions.map((version) => (
                    <li key={version.revision}>
                      <button type="button" aria-pressed={selected?.revision === version.revision} disabled={restorePending} onClick={() => selectVersion(version)}>
                        <span><strong>Version {version.revision}</strong>{version.revision === history.current && <span className="count">Current</span>}</span>
                        <span>{version.label}</span>
                        <time dateTime={version.createdAt}>{date.format(new Date(version.createdAt))}{version.author ? ` · ${version.author}` : ""}</time>
                      </button>
                    </li>
                  ))}
                </ol>
                {history.next !== null && <Button type="button" variant="quiet" disabled={pagePending || restorePending} onClick={() => void loadEarlier()}>{pagePending ? "Loading…" : "Load earlier versions"}</Button>}
              </section>
              <section aria-label="Version preview" className="version-preview">
                {!selected ? <p>Select a version to preview.</p> : (
                  <>
                    <h3>Version {selected.revision}</h3>
                    {preview ? (
                      <>
                        <p>{preview.count} {kind === "kanban" ? (preview.count === 1 ? "task" : "tasks") : (preview.count === 1 ? "item" : "items")}{preview.commentCount !== undefined ? ` · ${preview.commentCount} ${preview.commentCount === 1 ? "comment" : "comments"}` : ""}</p>
                        {!!preview.items.length && (
                          <ul>{preview.items.map((item) => <li key={item.id}>
                            <span>{item.name}</span>
                            {item.status && <small>{columns.find((column) => column.status === item.status)?.name}</small>}
                          </li>)}</ul>
                        )}
                        {preview.count > preview.items.length && <p>Showing the first {preview.items.length} {kind === "kanban" ? "tasks" : "items"}.</p>}
                        {history.canRestore && selected.revision !== history.current && (
                          confirm ? <div className="version-confirm">
                            <p>{kind === "kanban" ? "Replace the current tasks, assignments, and comments" : "Replace the current canvas"} with this version? The restore is saved as a new version.</p>
                            <div>
                              <Button type="button" variant="secondary" disabled={restorePending} onClick={() => setConfirm(false)}>Cancel</Button>
                              <Button type="button" disabled={restorePending} onClick={() => void restore()}>{restorePending ? "Restoring…" : "Confirm restore"}</Button>
                            </div>
                          </div> : <Button type="button" onClick={() => setConfirm(true)}><RotateCcw size={16} /> Restore version</Button>
                        )}
                      </>
                    ) : !error && <p role="status">Loading preview…</p>}
                  </>
                )}
              </section>
            </div>
          )}
        </dialog>
      )}
    </>
  );
}
