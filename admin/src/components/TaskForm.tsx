"use client";
import { useState } from "react";
import { deadlineToStr } from "@standup/shared/dates";
import { Pencil, Plus } from "lucide-react";
import { createTask, updateTask } from "../actions/tasks";
import type { TaskProject } from "../lib/projects";
import ActionForm, { SubmitButton } from "./ActionForm";
import DialogButton from "./Dialog";
import PeoplePicker from "./PeoplePicker";
import { PersonOptions } from "./PersonOptions";
import { Field } from "./ui";

export interface EditableTask {
  id: string;
  title: string;
  projectId: string | null;
  project: { name: string } | null;
  assigneeId: string | null;
  assignee: { name: string } | null;
  deadline: Date | null;
}

/** Окно новой задачи. Руководитель может поручить её сразу нескольким людям. */
export function NewTaskButton({ projects, projectId = "", assigneeId, className = "btn btn-primary" }: {
  projects: TaskProject[];
  /** Проект, выбранный заранее. */
  projectId?: string;
  /** Исполнитель, выбранный заранее. */
  assigneeId?: string;
  className?: string;
}) {
  return (
    <DialogButton label="Новая задача" icon={<Plus />} className={className} title="Новая задача">
      <NewTaskForm projects={projects} initialProjectId={projectId} assigneeId={assigneeId} />
    </DialogButton>
  );
}

function NewTaskForm({ projects, initialProjectId, assigneeId }: { projects: TaskProject[]; initialProjectId: string; assigneeId?: string }) {
  const [projectId, setProjectId] = useState(initialProjectId);
  const preselected = assigneeId ? [assigneeId] : [];
  const [assignees, setAssignees] = useState(preselected);
  const project = projects.find(({ id }) => id === projectId);

  return (
    <ActionForm action={createTask} success={assignees.length > 1 ? "Задачи добавлены" : "Задача добавлена"} className="space-y-5">
      <Field label="Что нужно сделать" htmlFor="new-task-title">
        <input id="new-task-title" name="title" required maxLength={300} autoFocus className="field" />
      </Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Проект" htmlFor="new-task-project">
          <select
            id="new-task-project"
            name="projectId"
            value={projectId}
            onChange={(e) => { setProjectId(e.target.value); setAssignees(preselected); }}
            className="field"
          >
            {/* Задачу другому человеку без проекта поручить нельзя */}
            {!assigneeId && <option value="">Без проекта, личная</option>}
            {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <Field label="Срок" htmlFor="new-task-deadline" note="Необязательно. Бот напомнит о нём заранее.">
          <input id="new-task-deadline" type="date" name="deadline" className="field" />
        </Field>
      </div>
      {project?.canAssign ? (
        <div>
          <PeoplePicker
            // У каждого проекта своя команда, поэтому выбор начинается заново
            key={project.id}
            label="Исполнители"
            hint="Здесь только участники проекта. Бот сразу напишет каждому, кого отметишь."
            name="assigneeIds"
            people={project.members}
            defaultSelected={preselected}
            onChange={setAssignees}
            emptyText="В проекте пока нет участников. Их добавляет администратор на странице «Проекты»."
          />
          <p className="mt-1.5 text-xs text-muted">
            {assignees.length > 1
              ? `Получится отдельных задач: ${assignees.length}. У каждого человека будет своя, со своим статусом.`
              : "Можно отметить нескольких или никого: тогда исполнителя назначишь позже."}
          </p>
        </div>
      ) : <p className="text-sm text-muted">Задача появится в твоём списке.</p>}
      <SubmitButton>{assignees.length > 1 ? "Добавить задачи" : "Добавить задачу"}</SubmitButton>
    </ActionForm>
  );
}

/** Окно правки: доступно всем, кто может управлять задачей. Исполнителя меняет только руководитель проекта. */
export function EditTaskButton({ task, projects, children }: {
  task: EditableTask;
  projects: TaskProject[];
  /** Что показать под формой, например удаление. */
  children?: React.ReactNode;
}) {
  return (
    <DialogButton label="Изменить" icon={<Pencil />} className="btn btn-small btn-secondary" title="Изменить задачу">
      <EditTaskForm task={task} projects={projects} />
      {children}
    </DialogButton>
  );
}

function EditTaskForm({ task, projects }: { task: EditableTask; projects: TaskProject[] }) {
  const [projectId, setProjectId] = useState(task.projectId ?? "");
  const project = projects.find(({ id }) => id === projectId);
  const members = project?.members ?? [];
  // Исполнителя могли убрать из проекта: оставляем его в списке, чтобы правка не сбросила его молча
  const isFormerMember = task.assignee && projectId === task.projectId && !members.some(({ id }) => id === task.assigneeId);
  const field = (name: string) => `${name}-${task.id}`;

  return (
    <ActionForm action={updateTask} success="Задача сохранена" className="space-y-4">
      <input type="hidden" name="taskId" value={task.id} />
      <Field label="Название" htmlFor={field("title")}>
        <input id={field("title")} name="title" defaultValue={task.title} required maxLength={300} className="field" />
      </Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Проект" htmlFor={field("project")}>
          <select id={field("project")} name="projectId" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="field">
            <option value="">Без проекта, личная</option>
            {/* Архивного или чужого проекта в списке нет, но задача может лежать в нём */}
            {task.projectId && !projects.some(({ id }) => id === task.projectId) && <option value={task.projectId}>{task.project?.name}</option>}
            {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <Field label="Срок" htmlFor={field("deadline")}>
          <input id={field("deadline")} type="date" name="deadline" defaultValue={task.deadline ? deadlineToStr(task.deadline) : ""} className="field" />
        </Field>
        {project?.canAssign && (
          <Field label="Исполнитель" htmlFor={field("assignee")} note="Новому исполнителю бот пришлёт сообщение." className="sm:col-span-2">
            <select
              key={projectId}
              id={field("assignee")}
              name="assigneeId"
              defaultValue={isFormerMember || members.some(({ id }) => id === task.assigneeId) ? task.assigneeId ?? "" : ""}
              className="field"
            >
              <option value="">Без исполнителя</option>
              {isFormerMember && <option value={task.assigneeId!}>{task.assignee!.name} (не в проекте)</option>}
              <PersonOptions people={members} />
            </select>
          </Field>
        )}
      </div>
      <SubmitButton>Сохранить</SubmitButton>
    </ActionForm>
  );
}
