"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { LayoutGrid, PenTool, Trash2, X } from "lucide-react";
import type { TaskStatus } from "@prisma/client";
import { addBoard, deleteTask, submitTask } from "@/app/board-actions";
import { addWhiteboard } from "@/app/whiteboard-actions";
import { Button } from "@/components/button";
import { TaskComments } from "@/components/task-comments";
import { columns, priorities, taskLimits, type BoardMember, type BoardTask } from "@/lib/kanban";
import { taskCommentsPath } from "@/lib/task-comments";

export function BoardForm({ workspaceId, whiteboard = false }: { workspaceId: string; whiteboard?: boolean }) {
  const [state, action, pending] = useActionState((whiteboard ? addWhiteboard : addBoard).bind(null, workspaceId), {});
  const [name, setName] = useState("");
  return (
    <form action={action} className="form-stack">
      <label>
        {whiteboard ? "Whiteboard name" : "Board name"}
        <input name="name" placeholder={whiteboard ? "e.g. Launch brainstorm" : "e.g. Launch plan"} value={name} onChange={(event) => setName(event.target.value)} required maxLength={70} />
      </label>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <Button disabled={pending} type="submit">{whiteboard ? <PenTool size={17} /> : <LayoutGrid size={17} />}{pending ? "Creating…" : whiteboard ? "Create whiteboard" : "Create board"}</Button>
    </form>
  );
}

type TaskEditorProps = {
  workspaceId: string;
  boardId: string;
  task?: BoardTask;
  status: TaskStatus;
  members: BoardMember[];
  revision: number;
  generation: number;
  commentCount: number;
  live: boolean;
  onClose: () => void;
};

export function TaskEditor({ workspaceId, boardId, task, status, members, revision, generation, commentCount, live, onClose }: TaskEditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState({
    title: task?.title ?? "",
    description: task?.description ?? "",
    status,
    priority: task?.priority ?? "MEDIUM",
    dueDate: task?.dueDate ?? "",
    labels: task?.labels.join(", ") ?? "",
    assigneeIds: task?.assigneeIds ?? [],
  });
  const edit = task ? { id: task.id, originalStatus: task.status } : null;
  const [state, save, saving] = useActionState(submitTask.bind(null, workspaceId, boardId, edit, generation), {});
  const [deleting, startDelete] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const [discussion, setDiscussion] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (state.saved) onClose();
  }, [state.saved, onClose]);

  function toggleAssignee(id: string) {
    setDraft((current) => ({
      ...current,
      assigneeIds: current.assigneeIds.includes(id)
        ? current.assigneeIds.filter((assignee) => assignee !== id)
        : [...current.assigneeIds, id],
    }));
  }

  function confirmRemoval() {
    if (!task) return;
    setDeleteError(undefined);
    startDelete(async () => {
      try {
        const result = await deleteTask(workspaceId, boardId, task.id, generation);
        if (result.saved) onClose();
        else setDeleteError(result.error);
      } catch {
        setDeleteError("Could not delete the task. Try again.");
      }
    });
  }

  return (
    <dialog
      ref={dialog}
      className="task-dialog"
      aria-labelledby="task-dialog-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="task-dialog-header">
        <h2 id="task-dialog-title">{task ? "Edit task" : "New task"}</h2>
        <button type="button" className="task-icon-button" aria-label="Close task" onClick={onClose}><X size={20} /></button>
      </div>
      {task && (
        <div className="task-view-controls" role="group" aria-label="Task views">
          <button type="button" aria-pressed={!discussion} aria-controls="task-details-view" onClick={() => setDiscussion(false)}>Details</button>
          <button type="button" aria-pressed={discussion} aria-controls="task-comments-view" onClick={() => setDiscussion(true)}>
            Comments <span className="count">{commentCount}</span>
          </button>
        </div>
      )}
      <div id="task-details-view" hidden={discussion}>
      <form className="form-stack task-form" action={save}>
        <div className="task-dialog-body">
          <label>Title
            <input name="title" placeholder="What needs to be done?" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} required maxLength={taskLimits.title} autoFocus />
          </label>
          <label>Description <span className="optional">Optional</span>
            <textarea name="description" placeholder="Add details for your team" rows={3} value={draft.description} maxLength={taskLimits.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </label>
          <div className="task-form-fields">
            <label>Status
              <select name="status" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as TaskStatus })}>
                {columns.map((column) => <option key={column.status} value={column.status}>{column.name}</option>)}
              </select>
            </label>
            <label>Priority
              <select name="priority" value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as BoardTask["priority"] })}>
                {Object.entries(priorities).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            <label>Due date
              <input name="dueDate" type="date" max="9999-12-31" value={draft.dueDate} onChange={(event) => setDraft({ ...draft, dueDate: event.target.value })} />
            </label>
          </div>
          <fieldset className="task-assignees">
            <legend>Assignees</legend>
            <div>
              {members.map((member) => (
                <label key={member.id}>
                  <input name="assignee" type="checkbox" value={member.id} checked={draft.assigneeIds.includes(member.id)} onChange={() => toggleAssignee(member.id)} />
                  {member.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label>Labels
            <input name="labels" value={draft.labels} onChange={(event) => setDraft({ ...draft, labels: event.target.value })} placeholder="e.g. Design, Launch" aria-describedby="task-label-help" />
            <span id="task-label-help" className="field-help">Separate up to 8 labels with commas.</span>
          </label>
          {state.error && <p className="form-error" role="alert">{state.error}</p>}
          {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
        </div>
        <div className="task-dialog-footer">
          {confirmDelete ? (
            <>
              <p>Delete this task permanently?</p>
              <Button type="button" variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(false)}>Keep task</Button>
              <Button type="button" className="task-danger" disabled={deleting} onClick={confirmRemoval}>{deleting ? "Deleting…" : "Delete task"}</Button>
            </>
          ) : (
            <>
              {task && <Button type="button" variant="quiet" className="task-delete-trigger" disabled={saving} onClick={() => setConfirmDelete(true)}><Trash2 size={17} /> Delete</Button>}
              <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : task ? "Save changes" : "Create task"}</Button>
            </>
          )}
        </div>
      </form>
      </div>
      {task && <div id="task-comments-view" hidden={!discussion}>
        <TaskComments path={taskCommentsPath(workspaceId, boardId, task.id)} revision={revision} generation={generation} active={discussion} live={live} />
      </div>}
    </dialog>
  );
}
