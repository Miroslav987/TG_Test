import { Keyboard } from "grammy";
import { isManager, type Actor } from "@standup/shared";

const MENU_BUTTONS = [
  "➕ Новая задача", "📂 Новый проект", "📋 Мои задачи", "🙋 Мои отсутствия",
  "❓ Помощь", "🆕 Новый вопрос", "📊 Отчёты", "📤 Назначить задачу",
  "📝 Итоги дня", "📁 Мои проекты", "🗞 Сводка дня",
];

/** Команда или кнопка меню: такое сообщение всегда прерывает текущий диалог. */
export function isMenuText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith("/") || MENU_BUTTONS.includes(trimmed);
}

export function getMainMenuKeyboard(user: Actor) {
  const kb = new Keyboard()
    .text("➕ Новая задача").text("📂 Новый проект").row()
    .text("📋 Мои задачи").text("🙋 Мои отсутствия").row()
    .text("📝 Итоги дня").text("❓ Помощь");
  if (isManager(user)) kb.row().text("📤 Назначить задачу").text("🗞 Сводка дня");
  if (user.isAdmin) kb.row().text("🆕 Новый вопрос").text("📊 Отчёты");
  return kb.resized();
}
