import Link from "next/link";
import { ownTasksWhere, prisma, safeTimezone, toDateStr, type Prisma } from "@standup/shared";
import { listPeople, type PersonOption } from "../lib/people";
import DeadlineBadge from "./DeadlineBadge";
import StatusSelect from "./StatusSelect";

/** Сколько последних выполненных задач показывать под открытыми. */
const MAX_DONE = 50;

const NO_PROJECT = "Без проекта";

type ListedTask = Prisma.TaskGetPayload<{ include: { project: true; blockers: true } }>;

/** Задачи сотрудника: открытые по проектам, ниже — недавно выполненные. */
export default async function TaskListView({ user }: { user: { id: string; timezone: string } }) {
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

  if (open.length + done.length === 0) {
    return <p className="text-gray-500 bg-white p-6 rounded-lg border">Задач пока нет.</p>;
  }

  const grouped = new Map<string, ListedTask[]>();
  for (const task of open) {
    const name = task.project?.name ?? NO_PROJECT;
    grouped.set(name, [...(grouped.get(name) ?? []), task]);
  }
  const names = [...grouped.keys()].sort((a, b) =>
    Number(a === NO_PROJECT) - Number(b === NO_PROJECT) || a.localeCompare(b));

  return (
    <div className="space-y-6">
      {open.length === 0 && <p className="text-gray-500 bg-white p-6 rounded-lg border">Открытых задач нет 🎉</p>}
      {names.map((name) => (
        <div key={name} className="bg-white border rounded-lg shadow-sm overflow-hidden">
          <div className="bg-gray-50 border-b px-4 py-3">
            <h3 className="font-bold text-gray-800">{name === NO_PROJECT ? "📋" : "📂"} {name}</h3>
          </div>
          <div className="p-4 space-y-3">
            {grouped.get(name)!.map((task) => <TaskRow key={task.id} task={task} today={today} people={people} />)}
          </div>
        </div>
      ))}
      {done.length > 0 && (
        <details className="bg-white border rounded-lg shadow-sm overflow-hidden">
          <summary className="bg-gray-50 px-4 py-3 cursor-pointer font-bold text-gray-700">
            ✅ Недавно выполненные ({done.length})
          </summary>
          <div className="p-4 space-y-3">
            {done.map((task) => <TaskRow key={task.id} task={task} today={today} people={people} />)}
          </div>
        </details>
      )}
    </div>
  );
}

function TaskRow({ task, today, people }: { task: ListedTask; today: string; people: PersonOption[] }) {
  return (
    <div className="text-sm p-3 border rounded flex flex-col md:flex-row justify-between items-start md:items-center bg-gray-50 gap-4">
      <div>
        <Link href={`/tasks/${task.id}`} className="font-medium text-gray-900 hover:text-blue-600">{task.title}</Link>
        <div className="mt-1"><DeadlineBadge task={task} today={today} /></div>
        {task.blockers[0] && <div className="text-xs text-red-700 mt-1">⛔ {task.blockers[0].reason}</div>}
      </div>
      <StatusSelect taskId={task.id} currentStatus={task.status} helpers={people} />
    </div>
  );
}
