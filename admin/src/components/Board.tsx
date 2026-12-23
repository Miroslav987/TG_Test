"use client";
import { startTransition, useOptimistic, useState } from "react";
import Link from "next/link";
import type { TaskStatus } from "@standup/shared";
import { STATUS_LABELS } from "@standup/shared/labels";
import { updateTaskStatus } from "../actions/tasks";
import type { PersonOption } from "../lib/people";
import DeadlineBadge from "./DeadlineBadge";
import StatusSelect, { BlockForm } from "./StatusSelect";

export interface BoardTask {
  id: string;
  title: string;
  status: TaskStatus;
  deadline: Date | null;
  caption: string;
  blocker: string | null;
}

const COLUMNS: TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];

/** Доска по статусам. Мышью карточки перетаскиваются, на телефоне статус меняется списком. */
export default function Board({ tasks, helpers, today }: { tasks: BoardTask[]; helpers: PersonOption[]; today: string }) {
  const [shown, move] = useOptimistic(tasks, (current, change: { id: string; status: TaskStatus }) =>
    current.map((task) => (task.id === change.id ? { ...task, ...change } : task)));
  const [blockingId, setBlockingId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<TaskStatus | null>(null);

  function drop(id: string, status: TaskStatus) {
    const task = shown.find((item) => item.id === id);
    if (!task || task.status === status) return;
    if (status === "BLOCKED") return setBlockingId(id);
    startTransition(async () => {
      move({ id, status });
      const formData = new FormData();
      formData.set("taskId", id);
      formData.set("status", status);
      await updateTaskStatus(formData);
    });
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
      {COLUMNS.map((status) => {
        const column = shown.filter((task) => task.status === status);
        return (
          <section
            key={status}
            data-status={status}
            aria-label={STATUS_LABELS[status]}
            onDragOver={(e) => { e.preventDefault(); setOverColumn(status); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverColumn(null); }}
            onDrop={(e) => { e.preventDefault(); setOverColumn(null); drop(e.dataTransfer.getData("text/plain"), status); }}
            className={`rounded-lg p-3 min-w-0 md:min-h-40 ${overColumn === status ? "bg-blue-100" : "bg-gray-100"}`}
          >
            <h2 className="font-bold text-sm text-gray-700 mb-3">{STATUS_LABELS[status]} <span className="font-normal text-gray-500">{column.length}</span></h2>
            <div className="space-y-2">
              {column.map((task) => (
                <article
                  key={task.id}
                  draggable={blockingId !== task.id}
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; }}
                  className="bg-white border border-gray-200 rounded p-3 text-sm shadow-sm md:cursor-grab"
                >
                  <Link href={`/tasks/${task.id}`} draggable={false} className="font-medium text-gray-900 hover:text-blue-600 break-words">{task.title}</Link>
                  <div className="text-xs text-gray-500 my-1">{task.caption}</div>
                  {task.blocker && status === "BLOCKED" && <div className="text-xs text-red-700 mb-1 break-words">⛔ {task.blocker}</div>}
                  <div className="mb-2"><DeadlineBadge task={task} today={today} /></div>
                  {blockingId === task.id
                    ? <BlockForm taskId={task.id} helpers={helpers} onClose={() => setBlockingId(null)} />
                    : <StatusSelect taskId={task.id} currentStatus={task.status} helpers={helpers} />}
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
