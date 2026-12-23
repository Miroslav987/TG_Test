"use client";
import { useState } from "react";
import type { TaskStatus } from "@standup/shared";
import { STATUS_LABELS } from "@standup/shared/labels";
import type { PersonOption } from "../lib/people";
import { blockTask, updateTaskStatus } from "../actions/tasks";
import { PersonOptions } from "./PersonOptions";

export const STATUS_COLORS: Record<TaskStatus, string> = {
  TODO: "bg-gray-100 text-gray-700",
  IN_PROGRESS: "bg-blue-100 text-blue-700",
  DONE: "bg-green-100 text-green-700",
  BLOCKED: "bg-red-100 text-red-700",
};

const ORDER: TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];

/** Выбор статуса. Для «Заблокирована» сначала спрашивает, что мешает и кто поможет. */
export default function StatusSelect({ taskId, currentStatus, helpers }: {
  taskId: string;
  currentStatus: TaskStatus;
  helpers: PersonOption[];
}) {
  const [isBlocking, setIsBlocking] = useState(false);

  if (isBlocking) {
    return <BlockForm taskId={taskId} helpers={helpers} onClose={() => setIsBlocking(false)} />;
  }

  return (
    <form action={updateTaskStatus} className="inline-block m-0 p-0">
      <input type="hidden" name="taskId" value={taskId} />
      <select
        key={currentStatus}
        name="status"
        aria-label="Статус задачи"
        defaultValue={currentStatus}
        onChange={(e) => {
          if (e.currentTarget.value === "BLOCKED") setIsBlocking(true);
          else e.currentTarget.form?.requestSubmit();
        }}
        className={`text-xs px-2 py-1 rounded font-medium cursor-pointer border border-transparent hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors ${STATUS_COLORS[currentStatus]}`}
      >
        {ORDER.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
      </select>
    </form>
  );
}

/** Что мешает и кто поможет. Без причины заблокировать задачу нельзя. */
export function BlockForm({ taskId, helpers, onClose }: { taskId: string; helpers: PersonOption[]; onClose: () => void }) {
  return (
    <form
      action={async (formData) => { await blockTask(formData); onClose(); }}
      className="w-full md:w-72 max-w-full p-3 border border-red-200 bg-white rounded space-y-2 text-sm"
    >
      <input type="hidden" name="taskId" value={taskId} />
      <textarea name="reason" required maxLength={1000} rows={2} autoFocus placeholder="Что мешает?" aria-label="Что мешает" className="w-full p-1.5 border rounded" />
      <select name="helperId" defaultValue="" aria-label="Кто может помочь" className="w-full p-1.5 border rounded">
        <option value="">Кто может помочь? (необязательно)</option>
        <PersonOptions people={helpers} />
      </select>
      <div className="flex gap-2">
        <button type="submit" className="bg-red-600 text-white px-3 py-1.5 rounded hover:bg-red-700">Заблокировать</button>
        <button type="button" onClick={() => onClose()} className="bg-gray-200 text-gray-700 px-3 py-1.5 rounded hover:bg-gray-300">Отмена</button>
      </div>
    </form>
  );
}
