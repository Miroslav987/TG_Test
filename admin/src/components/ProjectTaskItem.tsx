"use client";
import Link from "next/link";
import type { Task } from "@standup/shared";
import { Check, Hourglass } from "lucide-react";
import { deleteTask } from "../actions/tasks";
import { formatDateTime } from "../lib/format";
import type { PersonOption } from "../lib/people";
import type { TaskProject } from "../lib/projects";
import ConfirmButton from "./ConfirmButton";
import DeadlineBadge from "./DeadlineBadge";
import StatusSelect from "./StatusSelect";
import { EditTaskButton } from "./TaskForm";

export default function ProjectTaskItem({ task, projects, helpers, today, timezone }: {
  task: Task & { project: { name: string } | null; assignee: { id: string; name: string } | null };
  projects: TaskProject[];
  helpers: PersonOption[];
  today: string;
  timezone: string;
}) {
  // Поставил задачу себе сам: подтверждать нечего
  const needsConfirmation = task.assignee && task.assigneeId !== task.createdById && task.status !== "DONE";

  return (
    <li className="py-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 basis-64 grow">
        <Link href={`/tasks/${task.id}`} className="link">{task.title}</Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-sm text-muted">
          <span>{task.assignee?.name ?? "Исполнитель не назначен"}</span>
          {needsConfirmation && (task.acknowledgedAt
            ? <span className="badge px-0 font-normal text-done-ink" title={`Нажал(а) «Принял» ${formatDateTime(task.acknowledgedAt, timezone)}`}><Check />Принял(а)</span>
            : <span className="badge px-0 font-normal text-warn-ink" title="Исполнитель ещё не нажал «Принял» в сообщении бота"><Hourglass />Ещё не принял(а)</span>)}
          <DeadlineBadge task={task} today={today} />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <StatusSelect taskId={task.id} title={task.title} currentStatus={task.status} helpers={helpers} />
        <EditTaskButton task={task} projects={projects}>
          <div className="mt-6 pt-4 border-t">
            <ConfirmButton
              action={deleteTask}
              fields={{ taskId: task.id }}
              label="Удалить задачу"
              title={`Удалить задачу «${task.title}»?`}
              text="Вместе с ней исчезнут комментарии и история. Вернуть их не получится."
              success="Задача удалена"
            />
          </div>
        </EditTaskButton>
      </div>
    </li>
  );
}
