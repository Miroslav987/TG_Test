import { notFound } from "next/navigation";
import {
  canDeleteTask, canManageTask, canViewTask, formatDateStr, isDateStr, prisma, safeTimezone, STATUS_LABELS, toDateStr,
  type TaskEvent, type TaskStatus,
} from "@standup/shared";
import { Check, ChevronDown, History, Send } from "lucide-react";
import { addTaskComment, deleteTask, resolveTaskBlocker } from "../../../actions/tasks";
import ActionForm, { SubmitButton } from "../../../components/ActionForm";
import ConfirmButton from "../../../components/ConfirmButton";
import DeadlineBadge from "../../../components/DeadlineBadge";
import Hint from "../../../components/Hint";
import StatusSelect from "../../../components/StatusSelect";
import { EditTaskButton, type EditableTask } from "../../../components/TaskForm";
import { Avatar, BackLink } from "../../../components/ui";
import { requireUser } from "../../../lib/auth";
import { formatDateTime } from "../../../lib/format";
import { listPeople } from "../../../lib/people";
import { listTaskProjects } from "../../../lib/projects";
import { STATUS_COLORS } from "../../../lib/status";

export const metadata = { title: "Задача" };

const statusLabel = (value: string | null) => STATUS_LABELS[value as TaskStatus] ?? "—";
const dateLabel = (value: string | null) => (isDateStr(value) ? formatDateStr(value) : "без срока");

function describeEvent({ type, oldValue, newValue }: TaskEvent): string {
  switch (type) {
    case "CREATED": return "создал(а) задачу";
    case "TITLE": return `изменил(а) название: «${oldValue}» → «${newValue}»`;
    case "STATUS": return `изменил(а) статус: ${statusLabel(oldValue)} → ${statusLabel(newValue)}`;
    case "ASSIGNEE": return `изменил(а) исполнителя: ${oldValue ?? "не назначен"} → ${newValue ?? "не назначен"}`;
    case "PROJECT": return `изменил(а) проект: ${oldValue ?? "без проекта"} → ${newValue ?? "без проекта"}`;
    case "DEADLINE": return `изменил(а) срок: ${dateLabel(oldValue)} → ${dateLabel(newValue)}`;
  }
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      project: true,
      assignee: true,
      creator: true,
      blockers: { orderBy: { createdAt: "desc" }, include: { reportedBy: true, helper: true, resolvedBy: true } },
      comments: { orderBy: { createdAt: "asc" }, include: { author: true } },
      events: { orderBy: { createdAt: "desc" }, include: { actor: true } },
    },
  });
  // Чужая задача неотличима от несуществующей
  if (!task || !canViewTask(user, task)) notFound();

  const canManage = canManageTask(user, task);
  const timezone = safeTimezone(user.timezone);
  const [people, projects] = canManage ? await Promise.all([listPeople({ id: { not: user.id } }), listTaskProjects(user)]) : [[], []];

  return (
    <div className="max-w-4xl">
      <BackLink href="/my-tasks">К моим задачам</BackLink>
      <header className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight min-w-0 max-w-2xl break-words">{task.title}</h1>
        {canManage
          ? (
            <div className="flex flex-wrap items-center gap-2">
              <StatusSelect taskId={task.id} title={task.title} currentStatus={task.status} helpers={people} />
              <EditTaskButton task={pickEditable(task)} projects={projects} />
            </div>
          )
          : (
            <span className="flex items-center gap-2">
              <span className={`badge ${STATUS_COLORS[task.status]}`}>{STATUS_LABELS[task.status]}</span>
              <Hint about="Почему нельзя изменить статус">Статус меняют исполнитель, руководитель проекта и администратор. Ты видишь задачу, потому что поставил(а) её.</Hint>
            </span>
          )}
      </header>

      <dl className="card p-5 mb-6 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 text-sm">
        <Detail label="Проект">{task.project?.name ?? "Без проекта"}</Detail>
        <Detail label="Исполнитель">{task.assignee?.name ?? "Не назначен"}</Detail>
        <Detail label="Срок">
          {task.deadline ? <DeadlineBadge task={task} today={toDateStr(new Date(), timezone)} /> : "Не указан"}
        </Detail>
        <Detail label="Кто поставил">{task.creator?.name ?? "Неизвестно"}</Detail>
        <Detail label="Создана">{formatDateTime(task.createdAt, timezone)}</Detail>
        {task.completedAt && <Detail label="Выполнена">{formatDateTime(task.completedAt, timezone)}</Detail>}
      </dl>

      <div className="space-y-8">
        {task.blockers.length > 0 && (
          <section>
            <h2 className="flex items-center gap-2 mb-3 text-lg font-semibold">
              Препятствия
              <Hint about="Препятствия">Что мешает или мешало работать над задачей. Кнопка «Решено» снимает препятствие, и задачу можно продолжать.</Hint>
            </h2>
            <ul className="space-y-3 text-sm">
              {task.blockers.map((blocker) => (
                <li key={blocker.id} className={`p-4 rounded-xl border ${blocker.resolvedAt ? "bg-surface text-muted" : "bg-blocked-soft border-[#efc4c3]"}`}>
                  <div className="whitespace-pre-wrap break-words">{blocker.reason}</div>
                  <div className="text-xs text-muted mt-1">
                    {blocker.reportedBy?.name ?? "Неизвестно"}, {formatDateTime(blocker.createdAt, timezone)}
                    {blocker.helper && ` · может помочь: ${blocker.helper.name}`}
                    {blocker.resolvedAt && ` · снято ${formatDateTime(blocker.resolvedAt, timezone)}${blocker.resolvedBy ? ` (${blocker.resolvedBy.name})` : ""}`}
                  </div>
                  {!blocker.resolvedAt && canManage && (
                    <ActionForm action={resolveTaskBlocker} success="Препятствие снято" className="mt-3">
                      <input type="hidden" name="blockerId" value={blocker.id} />
                      <SubmitButton className="btn btn-small btn-secondary" icon={<Check />}>Решено</SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="mb-3 text-lg font-semibold">Комментарии</h2>
          <div className="card p-5">
            {task.comments.length > 0 && (
              <ul className="space-y-4 text-sm mb-5">
                {task.comments.map((comment) => (
                  <li key={comment.id} className="flex gap-3">
                    <Avatar name={comment.author?.name ?? "?"} />
                    <div className="min-w-0">
                      <div><b className="font-medium">{comment.author?.name ?? "Неизвестно"}</b> <span className="text-xs text-muted ml-1">{formatDateTime(comment.createdAt, timezone)}</span></div>
                      <div className="whitespace-pre-wrap break-words">{comment.text}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addTaskComment} success="Комментарий отправлен" resetOnSuccess className="space-y-3">
              <input type="hidden" name="taskId" value={task.id} />
              <textarea name="text" required maxLength={1000} rows={2} placeholder={task.comments.length > 0 ? "Написать комментарий" : "Комментариев пока нет. Напиши первый"} aria-label="Комментарий" className="field" />
              <SubmitButton icon={<Send />}>Отправить</SubmitButton>
            </ActionForm>
          </div>
        </section>

        <details className="group">
          <summary className="flex items-center gap-2 text-lg font-semibold">
            <History className="size-5 text-muted" />История изменений
            <span className="text-sm font-normal text-muted">{task.events.length}</span>
            <ChevronDown className="size-4 text-muted group-open:rotate-180 transition-transform" />
          </summary>
          <ul className="card p-5 mt-3 space-y-2.5 text-sm">
            {task.events.map((event) => (
              <li key={event.id} className="break-words">
                <span className="text-muted mr-2 tabular-nums">{formatDateTime(event.createdAt, timezone)}</span>
                <b className="font-medium">{event.actor?.name ?? "Система"}</b> {describeEvent(event)}
              </li>
            ))}
            {task.events.length === 0 && <li className="text-muted">Изменений ещё не было.</li>}
          </ul>
        </details>

        {canDeleteTask(user, task) && (
          <ConfirmButton
            action={deleteTask}
            fields={{ taskId: task.id, leave: "true" }}
            label="Удалить задачу"
            title={`Удалить задачу «${task.title}»?`}
            text="Вместе с ней исчезнут комментарии и история. Вернуть их не получится. Если работа закончена, лучше поставить статус «Выполнена»."
            success="Задача удалена"
          />
        )}
      </div>
    </div>
  );
}

/** Только поля формы: остальные данные исполнителя и автора в браузер не отдаём. */
const pickEditable = ({ id, title, projectId, project, assigneeId, assignee, deadline }: EditableTask) => ({
  id, title, projectId, project: project && { name: project.name }, assigneeId, assignee: assignee && { name: assignee.name }, deadline,
});

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted mb-0.5">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
