import { reassignOpenTasks, type Prisma } from "@standup/shared";
import { KEEP_TASKS, text, UNASSIGN_TASKS } from "./form";

/** Кому достанутся открытые задачи уходящего: человеку, никому (`null`) или останутся как есть. */
type HandOver = { userId: string | null; isKept: boolean };

export const CHOOSE_HAND_OVER = "Появились новые открытые задачи. Открой окно заново и выбери, что с ними сделать.";

/** Выбор из поля `HandOverField`. Возвращает null, если поля в форме не было. */
export function readHandOver(formData: FormData): HandOver | null {
  const value = text(formData, "handOver");
  if (!value) return null;
  return { userId: value === KEEP_TASKS || value === UNASSIGN_TASKS ? null : value, isKept: value === KEEP_TASKS };
}

/** Возвращает id задач, у которых сменился исполнитель. */
export const handOver = async (where: Prisma.TaskWhereInput, target: HandOver | null, actorId: string, db: Prisma.TransactionClient) =>
  target && !target.isKept ? reassignOpenTasks(where, target.userId, actorId, db) : [];
