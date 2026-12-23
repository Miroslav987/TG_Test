import Link from "next/link";
import { isOverdue, ownTasksWhere, prisma, safeTimezone, toDateStr, type Prisma } from "@standup/shared";
import { Ban, ChevronDown, CircleCheck, Folder, PartyPopper } from "lucide-react";
import { plural } from "../lib/format";
import { listPeople, type PersonOption } from "../lib/people";
import DeadlineBadge from "./DeadlineBadge";
import StatusSelect from "./StatusSelect";
import { EmptyState } from "./ui";

/** Сколько последних выполненных задач показывать под открытыми. */
const MAX_DONE = 50;

const NO_PROJECT = "Без проекта";

type ListedTask = Prisma.TaskGetPayload<{ include: { project: true; blockers: true } }>;

/** Задачи сотрудника: открытые по проектам, ниже — недавно выполненные. */
export default async function TaskListView({ user, emptyText }: { user: { id: string; timezone: string }; emptyText: string }) {
  const include = { project: true, blockers: { where: { resolvedAt: null } } };
  const [open, done, people] = await Promise.all([
    prisma.task.findMany({
      where: { status: { not: "DONE" }, ...ownTasksWhere(user.id) },
      include,
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    }),
    prisma.task.findMany({
      where: { status: "DONE", ...ownTasksWhere(user.id) },
      include,
      orderBy: { completedAt: { sort: "desc", nulls: "last" } },
      take: MAX_DONE,
    }),
    listPeople({ id: { not: user.id } }),
  ]);
  const today = toDateStr(new Date(), safeTimezone(user.timezone));

  const grouped = new Map<string, ListedTask[]>();
  for (const task of open) {
    const name = task.project?.name ?? NO_PROJECT;
    grouped.set(name, [...(grouped.get(name) ?? []), task]);
  }
  const names = [...grouped.keys()].sort((a, b) =>
    Number(a === NO_PROJECT) - Number(b === NO_PROJECT) || a.localeCompare(b));
  const overdue = open.filter((task) => isOverdue(task, today)).length;
  const blocked = open.filter(({ status }) => status === "BLOCKED").length;

  return (
    <div className="space-y-6">
      {open.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          <span>{plural(open.length, "открытая задача", "открытые задачи", "открытых задач")}</span>
          {overdue > 0 && <span className="text-blocked-ink font-medium">Просрочено: {overdue}</span>}
          {blocked > 0 && <span className="text-blocked-ink font-medium">Заблокировано: {blocked}</span>}
        </p>
      ) : (
        <EmptyState icon={PartyPopper} title={done.length > 0 ? "Все задачи выполнены" : "Задач пока нет"}>{emptyText}</EmptyState>
      )}
      {names.map((name) => (
        <section key={name}>
          <h2 className="flex items-center gap-2 mb-2 font-semibold"><Folder className="size-[18px] text-muted" />{name}</h2>
          <ul className="card divide-y">
            {grouped.get(name)!.map((task) => <TaskRow key={task.id} task={task} today={today} people={people} />)}
          </ul>
        </section>
      ))}
      {done.length > 0 && (
        <details className="group">
          <summary className="flex items-center gap-2 py-1 font-semibold text-muted hover:text-ink">
            <CircleCheck className="size-[18px] text-done" />Недавно выполненные
            <span className="font-normal">{done.length}</span>
            <ChevronDown className="size-4 group-open:rotate-180 transition-transform" />
          </summary>
          <ul className="card divide-y mt-2">
            {done.map((task) => <TaskRow key={task.id} task={task} today={today} people={people} />)}
          </ul>
        </details>
      )}
    </div>
  );
}

function TaskRow({ task, today, people }: { task: ListedTask; today: string; people: PersonOption[] }) {
  return (
    <li className="p-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 basis-64 grow">
        <Link href={`/tasks/${task.id}`} className="link">{task.title}</Link>
        {task.deadline && <div className="mt-1"><DeadlineBadge task={task} today={today} /></div>}
        {task.blockers[0] && (
          <div className="flex gap-1.5 mt-1.5 text-sm text-blocked-ink"><Ban className="size-4 mt-0.5 shrink-0" />{task.blockers[0].reason}</div>
        )}
      </div>
      <StatusSelect taskId={task.id} title={task.title} currentStatus={task.status} helpers={people} />
    </li>
  );
}
