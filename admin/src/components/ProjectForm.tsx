"use client";
import { useState } from "react";
import { createProject, updateProject } from "../actions/projects";
import type { PersonOption } from "../lib/people";
import ActionForm, { SubmitButton } from "./ActionForm";
import HandOverField from "./HandOverField";
import PeoplePicker from "./PeoplePicker";
import { Field } from "./ui";

export interface EditableProject {
  id: string;
  name: string;
  memberIds: string[];
  managerIds: string[];
  /** Сколько открытых задач проекта у каждого исполнителя. */
  openTasks: Record<string, number>;
}

/** Название и вся команда проекта сразу. */
export default function ProjectForm({ people, project }: { people: PersonOption[]; project?: EditableProject }) {
  const [selected, setSelected] = useState(project?.memberIds ?? []);
  const field = (name: string) => `${name}-${project?.id ?? "new"}`;
  const leftTasks = (project?.memberIds ?? [])
    .filter((id) => !selected.includes(id))
    .reduce((sum, id) => sum + (project!.openTasks[id] ?? 0), 0);

  return (
    <ActionForm action={project ? updateProject : createProject} success={project ? "Проект сохранён" : "Проект создан"} className="space-y-5">
      {project && <input type="hidden" name="projectId" value={project.id} />}
      <Field label="Название" htmlFor={field("name")}>
        <input id={field("name")} name="name" required maxLength={100} autoFocus={!project} defaultValue={project?.name} placeholder="Например: Сайт для клиента" className="field" />
      </Field>
      <PeoplePicker
        label="Команда"
        hint="Отметь всех, кто работает над проектом. Руководитель назначает задачи, видит отчёты и аналитику проекта и получает вечернюю сводку. Руководителей может быть несколько."
        name="userIds"
        people={people}
        defaultSelected={project?.memberIds}
        defaultManagers={project?.managerIds ?? []}
        onChange={setSelected}
        emptyText="Сотрудников пока нет."
      />
      {leftTasks > 0 && (
        <HandOverField id={field("hand-over")} count={leftTasks} people={people.filter(({ id, isActive }) => isActive && selected.includes(id))} />
      )}
      <SubmitButton>{project ? "Сохранить" : "Создать проект"}</SubmitButton>
    </ActionForm>
  );
}
