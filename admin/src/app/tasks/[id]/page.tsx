import { notFound } from "next/navigation";
import {
  canManageTask, canViewTask, formatDateStr, isDateStr, managesProject, prisma, safeTimezone, STATUS_LABELS, toDateStr,
  type TaskEvent, type TaskStatus,
} from "@standup/shared";
import { addTaskComment, resolveTaskBlocker } from "../../../actions/tasks";
import DeadlineBadge from "../../../components/DeadlineBadge";
import DeleteTaskButton from "../../../components/DeleteTaskButton";
import StatusSelect, { STATUS_COLORS } from "../../../components/StatusSelect";
import { requireUser } from "../../../lib/auth";
import { formatDateTime } from "../../../lib/format";
import { listPeople } from "../../../lib/people";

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
  const people = canManage ? await listPeople({ id: { not: user.id } }) : [];

  return (
    <div className="space-y-6">
      <div className="bg-white border rounded-lg shadow-sm p-6">
        <div className="flex flex-wrap justify-between items-start gap-4">
          <h1 className="text-2xl font-bold text-gray-900">{task.title}</h1>
          {canManage
            ? <StatusSelect taskId={task.id} currentStatus={task.status} helpers={people} />
            : <span className={`text-xs px-2 py-1 rounded font-medium ${STATUS_COLORS[task.status]}`}>{STATUS_LABELS[task.status]}</span>}
        </div>
        <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
          <Detail label="Проект">{task.project?.name ?? "Без проекта"}</Detail>
          <Detail label="Исполнитель">{task.assignee?.name ?? "Не назначен"}</Detail>
          <Detail label="Поставил(а)">{task.creator?.name ?? "Неизвестно"}</Detail>
          <Detail label="Срок">
            {task.deadline ? <DeadlineBadge task={task} today={toDateStr(new Date(), timezone)} /> : "Не указан"}
          </Detail>
          <Detail label="Создана">{formatDateTime(task.createdAt, timezone)}</Detail>
          {task.completedAt && <Detail label="Выполнена">{formatDateTime(task.completedAt, timezone)}</Detail>}
        </dl>
        {canManage && managesProject(user, task.projectId) && <DeleteTaskButton taskId={task.id} title={task.title} />}
      </div>

      {task.blockers.length > 0 && (
        <section className="bg-white border rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-bold mb-3">Препятствия</h2>
          <ul className="space-y-3 text-sm">
            {task.blockers.map((blocker) => (
              <li key={blocker.id} className={`p-3 border rounded ${blocker.resolvedAt ? "bg-gray-50 text-gray-500" : "bg-red-50 border-red-200"}`}>
                <div className="whitespace-pre-wrap">{blocker.reason}</div>
                <div className="text-xs text-gray-500 mt-1">
                  {blocker.reportedBy?.name ?? "Неизвестно"}, {formatDateTime(blocker.createdAt, timezone)}
                  {blocker.helper && ` · может помочь: ${blocker.helper.name}`}
                  {blocker.resolvedAt && ` · снято ${formatDateTime(blocker.resolvedAt, timezone)}${blocker.resolvedBy ? ` (${blocker.resolvedBy.name})` : ""}`}
                </div>
                {!blocker.resolvedAt && canManage && (
                  <form action={resolveTaskBlocker} className="mt-2">
                    <input type="hidden" name="blockerId" value={blocker.id} />
                    <button type="submit" className="text-xs bg-green-600 text-white px-3 py-1 rounded hover:bg-green-700">✅ Решено</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border rounded-lg shadow-sm p-6">
        <h2 className="text-lg font-bold mb-3">Комментарии</h2>
        <ul className="space-y-3 text-sm mb-4">
          {task.comments.map((comment) => (
            <li key={comment.id} className="p-3 bg-gray-50 border rounded">
              <div className="text-xs text-gray-500 mb-1">{comment.author?.name ?? "Неизвестно"}, {formatDateTime(comment.createdAt, timezone)}</div>
              <div className="whitespace-pre-wrap">{comment.text}</div>
            </li>
          ))}
          {task.comments.length === 0 && <li className="text-gray-500">Комментариев пока нет.</li>}
        </ul>
        <form action={addTaskComment} className="flex flex-col sm:flex-row gap-2">
          <input type="hidden" name="taskId" value={task.id} />
          <textarea name="text" required maxLength={1000} rows={2} placeholder="Написать комментарий" aria-label="Комментарий" className="flex-1 p-2 border rounded text-sm" />
          <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700 self-start">Отправить</button>
        </form>
      </section>

      <section className="bg-white border rounded-lg shadow-sm p-6">
        <h2 className="text-lg font-bold mb-3">История</h2>
        <ul className="space-y-2 text-sm">
          {task.events.map((event) => (
            <li key={event.id}>
              <span className="text-gray-500 mr-2">{formatDateTime(event.createdAt, timezone)}</span>
              <b className="font-medium">{event.actor?.name ?? "Система"}</b> {describeEvent(event)}
            </li>
          ))}
          {task.events.length === 0 && <li className="text-gray-500">Изменений ещё не было.</li>}
        </ul>
      </section>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="text-gray-500">{label}:</dt>
      <dd className="text-gray-900">{children}</dd>
    </div>
  );
}
