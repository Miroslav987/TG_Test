"use client";
import { useState } from "react";
import type { TaskStatus } from "@standup/shared";
import { STATUS_LABELS } from "@standup/shared/labels";
import { Ban } from "lucide-react";
import { blockTask, updateTaskStatus } from "../actions/tasks";
import type { PersonOption } from "../lib/people";
import { STATUS_COLORS, STATUS_ORDER } from "../lib/status";
import ActionForm, { SubmitButton } from "./ActionForm";
import { Dialog } from "./Dialog";
import { PersonOptions } from "./PersonOptions";
import { Field } from "./ui";

/** Выбор статуса. Для «Заблокирована» сначала спрашивает, что мешает и кто поможет. */
export default function StatusSelect({ taskId, title, currentStatus, helpers }: {
  taskId: string;
  title: string;
  currentStatus: TaskStatus;
  helpers: PersonOption[];
}) {
  const [isBlocking, setIsBlocking] = useState(false);

  return (
    <>
      <ActionForm action={updateTaskStatus} success="Статус изменён" className="inline-block shrink-0">
        <input type="hidden" name="taskId" value={taskId} />
        <select
          key={currentStatus}
          name="status"
          aria-label={`Статус задачи «${title}»`}
          title="Нажми, чтобы изменить статус"
          defaultValue={currentStatus}
          onChange={(e) => {
            const { form, value } = e.currentTarget;
            if (value !== "BLOCKED") return form?.requestSubmit();
            // Пока причина не указана, статус остаётся прежним
            e.currentTarget.value = currentStatus;
            setIsBlocking(true);
          }}
          className={`status-select min-h-9 pl-3 py-1 rounded-lg border border-transparent text-sm font-medium hover:border-current ${STATUS_COLORS[currentStatus]}`}
        >
          {STATUS_ORDER.map((status) => <option key={status} value={status} className="bg-surface text-ink">{STATUS_LABELS[status]}</option>)}
        </select>
      </ActionForm>
      {isBlocking && <BlockDialog taskId={taskId} title={title} helpers={helpers} onClose={() => setIsBlocking(false)} />}
    </>
  );
}

/** Что мешает и кто поможет. Без причины заблокировать задачу нельзя. */
export function BlockDialog({ taskId, title, helpers, onClose }: {
  taskId: string;
  title: string;
  helpers: PersonOption[];
  onClose: () => void;
}) {
  return (
    <Dialog title="Что мешает выполнить задачу?" description={title} onClose={onClose}>
      <ActionForm action={blockTask} success="Задача заблокирована" className="space-y-4">
        <input type="hidden" name="taskId" value={taskId} />
        <Field label="Причина" htmlFor="block-reason">
          <textarea id="block-reason" name="reason" required maxLength={1000} rows={3} autoFocus placeholder="Например: жду доступ к серверу" className="field" />
        </Field>
        <Field label="Кто может помочь" htmlFor="block-helper" note="Необязательно. Бот напишет этому человеку в Telegram.">
          <select id="block-helper" name="helperId" defaultValue="" className="field">
            <option value="">Никого не звать</option>
            <PersonOptions people={helpers} />
          </select>
        </Field>
        <SubmitButton className="btn btn-danger" icon={<Ban />}>Заблокировать задачу</SubmitButton>
      </ActionForm>
    </Dialog>
  );
}
