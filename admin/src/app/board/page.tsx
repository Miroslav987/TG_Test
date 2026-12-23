import { ownTasksWhere, prisma, safeTimezone, toDateStr, visibleProjectsWhere, isManager } from "@standup/shared";
import Board from "../../components/Board";
import { NewTaskButton } from "../../components/TaskForm";
import { PageHeader, Tabs } from "../../components/ui";
import { requireUser } from "../../lib/auth";
import { listPeople } from "../../lib/people";
import { listTaskProjects } from "../../lib/projects";

/** Сколько дней выполненная задача остаётся на доске. */
const DONE_DAYS = 14;

export const metadata = { title: "Доска" };

const HELP = [
  { title: "Добавить задачу", text: "Нажми «Новая задача». Руководитель проекта может поручить её сразу нескольким участникам." },
  { title: "Переместить задачу", text: "На компьютере перетащи карточку мышью в другой столбец. На телефоне нажми на цветной статус внизу карточки и выбери новый." },
  { title: "Четыре столбца", text: "«К выполнению» — ещё не начато. «В работе» — делается сейчас. «Заблокирована» — что-то мешает. «Выполнена» — готово." },
  { title: "Заблокировать задачу", text: "При переносе в «Заблокирована» нужно написать причину. Можно выбрать, кто поможет: бот напишет этому человеку." },
  { title: "Куда деваются готовые", text: `Выполненные задачи остаются на доске ${DONE_DAYS} дней, а потом скрываются. Из отчётов они не пропадают.` },
];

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

  const [tasks, helpers, taskProjects] = await Promise.all([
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
    listTaskProjects(user),
  ]);

  return (
    <>
      <PageHeader
        title="Доска"
        description={project ? `${project.name}: задачи всех участников.` : "Твои задачи по столбцам: от новых к выполненным."}
        help={HELP}
      >
        {/* key: на другой вкладке проект новой задачи тоже другой */}
        <NewTaskButton key={project?.id} projects={taskProjects} projectId={project?.id} />
      </PageHeader>
      {projects.length > 0 && (
        <div className="mb-5">
          <Tabs
            label="Чьи задачи показать"
            items={[
              { href: "/board", label: "Мои задачи", isActive: !project },
              ...projects.map(({ id, name }) => ({ href: `/board?project=${id}`, label: name, isActive: id === project?.id })),
            ]}
          />
        </div>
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
    </>
  );
}
