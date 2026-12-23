import type { NextFunction } from "grammy";
import { actorInclude, prisma } from "@standup/shared";
import type { MyContext } from "../context";
import { markBotUnblocked } from "../services/notify";

const deny = async (ctx: MyContext, text: string) => {
  if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text, show_alert: true });
  else if (ctx.message) await ctx.reply(text);
};

/**
 * Пропускает дальше только активных сотрудников и кладёт их в `ctx.user`.
 * Остальным доступен лишь /start, который сам разбирается с приглашением.
 */
export async function requireUser(ctx: MyContext, next: NextFunction): Promise<void> {
  if (!ctx.from) return;
  if (ctx.hasCommand("start")) return next();

  const user = await prisma.user.findUnique({ where: { telegramId: ctx.from.id }, include: actorInclude });
  if (!user) return deny(ctx, "Для использования бота нужна ссылка-приглашение. Попроси её у администратора.");
  if (!user.isActive) return deny(ctx, "Твой доступ к боту отключён. Обратись к администратору.");

  if (user.botBlockedAt) await markBotUnblocked(ctx.from.id);
  ctx.user = user;
  return next();
}
