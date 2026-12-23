import { prisma } from "@standup/shared";
import { createOwnTask } from "../../actions/tasks";
import TaskListView from "../../components/TaskListView";
import { requireUser } from "../../lib/auth";

export default async function MyTasksPage() {
  const user = await requireUser();
  const projects = await prisma.project.findMany({
    where: { isActive: true, users: { some: { id: user.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" },
  });
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6 text-gray-900">Мои задачи</h1>
      <form action={createOwnTask} className="bg-white border rounded-lg shadow-sm p-4 mb-6 flex flex-wrap gap-2 text-sm">
        <input name="title" required maxLength={300} placeholder="Новая задача для себя" aria-label="Название задачи" className="p-2 border rounded grow basis-60 min-w-0" />
        <select name="projectId" defaultValue="" aria-label="Проект" className="p-2 border rounded min-w-0 max-w-full">
          <option value="">Без проекта</option>
          {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
        <input type="date" name="deadline" aria-label="Срок" className="p-2 border rounded text-gray-500" />
        <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">Добавить</button>
      </form>
      <TaskListView user={user} />
    </div>
  );
}
