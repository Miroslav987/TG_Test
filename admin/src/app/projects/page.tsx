import { getSettings, isOverdue, prisma, toDateStr, visibleProjectsWhere, type Prisma } from "@standup/shared";
import { Archive, ArchiveRestore, ChevronDown, CircleCheck, Crown, FolderKanban, Plus, UserPlus, Users } from "lucide-react";
import {
  addUserToProject, createProject, deleteProject, removeUserFromProject, toggleProjectManager, toggleProjectStatus,
} from "../../actions/projects";
import { createTask } from "../../actions/tasks";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import ConfirmButton from "../../components/ConfirmButton";
import DialogButton from "../../components/Dialog";
import Hint from "../../components/Hint";
import { PersonOptions } from "../../components/PersonOptions";
import ProjectTaskItem from "../../components/ProjectTaskItem";
import { Avatar, EmptyState, Field, PageHeader } from "../../components/ui";
import { requireManager } from "../../lib/auth";
import { plural } from "../../lib/format";
import { listPeople, type PersonOption } from "../../lib/people";

export const metadata = { title: "Проекты" };

/** Если проектов больше, показываем их свёрнутыми, чтобы список помещался на экран. */
const MAX_OPEN = 3;

const projectInclude = {
  // Только нужные поля: данные участников уходят в браузер
  users: { select: { id: true, name: true }, orderBy: { name: "asc" } },
  managers: { select: { id: true } },
  tasks: { include: { assignee: { select: { id: true, name: true } } }, orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }] },
  _count: { select: { tasks: true, reports: true } },
} satisfies Prisma.ProjectInclude;

type Project = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

const HELP = [
  { title: "Начать проект", text: "Администратор создаёт проект и добавляет участников кнопкой «Состав». Исполнителем задачи можно назначить только участника." },
  { title: "Поручить задачу", text: "Нажми «Новая задача» в нужном проекте и выбери исполнителя. Бот пришлёт ему сообщение с кнопкой «Принял»." },
  { title: "Руководитель проекта", text: "Назначает задачи, видит отчёты и аналитику своего проекта и получает вечернюю сводку. Назначает руководителя администратор." },
  { title: "Архив", text: "Законченный проект лучше убрать в архив: он исчезнет из списков, но задачи и отчёты сохранятся. Вернуть его можно в любой момент." },
];

export default async function ProjectsPage() {
  const user = await requireManager();
  const { timezone } = await getSettings();
  const today = toDateStr(new Date(), timezone);
  const people = await listPeople();
  const projects = await prisma.project.findMany({ where: visibleProjectsWhere(user), include: projectInclude, orderBy: { name: "asc" } });

  const active = projects.filter(({ isActive }) => isActive);
  const archived = projects.filter(({ isActive }) => !isActive);
  const shared = { people, helpers: people.filter(({ id }) => id !== user.id), isAdmin: user.isAdmin, today, timezone };

  return (
    <>
      <PageHeader title="Проекты" description={user.isAdmin ? "Кто над чем работает. Здесь собирают команду и раздают задачи." : "Проекты, которыми ты руководишь: команда и задачи."} help={HELP}>
        {user.isAdmin && (
          <DialogButton label="Новый проект" icon={<Plus />} className="btn btn-primary" title="Новый проект" description="После создания добавь участников кнопкой «Состав».">
            <ActionForm action={createProject} success="Проект создан" className="space-y-4">
              <Field label="Название" htmlFor="project-name">
                <input id="project-name" name="name" required maxLength={100} autoFocus placeholder="Например: Сайт для клиента" className="field" />
              </Field>
              <SubmitButton>Создать проект</SubmitButton>
            </ActionForm>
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

function ProjectCard({ project, isOpen, people, helpers, isAdmin, today, timezone }: {
  project: Project;
  isOpen: boolean;
  people: PersonOption[];
  helpers: PersonOption[];
  isAdmin: boolean;
  today: string;
  timezone: string;
}) {
  const isMember = ({ id }: { id: string }) => project.users.some((member) => member.id === id);
  const isManagerOf = ({ id }: { id: string }) => project.managers.some((manager) => manager.id === id);
  const members = people.filter(isMember);
  const openTasks = project.tasks.filter(({ status }) => status !== "DONE");
  const doneTasks = project.tasks.filter(({ status }) => status === "DONE");
  const overdue = openTasks.filter((task) => isOverdue(task, today)).length;
  const canDelete = project._count.tasks === 0 && project._count.reports === 0;
  const renderTask = (task: Project["tasks"][number]) => (
    <ProjectTaskItem key={task.id} task={task} members={members} helpers={helpers} today={today} timezone={timezone} />
  );
  const field = (name: string) => `${name}-${project.id}`;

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
          {project.users.length === 0 && <span className="text-sm text-muted">Пока никого. {isAdmin && "Добавь людей кнопкой «Состав»."}</span>}
          {isAdmin && project.isActive && (
            <DialogButton label="Состав" icon={<Users />} className="btn btn-small btn-secondary" title="Команда проекта" description={project.name}>
              <MembersEditor project={project} available={people.filter((person) => !isMember(person))} isManagerOf={isManagerOf} />
            </DialogButton>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t">
          <h3 className="flex items-center gap-2 font-semibold">
            Задачи
            <Hint about="Принял(а) и не принял(а)">Когда задачу поручают, бот присылает исполнителю кнопку «Принял». Пока её не нажали, задача отмечена «Ещё не принял(а)».</Hint>
          </h3>
          {project.isActive && (
            <DialogButton label="Новая задача" icon={<Plus />} className="btn btn-small btn-primary" title="Новая задача" description={project.name}>
              <ActionForm action={createTask} success="Задача добавлена" className="space-y-4">
                <input type="hidden" name="projectId" value={project.id} />
                <Field label="Что нужно сделать" htmlFor={field("title")}>
                  <input id={field("title")} name="title" required maxLength={300} autoFocus className="field" />
                </Field>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Исполнитель" htmlFor={field("assignee")} hint="В списке только участники проекта. Рядом с именем видно, если человек сейчас отсутствует." note="Бот сразу пришлёт ему сообщение.">
                    <select id={field("assignee")} name="assigneeId" className="field">
                      <option value="">Без исполнителя</option>
                      <PersonOptions people={members} />
                    </select>
                  </Field>
                  <Field label="Срок" htmlFor={field("deadline")} note="Необязательно. Бот напомнит о нём заранее.">
                    <input id={field("deadline")} type="date" name="deadline" className="field" />
                  </Field>
                </div>
                <SubmitButton>Добавить задачу</SubmitButton>
              </ActionForm>
            </DialogButton>
          )}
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

function MembersEditor({ project, available, isManagerOf }: {
  project: Project;
  available: PersonOption[];
  isManagerOf: (person: { id: string }) => boolean;
}) {
  const ids = (userId: string) => (
    <>
      <input type="hidden" name="projectId" value={project.id} />
      <input type="hidden" name="userId" value={userId} />
    </>
  );
  return (
    <>
      {available.length > 0 && (
        // key: после добавления список сбрасывается на первую строку
        <ActionForm key={available.length} action={addUserToProject} success="Участник добавлен" keepOpen className="flex flex-wrap items-end gap-3 mb-5">
          <input type="hidden" name="projectId" value={project.id} />
          <Field label="Добавить в команду" htmlFor={`member-${project.id}`} className="grow basis-52">
            <select id={`member-${project.id}`} name="userId" required className="field">
              <option value="">Выбери сотрудника</option>
              <PersonOptions people={available} />
            </select>
          </Field>
          <SubmitButton icon={<UserPlus />}>Добавить</SubmitButton>
        </ActionForm>
      )}
      <div className="flex items-center gap-2 mb-1 font-medium">
        Сейчас в команде
        <Hint about="Руководитель проекта">Руководитель назначает задачи, видит отчёты и аналитику этого проекта и получает вечернюю сводку. Их может быть несколько.</Hint>
      </div>
      <ul className="divide-y">
        {project.users.map((member) => (
          <li key={member.id} className="py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Avatar name={member.name} />
            <span className="grow min-w-32">
              <span className="block font-medium">{member.name}</span>
              <span className="block text-xs text-muted">{isManagerOf(member) ? "Руководитель" : "Участник"}</span>
            </span>
            <ActionForm action={toggleProjectManager} success={isManagerOf(member) ? "Больше не руководит проектом" : "Назначен(а) руководителем"} keepOpen>
              {ids(member.id)}
              <SubmitButton className="btn btn-small btn-secondary" icon={<Crown />}>{isManagerOf(member) ? "Снять" : "Сделать руководителем"}</SubmitButton>
            </ActionForm>
            <ActionForm action={removeUserFromProject} success="Убран(а) из проекта" keepOpen>
              {ids(member.id)}
              <SubmitButton className="btn btn-small btn-danger-quiet" aria-label={`Убрать ${member.name} из проекта`}>Убрать</SubmitButton>
            </ActionForm>
          </li>
        ))}
        {project.users.length === 0 && <li className="py-3 text-muted">Пока никого нет.</li>}
      </ul>
    </>
  );
}
