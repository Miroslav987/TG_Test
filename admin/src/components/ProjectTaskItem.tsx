"use client";
import Link from "next/link";
import type { Task } from "@standup/shared";
import { deadlineToStr } from "@standup/shared/dates";
import { Check, Hourglass, Pencil } from "lucide-react";
import { deleteTask, updateTask } from "../actions/tasks";
import { formatDateTime } from "../lib/format";
import type { PersonOption } from "../lib/people";
import ActionForm, { SubmitButton } from "./ActionForm";
import ConfirmButton from "./ConfirmButton";
import DeadlineBadge from "./DeadlineBadge";
import DialogButton from "./Dialog";
import { PersonOptions } from "./PersonOptions";
import StatusSelect from "./StatusSelect";
import { Field } from "./ui";

export default function ProjectTaskItem({ task, members, helpers, today, timezone }: {
  task: Task & { assignee: { id: string; name: string } | null };
  members: PersonOption[];
  helpers: PersonOption[];
  today: string;
  timezone: string;
}) {
  // Исполнителя могли убрать из проекта: оставляем его в списке, чтобы правка не сбросила его молча
  const isFormerMember = task.assignee && !members.some(({ id }) => id === task.assigneeId);
  // Поставил задачу себе сам: подтверждать нечего
  const needsConfirmation = task.assignee && task.assigneeId !== task.createdById && task.status !== "DONE";
  const field = (name: string) => `${name}-${task.id}`;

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
        <DialogButton label="Изменить" icon={<Pencil />} className="btn btn-small btn-secondary" title="Изменить задачу">
          <ActionForm action={updateTask} success="Задача сохранена" className="space-y-4">
            <input type="hidden" name="taskId" value={task.id} />
            <Field label="Название" htmlFor={field("title")}>
              <input id={field("title")} name="title" defaultValue={task.title} required maxLength={300} className="field" />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Исполнитель" htmlFor={field("assignee")} note="Новому исполнителю бот пришлёт сообщение.">
                <select id={field("assignee")} name="assigneeId" defaultValue={task.assigneeId ?? ""} className="field">
                  <option value="">Без исполнителя</option>
                  {isFormerMember && <option value={task.assignee!.id}>{task.assignee!.name} (не в проекте)</option>}
                  <PersonOptions people={members} />
                </select>
              </Field>
              <Field label="Срок" htmlFor={field("deadline")}>
                <input id={field("deadline")} type="date" name="deadline" defaultValue={task.deadline ? deadlineToStr(task.deadline) : ""} className="field" />
              </Field>
            </div>
            <SubmitButton>Сохранить</SubmitButton>
          </ActionForm>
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
        </DialogButton>
      </div>
    </li>
  );
}
