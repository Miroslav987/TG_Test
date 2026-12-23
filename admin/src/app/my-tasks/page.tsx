import TaskListView from "../../components/TaskListView";
import { requireUser } from "../../lib/auth";

export default async function MyTasksPage() {
  const user = await requireUser();
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6 text-gray-900">Мои задачи</h1>
      <TaskListView user={user} />
    </div>
  );
}
