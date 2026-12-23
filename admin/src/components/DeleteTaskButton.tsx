"use client";
import { deleteTask } from "../actions/tasks";

export default function DeleteTaskButton({ taskId, title }: { taskId: string; title: string }) {
  return (
    <form
      action={deleteTask}
      className="mt-4 border-t pt-3"
      onSubmit={(e) => !confirm(`Точно удалить задачу "${title}" вместе с историей и комментариями?`) && e.preventDefault()}
    >
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="leave" value="true" />
      <button type="submit" className="text-xs text-red-600 hover:underline">🗑 Удалить задачу</button>
    </form>
  );
}
