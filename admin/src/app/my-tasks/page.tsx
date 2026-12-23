import { prisma } from "@standup/shared";
import { Plus } from "lucide-react";
import { createTask } from "../../actions/tasks";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import TaskListView from "../../components/TaskListView";
import { Field, PageHeader } from "../../components/ui";
import { requireUser } from "../../lib/auth";

export const metadata = { title: "Мои задачи" };

const HELP = [
  { title: "Добавить задачу", text: "Напиши, что нужно сделать, и нажми «Добавить». Проект и срок указывать необязательно. Ещё быстрее написать боту: «сделать макет до пятницы»." },
  { title: "Отметить выполненной", text: "Нажми на цветной статус справа от задачи и выбери «Выполнена». Задача переместится вниз, в «Недавно выполненные»." },
  { title: "Если что-то мешает", text: "Выбери статус «Заблокирована», напиши причину и отметь, кто может помочь. Бот сразу напишет этому человеку." },
  { title: "Подробности задачи", text: "Нажми на название: откроются комментарии и история изменений. Там же можно поменять срок, проект и название." },
  { title: "Напоминания", text: "О сроке бот напомнит в последний рабочий день перед ним и в сам день." },
];

export default async function MyTasksPage() {
  const user = await requireUser();
  const projects = await prisma.project.findMany({
    where: { isActive: true, users: { some: { id: user.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" },
  });
  return (
    <>
      <PageHeader title="Мои задачи" description="Всё, что поручили тебе и что ты записал(а) для себя." help={HELP} />
      <ActionForm action={createTask} success="Задача добавлена" resetOnSuccess className="card p-4 sm:p-5 mb-8">
        {/* Руководитель иначе создал бы в проекте задачу без исполнителя */}
        <input type="hidden" name="assigneeIds" value={user.id} />
        <div className="grid sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_13rem_10rem_auto] gap-3 items-end">
          <Field label="Новая задача" htmlFor="title" className="sm:col-span-2 lg:col-span-1">
            <input id="title" name="title" required maxLength={300} placeholder="Что нужно сделать?" className="field" />
          </Field>
          <Field label="Проект" htmlFor="projectId" hint="Здесь только проекты, в которых ты участвуешь. Личную задачу оставь без проекта.">
            <select id="projectId" name="projectId" defaultValue="" className="field">
              <option value="">Без проекта</option>
              {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Field label="Срок" htmlFor="deadline">
            <input id="deadline" type="date" name="deadline" className="field" />
          </Field>
          <SubmitButton icon={<Plus />}>Добавить</SubmitButton>
        </div>
      </ActionForm>
      <TaskListView user={user} emptyText="Добавь задачу в форме выше или напиши её боту." />
    </>
  );
}
