import { Keyboard } from "grammy";

const MENU_BUTTONS = [
  "➕ Новая задача", "📂 Новый проект", "📋 Мои задачи", "🙋 Мои отсутствия",
  "❓ Помощь", "🆕 Новый вопрос", "📊 Отчёты", "📤 Назначить задачу",
];

/** Команда или кнопка меню: такое сообщение всегда прерывает текущий диалог. */
export function isMenuText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith("/") || MENU_BUTTONS.includes(trimmed);
}

export function getMainMenuKeyboard(isAdmin: boolean) {
  const kb = new Keyboard()
    .text("➕ Новая задача").text("📂 Новый проект").row()
    .text("📋 Мои задачи").text("🙋 Мои отсутствия").row()
    .text("❓ Помощь");
  if (isAdmin) {
    kb.row().text("🆕 Новый вопрос").text("📊 Отчёты");
    kb.row().text("📤 Назначить задачу");
  }
  return kb.resized();
}
