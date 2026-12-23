import Link from "next/link";
import { ownTasksWhere, prisma, safeTimezone, toDateStr, visibleProjectsWhere, isManager } from "@standup/shared";
import Board from "../../components/Board";
import { requireUser } from "../../lib/auth";
import { listPeople } from "../../lib/people";

/** Сколько дней выполненная задача остаётся на доске. */
const DONE_DAYS = 14;

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const user = await requireUser();
  const { project: requested } = await searchParams;
  const projects = isManager(user)
    ? await prisma.project.findMany({
      where: { isActive: true, ...visibleProjectsWhere(user) }, select: { id: true, name: true }, orderBy: { name: "asc" },
    })
    : [];
  // Только из доступных: чужой проект из адресной строки не откроется
  const project = projects.find(({ id }) => id === requested);

  const [tasks, helpers] = await Promise.all([
    prisma.task.findMany({
      where: {
        AND: [
          project ? { projectId: project.id } : ownTasksWhere(user.id),
          { OR: [{ status: { not: "DONE" } }, { completedAt: { gte: new Date(Date.now() - DONE_DAYS * 864e5) } }] },
        ],
      },
      select: {
        id: true, title: true, status: true, deadline: true,
        project: { select: { name: true } },
        assignee: { select: { name: true } },
        blockers: { where: { resolvedAt: null }, select: { reason: true } },
      },
      orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    }),
    listPeople({ id: { not: user.id } }),
  ]);

  const tab = (isActive: boolean) =>
    `px-3 py-1.5 border rounded ${isActive ? "bg-blue-100 text-blue-700 border-blue-300" : "bg-white hover:bg-gray-50"}`;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">Доска</h1>
      {projects.length > 0 && (
        <nav className="flex flex-wrap gap-2 mb-4 text-sm" aria-label="Чьи задачи показать">
          <Link href="/board" className={tab(!project)}>Мои задачи</Link>
          {projects.map(({ id, name }) => <Link key={id} href={`/board?project=${id}`} className={tab(id === project?.id)}>{name}</Link>)}
        </nav>
      )}
      <Board
        tasks={tasks.map(({ project: taskProject, assignee, blockers, ...task }) => ({
          ...task,
          // На доске проекта важно, чья задача, а на своей — из какого она проекта
          caption: project ? assignee?.name ?? "Не назначен" : taskProject?.name ?? "Без проекта",
          blocker: blockers[0]?.reason ?? null,
        }))}
        helpers={helpers}
        today={toDateStr(new Date(), safeTimezone(user.timezone))}
      />
      <p className="text-xs text-gray-500 mt-3">Выполненные задачи остаются на доске {DONE_DAYS} дней.</p>
    </div>
  );
}
