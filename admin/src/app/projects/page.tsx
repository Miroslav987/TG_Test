import { getSettings, isOverdue, prisma, toDateStr, visibleProjectsWhere, type Prisma } from "@standup/shared";
import { Archive, ArchiveRestore, ChevronDown, CircleCheck, Crown, FolderKanban, Plus, Settings2 } from "lucide-react";
import { deleteProject, toggleProjectStatus } from "../../actions/projects";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import ConfirmButton from "../../components/ConfirmButton";
import DialogButton from "../../components/Dialog";
import Hint from "../../components/Hint";
import ProjectForm from "../../components/ProjectForm";
import ProjectTaskItem from "../../components/ProjectTaskItem";
import { NewTaskButton } from "../../components/TaskForm";
import { EmptyState, PageHeader } from "../../components/ui";
import { requireManager } from "../../lib/auth";
import { plural } from "../../lib/format";
import { findPeople, type PersonOption } from "../../lib/people";
import { listTaskProjects, type TaskProject } from "../../lib/projects";

export const metadata = { title: "Проекты" };

/** Если проектов больше, показываем их свёрнутыми, чтобы список помещался на экран. */
const MAX_OPEN = 3;

const projectInclude = {
  // Только нужные поля: данные участников уходят в браузер
  users: { select: { id: true, name: true }, orderBy: { name: "asc" } },
  managers: { select: { id: true } },
  tasks: { include: { project: { select: { name: true } }, assignee: { select: { id: true, name: true } } }, orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }] },
  _count: { select: { tasks: true, reports: true } },
} satisfies Prisma.ProjectInclude;

type Project = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

const HELP = [
  { title: "Начать проект", text: "Администратор нажимает «Новый проект», пишет название и отмечает всю команду сразу. Изменить её потом можно кнопкой «Название и команда»." },
  { title: "Поручить задачу", text: "Нажми «Новая задача» в нужном проекте и отметь исполнителей. Если их несколько, каждый получит свою задачу. Бот пришлёт сообщение с кнопкой «Принял»." },
  { title: "Руководитель проекта", text: "Назначает задачи, видит отчёты и аналитику своего проекта и получает вечернюю сводку. Администратор отмечает руководителей там же, где команду." },
  { title: "Архив", text: "Законченный проект лучше убрать в архив: он исчезнет из списков, но задачи и отчёты сохранятся. Вернуть его можно в любой момент." },
];

export default async function ProjectsPage() {
  const user = await requireManager();
  const { timezone } = await getSettings();
  const today = toDateStr(new Date(), timezone);
  const [people, projects, taskProjects] = await Promise.all([
    // Отключённые нужны, пока они числятся в команде: иначе их нельзя было бы из неё убрать
    findPeople({ OR: [{ isActive: true }, { projects: { some: {} } }] }),
    prisma.project.findMany({ where: visibleProjectsWhere(user), include: projectInclude, orderBy: { name: "asc" } }),
    listTaskProjects(user),
  ]);

  const active = projects.filter(({ isActive }) => isActive);
  const archived = projects.filter(({ isActive }) => !isActive);
  const activePeople = people.filter((person) => person.isActive);
  const shared = {
    people, taskProjects, helpers: activePeople.filter(({ id }) => id !== user.id), isAdmin: user.isAdmin, today, timezone,
  };

  return (
    <>
      <PageHeader title="Проекты" description={user.isAdmin ? "Кто над чем работает. Здесь собирают команду и раздают задачи." : "Проекты, которыми ты руководишь: команда и задачи."} help={HELP}>
        {user.isAdmin && (
          <DialogButton label="Новый проект" icon={<Plus />} className="btn btn-primary" title="Новый проект">
            <ProjectForm people={activePeople} />
          </DialogButton>
        )}
      </PageHeader>

      {active.length === 0 && (
        <EmptyState icon={FolderKanban} title="Активных проектов нет">
          {user.isAdmin ? "Создай первый проект кнопкой «Новый проект»." : "Когда администратор назначит тебя руководителем, проект появится здесь."}
        </EmptyState>
      )}
      <div className="space-y-4">
        {active.map((project) => <ProjectCard key={project.id} project={project} isOpen={active.length <= MAX_OPEN} {...shared} />)}
      </div>

      {archived.length > 0 && (
        <details className="group/archive mt-10">
          <summary className="flex items-center gap-2 mb-3 font-semibold text-muted hover:text-ink">
            <Archive className="size-[18px]" />Архив<span className="font-normal">{archived.length}</span>
            <ChevronDown className="size-4 group-open/archive:rotate-180 transition-transform" />
          </summary>
          <div className="space-y-4">
            {archived.map((project) => <ProjectCard key={project.id} project={project} isOpen={false} {...shared} />)}
          </div>
        </details>
      )}
    </>
  );
}

function ProjectCard({ project, isOpen, people, taskProjects, helpers, isAdmin, today, timezone }: {
  project: Project;
  isOpen: boolean;
  people: PersonOption[];
  taskProjects: TaskProject[];
  helpers: PersonOption[];
  isAdmin: boolean;
  today: string;
  timezone: string;
}) {
  const isManagerOf = ({ id }: { id: string }) => project.managers.some((manager) => manager.id === id);
  const openTasks = project.tasks.filter(({ status }) => status !== "DONE");
  const doneTasks = project.tasks.filter(({ status }) => status === "DONE");
  const overdue = openTasks.filter((task) => isOverdue(task, today)).length;
  const canDelete = project._count.tasks === 0 && project._count.reports === 0;
  const renderTask = (task: Project["tasks"][number]) => (
    <ProjectTaskItem key={task.id} task={task} projects={taskProjects} helpers={helpers} today={today} timezone={timezone} />
  );
  const memberIds = project.users.map(({ id }) => id);
  const openTasksOf: Record<string, number> = {};
  for (const { assigneeId } of openTasks) if (assigneeId) openTasksOf[assigneeId] = (openTasksOf[assigneeId] ?? 0) + 1;

  return (
    <details open={isOpen} className="group/project card">
      <summary className="flex items-center gap-4 p-5 rounded-xl hover:bg-sunken">
        <div className="min-w-0 grow">
          <h2 className="text-lg font-semibold leading-snug break-words">{project.name}</h2>
          <p className="flex flex-wrap gap-x-4 text-sm text-muted mt-0.5">
            <span>{plural(project.users.length, "участник", "участника", "участников")}</span>
            <span>{plural(openTasks.length, "открытая задача", "открытые задачи", "открытых задач")}</span>
            {overdue > 0 && <span className="font-medium text-blocked-ink">Просрочено: {overdue}</span>}
          </p>
        </div>
        <ChevronDown className="size-5 shrink-0 text-muted group-open/project:rotate-180 transition-transform" />
      </summary>

      <div className="px-5 pb-5">
        <div className="flex flex-wrap items-center gap-2 py-4 border-t">
          <span className="text-sm font-medium mr-1">Команда</span>
          {project.users.map((member) => (
            <span key={member.id} className={`badge text-sm py-1 ${isManagerOf(member) ? "bg-brand-soft text-brand-strong" : "bg-canvas"}`} title={isManagerOf(member) ? "Руководитель проекта" : undefined}>
              {isManagerOf(member) && <Crown aria-label="Руководитель" />}{member.name}
            </span>
          ))}
          {project.users.length === 0 && <span className="text-sm text-muted">Пока никого. {isAdmin && project.isActive && "Добавь людей кнопкой справа."}</span>}
          {isAdmin && project.isActive && (
            <DialogButton label="Название и команда" icon={<Settings2 />} className="btn btn-small btn-secondary" title="Название и команда" description={project.name}>
              <ProjectForm
                people={people.filter((person) => person.isActive || memberIds.includes(person.id))}
                project={{ id: project.id, name: project.name, memberIds, managerIds: project.managers.map(({ id }) => id), openTasks: openTasksOf }}
              />
            </DialogButton>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t">
          <h3 className="flex items-center gap-2 font-semibold">
            Задачи
            <Hint about="Принял(а) и не принял(а)">Когда задачу поручают, бот присылает исполнителю кнопку «Принял». Пока её не нажали, задача отмечена «Ещё не принял(а)».</Hint>
          </h3>
          {project.isActive && <NewTaskButton projects={taskProjects} projectId={project.id} className="btn btn-small btn-primary" />}
        </div>
        {openTasks.length > 0 ? <ul className="divide-y">{openTasks.map(renderTask)}</ul> : <p className="py-4 text-sm text-muted">Открытых задач нет.</p>}
        {doneTasks.length > 0 && (
          <details className="group/done mt-2">
            <summary className="inline-flex items-center gap-2 py-1 text-sm font-medium text-muted hover:text-ink">
              <CircleCheck className="size-4 text-done" />Выполненные<span className="font-normal">{doneTasks.length}</span>
              <ChevronDown className="size-4 group-open/done:rotate-180 transition-transform" />
            </summary>
            <ul className="divide-y">{doneTasks.map(renderTask)}</ul>
          </details>
        )}

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t">
            <ActionForm action={toggleProjectStatus} success={project.isActive ? "Проект в архиве" : "Проект снова активен"}>
              <input type="hidden" name="projectId" value={project.id} />
              <input type="hidden" name="isActive" value={String(project.isActive)} />
              <SubmitButton className="btn btn-small btn-secondary" icon={project.isActive ? <Archive /> : <ArchiveRestore />}>
                {project.isActive ? "Убрать в архив" : "Вернуть из архива"}
              </SubmitButton>
            </ActionForm>
            {canDelete && (
              <ConfirmButton
                action={deleteProject}
                fields={{ projectId: project.id }}
                title={`Удалить проект «${project.name}»?`}
                text="В проекте нет ни задач, ни отчётов, поэтому ничего важного не потеряется."
                success="Проект удалён"
              />
            )}
            <Hint about="Архив и удаление">
              Архив скрывает проект, но сохраняет его задачи и отчёты. {canDelete ? "Удалить можно только пустой проект, как этот." : "Удалить этот проект нельзя: в нём есть задачи или отчёты."}
            </Hint>
          </div>
        )}
      </div>
    </details>
  );
}
