"use client";

import { useCallback, useId, useOptimistic, useRef, useState, useTransition } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection,
  useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { CalendarDays, ChevronRight, GripVertical, Plus } from "lucide-react";
import type { TaskStatus } from "@prisma/client";
import { moveTask } from "@/app/board-actions";
import { initials } from "@/lib/initials";
import { TaskEditor } from "@/components/board-forms";
import { Button } from "@/components/button";
import { columns, formatDueDate, priorities, type BoardMember, type BoardTask } from "@/lib/kanban";

type Move = { taskId: string; status: TaskStatus };
type Editor = { task?: BoardTask; status: TaskStatus };

const detectColumn: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args);

const keyboardColumn: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.code) || !context.collisionRect) return;
  event.preventDefault();
  const currentStatus = context.over?.id ?? context.active?.data.current?.status;
  const current = columns.findIndex(({ status }) => status === currentStatus);
  const target = columns[current + (event.code === "ArrowRight" ? 1 : -1)];
  if (!target || current < 0) return;
  const rect = context.droppableRects.get(target.status);
  if (!rect) return;
  const active = context.collisionRect;
  return {
    x: currentCoordinates.x + rect.left + rect.width / 2 - active.left - active.width / 2,
    y: currentCoordinates.y + Math.max(rect.top - active.top, Math.min(0, rect.bottom - active.bottom)),
  };
};

function TaskDetails({ task, members, onEdit }: { task: BoardTask; members: BoardMember[]; onEdit?: () => void }) {
  const assignees = members.filter((member) => task.assigneeIds.includes(member.id));
  return (
    <>
      <span className={`task-priority priority-${task.priority.toLowerCase()}`}><i />{priorities[task.priority]}</span>
      {onEdit ? (
        <button type="button" className="task-title" onClick={onEdit} aria-label={`Edit task ${task.title}`}>{task.title}</button>
      ) : <strong className="task-title">{task.title}</strong>}
      {task.description && <p>{task.description}</p>}
      {task.labels.length > 0 && <div className="task-labels">{task.labels.map((label) => <span key={label}>{label}</span>)}</div>}
      {(task.dueDate || assignees.length > 0) && (
        <div className="task-card-footer">
          {task.dueDate && <span className="task-due"><CalendarDays size={14} /><time dateTime={task.dueDate}>{formatDueDate(task.dueDate)}</time></span>}
          {!!assignees.length && (
            <div className="task-avatars" role="img" aria-label={`Assigned to ${assignees.map(({ name }) => name).join(", ")}`}>
              {assignees.slice(0, 3).map(({ id, name }) => <span key={id} className="user-avatar" title={name} aria-hidden="true">{initials(name)}</span>)}
              {assignees.length > 3 && <span className="user-avatar" aria-hidden="true">+{assignees.length - 3}</span>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function TaskCard({ task, members, onEdit, moving }: { task: BoardTask; members: BoardMember[]; onEdit: () => void; moving: boolean }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: task.id,
    data: { status: task.status },
    disabled: moving,
  });
  return (
    <li ref={setNodeRef} className="task-card" data-dragging={isDragging}>
      <div className="task-card-content"><TaskDetails task={task} members={members} onEdit={onEdit} /></div>
      <button
        type="button" className="task-icon-button task-grip"
        id={`task-handle-${task.id}`}
        ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={`Drag ${task.title}`}
      ><GripVertical size={17} /></button>
    </li>
  );
}

function KanbanColumn({ status, name, tasks, members, onEdit, moving }: {
  status: TaskStatus;
  name: string;
  tasks: BoardTask[];
  members: BoardMember[];
  onEdit: (editor: Editor) => void;
  moving: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const headingId = useId();
  return (
    <section id={`column-${status}`} ref={setNodeRef} className="kanban-column" data-status={status} data-over={isOver} aria-labelledby={headingId}>
      <header className="kanban-column-header">
        <h2 id={headingId}><i />{name}<span>{tasks.length}</span></h2>
        <button type="button" className="task-icon-button" aria-label={`Add task to ${name}`} onClick={() => onEdit({ status })}><Plus size={17} /></button>
      </header>
      <ul className="kanban-tasks">
        {tasks.map((task) => <TaskCard key={task.id} task={task} members={members} moving={moving} onEdit={() => onEdit({ task, status })} />)}
      </ul>
      {tasks.length === 0 && (
        <button className="kanban-empty" type="button" onClick={() => onEdit({ status })}>
          <Plus size={16} /> Add a task
        </button>
      )}
    </section>
  );
}

export function KanbanBoard({ workspaceId, boardId, tasks, members }: {
  workspaceId: string;
  boardId: string;
  tasks: BoardTask[];
  members: BoardMember[];
}) {
  const [editor, setEditor] = useState<Editor>();
  const [activeId, setActiveId] = useState<string>();
  const [message, setMessage] = useState<{ error?: string; text?: string }>({});
  const [moving, startMove] = useTransition();
  const [visibleTasks, applyMove] = useOptimistic(tasks, (current: BoardTask[], { taskId, status }: Move) => {
    const task = current.find(({ id }) => id === taskId);
    if (!task || task.status === status) return current;
    return [...current.filter(({ id }) => id !== taskId), { ...task, status }];
  });
  const addButton = useRef<HTMLButtonElement>(null);
  const contextId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardColumn }),
  );
  const activeTask = visibleTasks.find(({ id }) => id === activeId);
  const closeEditor = useCallback(() => {
    setEditor(undefined);
    setTimeout(() => {
      if (document.activeElement === document.body) addButton.current?.focus();
    }, 0);
  }, []);

  function dragEnd({ active, over, activatorEvent }: DragEndEvent) {
    setActiveId(undefined);
    const task = visibleTasks.find(({ id }) => id === active.id);
    const column = columns.find(({ status }) => status === over?.id);
    if (!task || !column || column.status === task.status || moving) return;

    setMessage({});
    startMove(async () => {
      applyMove({ taskId: task.id, status: column.status });
      try {
        const outcome = await moveTask(workspaceId, boardId, task.id, column.status);
        setMessage(outcome.saved ? { text: `${task.title} moved to ${column.name}.` } : { error: outcome.error });
      } catch {
        setMessage({ error: "Could not move the task. Try again." });
      }
      if (activatorEvent instanceof KeyboardEvent) {
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) document.getElementById(`task-handle-${task.id}`)?.focus();
        });
      }
    });
  }

  const taskName = (id: string | number) => visibleTasks.find((task) => task.id === id)?.title ?? "Task";
  const columnName = (id?: string | number) => columns.find(({ status }) => status === id)?.name;

  return (
    <div className="kanban">
      <div className="kanban-toolbar">
        <nav className="kanban-column-links" aria-label="Jump to column">
          {columns.map(({ status, name }) => <a href={`#column-${status}`} key={status}>{name}<ChevronRight size={12} /></a>)}
        </nav>
        <span className="kanban-total">{visibleTasks.length} {visibleTasks.length === 1 ? "task" : "tasks"}</span>
        <Button ref={addButton} type="button" onClick={() => setEditor({ status: "TODO" })}><Plus size={18} /> New task</Button>
      </div>
      <p className="sr-only" role="status">{message.text}</p>
      {message.error && <p className="form-error kanban-error" role="alert">{message.error}</p>}
      <DndContext
        id={contextId}
        sensors={sensors}
        collisionDetection={detectColumn}
        onDragStart={({ active }) => setActiveId(String(active.id))}
        onDragCancel={() => setActiveId(undefined)}
        onDragEnd={dragEnd}
        accessibility={{
          screenReaderInstructions: { draggable: "Press Space or Enter to pick up a task. Use the left and right arrow keys to choose a column, then press Space or Enter to drop. Press Escape to cancel." },
          announcements: {
            onDragStart: ({ active }) => `Picked up ${taskName(active.id)}.`,
            onDragOver: ({ over }) => columnName(over?.id) ? `Over ${columnName(over?.id)}.` : undefined,
            onDragEnd: ({ over }) => columnName(over?.id) ? `Dropped over ${columnName(over?.id)}.` : "No column selected.",
            onDragCancel: ({ active }) => `Stopped moving ${taskName(active.id)}.`,
          },
        }}
      >
        <div className="kanban-lanes" data-dragging={!!activeId}>
          {columns.map(({ status, name }) => (
            <KanbanColumn key={status} status={status} name={name} tasks={visibleTasks.filter((task) => task.status === status)} members={members} moving={moving} onEdit={setEditor} />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeTask && <div className="task-card task-overlay" aria-hidden="true"><div className="task-card-content"><TaskDetails task={activeTask} members={members} /></div></div>}
        </DragOverlay>
      </DndContext>
      {editor && <TaskEditor task={editor.task} status={editor.status} workspaceId={workspaceId} boardId={boardId} members={members} onClose={closeEditor} />}
    </div>
  );
}
