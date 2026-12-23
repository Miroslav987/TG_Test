import type { Context, SessionFlavor } from "grammy";
import type { Conversation, ConversationFlavor } from "@grammyjs/conversations";
import type { Actor, User } from "@standup/shared";

export interface SessionData {
  /** Последний текст, по которому бот определял намерение. */
  intentText?: string;
}

/** Сотрудник вместе с проектами, которыми он руководит. */
export type BotUser = User & Actor;

/** Контекст обычных обработчиков. `user` заполняет middleware/access.ts. */
export type MyContext = ConversationFlavor<Context & SessionFlavor<SessionData> & { user: BotUser }>;

/**
 * Внутри диалогов плагин создаёт контексты заново, поэтому там доступен только
 * базовый Context: без `session` и без `user`.
 */
export type DialogContext = Context;
export type MyConversation = Conversation<MyContext, DialogContext>;
