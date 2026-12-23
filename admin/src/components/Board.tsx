"use client";
import { startTransition, useOptimistic, useState } from "react";
import Link from "next/link";
import type { TaskStatus } from "@standup/shared";
import { STATUS_LABELS } from "@standup/shared/labels";
import { Ban } from "lucide-react";
import { updateTaskStatus } from "../actions/tasks";
import type { PersonOption } from "../lib/people";
import { STATUS_DOTS, STATUS_ORDER } from "../lib/status";
import { showToast } from "../lib/toast";
import DeadlineBadge from "./DeadlineBadge";
import Hint from "./Hint";
import StatusSelect, { BlockDialog } from "./StatusSelect";

export interface BoardTask {
  id: string;
  title: string;
  status: TaskStatus;
  deadline: Date | null;
  caption: string;
  blocker: string | null;
}

const COLUMN_HINTS: Record<TaskStatus, string> = {
  TODO: "Задачи, к которым ещё не приступили.",
  IN_PROGRESS: "То, чем занимаются прямо сейчас.",
  BLOCKED: "Работа стоит: что-то мешает. Причина написана на карточке. Чтобы снять препятствие, выбери другой статус.",
  DONE: "Готовые задачи. Через две недели исчезают с доски, но остаются в отчётах.",
};

/** Доска по статусам. Мышью карточки перетаскиваются, на телефоне виден один столбец, а статус меняется списком. */
export default function Board({ tasks, helpers, today }: { tasks: BoardTask[]; helpers: PersonOption[]; today: string }) {
  const [shown, move] = useOptimistic(tasks, (current, change: { id: string; status: TaskStatus }) =>
    current.map((task) => (task.id === change.id ? { ...task, ...change } : task)));
  const [blocking, setBlocking] = useState<BoardTask | null>(null);
  const [overColumn, setOverColumn] = useState<TaskStatus | null>(null);
  const [mobileColumn, setMobileColumn] = useState<TaskStatus>("TODO");

  const inColumn = (status: TaskStatus) => shown.filter((task) => task.status === status);

  function drop(id: string, status: TaskStatus) {
    const task = shown.find((item) => item.id === id);
    if (!task || task.status === status) return;
    if (status === "BLOCKED") return setBlocking(task);
    startTransition(async () => {
      move({ id, status });
      const formData = new FormData();
      formData.set("taskId", id);
      formData.set("status", status);
      const problem = await updateTaskStatus(formData).catch(() => "Не удалось изменить статус. Попробуй ещё раз.");
      showToast(problem || "Статус изменён", Boolean(problem));
    });
  }

  return (
    <>
      <div role="group" aria-label="Какой столбец показать" className="md:hidden grid grid-cols-2 gap-2 mb-4">
        {STATUS_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={mobileColumn === status}
            onClick={() => setMobileColumn(status)}
            className={`flex items-center gap-2 px-3 min-h-11 rounded-lg border text-sm font-medium ${mobileColumn === status ? "bg-surface border-brand ring-1 ring-brand" : "bg-surface text-muted"}`}
          >
            <span className={`size-2.5 rounded-full ${STATUS_DOTS[status]}`} />
            {STATUS_LABELS[status]}
            <span className="ml-auto tabular-nums">{inColumn(status).length}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {STATUS_ORDER.map((status) => {
          const column = inColumn(status);
          return (
            <section
              key={status}
              data-status={status}
              aria-label={STATUS_LABELS[status]}
              onDragOver={(e) => { e.preventDefault(); setOverColumn(status); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverColumn(null); }}
              onDrop={(e) => { e.preventDefault(); setOverColumn(null); drop(e.dataTransfer.getData("text/plain"), status); }}
              className={`min-w-0 md:p-3 md:min-h-48 rounded-xl ${mobileColumn === status ? "" : "max-md:hidden"} ${overColumn === status ? "bg-brand-soft outline-2 outline-dashed outline-brand" : "md:bg-[#e6ecec]"}`}
            >
              <h2 className="flex items-center gap-2 mb-3 px-1 text-sm font-semibold max-md:hidden">
                <span className={`size-2.5 rounded-full ${STATUS_DOTS[status]}`} />
                {STATUS_LABELS[status]}
                <span className="font-normal text-muted tabular-nums">{column.length}</span>
                <span className="ml-auto"><Hint about={STATUS_LABELS[status]}>{COLUMN_HINTS[status]}</Hint></span>
              </h2>
              <div className="space-y-2.5">
                {column.map((task) => (
                  <article
                    key={task.id}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; }}
                    className="p-3.5 bg-surface border rounded-lg text-sm md:cursor-grab md:hover:border-line-strong md:hover:shadow-sm"
                  >
                    <Link href={`/tasks/${task.id}`} draggable={false} className="link">{task.title}</Link>
                    <div className="text-xs text-muted mt-1">{task.caption}</div>
                    {task.blocker && status === "BLOCKED" && (
                      <div className="flex gap-1.5 mt-2 text-xs text-blocked-ink break-words"><Ban className="size-3.5 mt-px shrink-0" />{task.blocker}</div>
                    )}
                    {task.deadline && <div className="mt-2"><DeadlineBadge task={task} today={today} /></div>}
                    <div className="mt-3">
                      <StatusSelect taskId={task.id} title={task.title} currentStatus={task.status} helpers={helpers} />
                    </div>
                  </article>
                ))}
                {column.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">Здесь пока пусто</p>}
              </div>
            </section>
          );
        })}
      </div>
      {blocking && <BlockDialog taskId={blocking.id} title={blocking.title} helpers={helpers} onClose={() => setBlocking(null)} />}
    </>
  );
}
