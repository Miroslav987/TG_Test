import "./env";
import { GrammyError } from "grammy";
import { run, type RunnerHandle } from "@grammyjs/runner";
import { getTelegramApiRoot, prisma, webAppUrl } from "@standup/shared";
import { createBot } from "./bot";
import { startScheduler } from "./scheduler";

const DRAIN_TIMEOUT_MS = 8_000;

/** Даёт начатым обработчикам закончить. Docker ждёт остановки 10 секунд. */
async function drain(runner: RunnerHandle) {
  const deadline = Date.now() + DRAIN_TIMEOUT_MS;
  while (runner.size() > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function main() {
  const bot = createBot(process.env.BOT_TOKEN!, { apiRoot: getTelegramApiRoot() });
  await bot.init();
  await bot.api.deleteWebhook();

  // Кнопка слева от поля ввода открывает сайт прямо в Telegram
  const url = webAppUrl();
  if (url) {
    await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Задачи", web_app: { url } } })
      .catch((error) => console.warn("Не удалось настроить кнопку Mini App:", error));
  } else {
    console.warn("Mini App выключен: для него APP_URL должен начинаться с https://");
  }

  const runner = run(bot);
  const stopScheduler = startScheduler(bot.api);
  console.log(`Бот @${bot.botInfo.username} запущен`);

  const stop = () => {
    if (runner.isRunning()) void runner.stop();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  try {
    await runner.task();
  } finally {
    await stopScheduler();
    await drain(runner);
    await prisma.$disconnect();
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    if (error instanceof GrammyError && error.error_code === 409) {
      console.error("С этим BOT_TOKEN уже работает другая копия бота. Для разработки нужен отдельный токен.");
    } else {
      console.error("Бот остановлен из-за ошибки:", error);
    }
    process.exit(1);
  },
);
