"use client";
import { useState } from "react";
import Link from "next/link";
import type { Task } from "@standup/shared";
import { deadlineToStr } from "@standup/shared/dates";
import { deleteTask, updateTask } from "../actions/tasks";
import { formatDateTime } from "../lib/format";
import type { PersonOption } from "../lib/people";
import DeadlineBadge from "./DeadlineBadge";
import { PersonOptions } from "./PersonOptions";
import StatusSelect from "./StatusSelect";

export default function ProjectTaskItem({ task, members, helpers, today, timezone }: {
  task: Task & { assignee: { id: string; name: string } | null };
  members: PersonOption[];
  helpers: PersonOption[];
  today: string;
  timezone: string;
}) {
  const [isEditing, setIsEditing] = useState(false);

  if (isEditing) {
    // Исполнителя могли убрать из проекта: оставляем его в списке, чтобы правка не сбросила его молча
    const isFormerMember = task.assignee && !members.some(({ id }) => id === task.assigneeId);
    return (
      <form action={async (fd) => { await updateTask(fd); setIsEditing(false); }} className="bg-gray-50 p-3 border rounded text-sm space-y-2 mb-2">
        <input type="hidden" name="taskId" value={task.id} />
        <input name="title" defaultValue={task.title} required maxLength={300} aria-label="Название" className="w-full p-1.5 border rounded" />
        <div className="flex gap-2 flex-wrap">
          <select name="assigneeId" defaultValue={task.assigneeId ?? ""} aria-label="Исполнитель" className="p-1.5 border rounded flex-1 min-w-0">
            <option value="">Без исполнителя</option>
            {isFormerMember && <option value={task.assignee!.id}>{task.assignee!.name} (не в проекте)</option>}
            <PersonOptions people={members} />
          </select>
          <input type="date" name="deadline" aria-label="Срок" defaultValue={task.deadline ? deadlineToStr(task.deadline) : ""} className="p-1.5 border rounded text-gray-500" />
        </div>
        <div className="flex gap-2 mt-2">
          <button type="submit" className="bg-blue-600 text-white px-3 py-1.5 rounded hover:bg-blue-700">Сохранить</button>
          <button type="button" onClick={() => setIsEditing(false)} className="bg-gray-200 text-gray-700 px-3 py-1.5 rounded hover:bg-gray-300">Отмена</button>
        </div>
      </form>
    );
  }

  return (
    <div className="text-sm p-3 border rounded flex flex-col bg-gray-50 mb-2">
      <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
        <div>
          <Link href={`/tasks/${task.id}`} className="font-medium text-gray-900 hover:text-blue-600">{task.title}</Link>
          <div className="text-xs text-gray-500 mt-1 flex items-center gap-2 flex-wrap">
            <span>Исполнитель: {task.assignee?.name ?? "Не назначен"}</span>
            {task.assignee && (
              <span className={`px-1.5 py-0.5 rounded text-[10px] ${task.acknowledgedAt ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700"}`}>
                {task.acknowledgedAt ? `✅ подтверждено ${formatDateTime(task.acknowledgedAt, timezone)}` : "⏳ не подтвердил(а)"}
              </span>
            )}
            <DeadlineBadge task={task} today={today} />
          </div>
        </div>
        <StatusSelect taskId={task.id} currentStatus={task.status} helpers={helpers} />
      </div>
      <div className="flex gap-4 text-xs border-t pt-2 mt-1">
        <button onClick={() => setIsEditing(true)} className="text-blue-600 hover:underline">✏️ Редактировать</button>
        <form action={deleteTask} onSubmit={(e) => !confirm(`Точно удалить задачу "${task.title}"?`) && e.preventDefault()}>
          <input type="hidden" name="taskId" value={task.id} />
          <button type="submit" className="text-red-600 hover:underline">🗑 Удалить</button>
        </form>
      </div>
    </div>
  );
}
