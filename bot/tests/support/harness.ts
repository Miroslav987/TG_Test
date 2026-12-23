import { databaseUrl, schemaName } from "./env";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import type { BotError } from "grammy";
import { prisma, type Prisma } from "@standup/shared";
import { createBot } from "../../src/bot";
import type { MyContext } from "../../src/context";

export const skip = databaseUrl ? false : "не задан TEST_DATABASE_URL";

export interface ApiCall {
  method: string;
  payload: any;
  messageId?: number;
}

type ApiFailure = { error_code: number; description: string };

/** Подмена Telegram: записывает вызовы и проверяет то же, что и настоящий сервер. */
export class FakeTelegram {
  calls: ApiCall[] = [];
  /** Правило сбоев: вернуть ошибку для вызова или undefined */
  fail: (method: string, payload: any) => ApiFailure | undefined = () => undefined;
  private server!: Server;
  private nextMessageId = 1000;

  async start() {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        if (request.url!.startsWith("/file/")) return response.end("voice-bytes");
        const method = request.url!.split("/").pop()!;
        const body = Buffer.concat(chunks).toString();
        const result = this.handle(method, body ? JSON.parse(body) : {});
        response.statusCode = result.ok ? 200 : result.error_code!;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify(result));
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    process.env.TELEGRAM_API_ROOT = this.root;
  }

  get root() {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }

  private handle(method: string, payload: any): { ok: boolean; result?: any } & Partial<ApiFailure> {
    const failure = this.fail(method, payload) ?? this.validate(payload);
    if (failure) return { ok: false, ...failure };
    if (method === "getFile") return { ok: true, result: { file_id: "f", file_unique_id: "f", file_path: "voice/1.oga" } };
    const messageId = method === "sendMessage" ? this.nextMessageId++ : undefined;
    this.calls.push({ method, payload, messageId });
    return {
      ok: true,
      result: messageId
        ? { message_id: messageId, date: 1, chat: { id: Number(payload.chat_id), type: "private" }, text: payload.text }
        : true,
    };
  }

  private validate(payload: any): ApiFailure | undefined {
    const bad = (description: string) => ({ error_code: 400, description: `Bad Request: ${description}` });
    if (typeof payload.text === "string") {
      // Telegram считает длину после разбора разметки
      const visible = payload.parse_mode === "HTML"
        ? payload.text.replace(/<\/?b>/g, "").replace(/&(amp|lt|gt);/g, "_")
        : payload.text;
      if (visible.length > 4096) return bad("message is too long");
      if (payload.parse_mode === "HTML" && !isValidHtml(payload.text)) return bad("can't parse entities");
      if (payload.parse_mode === "Markdown" && (payload.text.match(/[_*`]/g) ?? []).length % 2) return bad("can't parse entities");
    }
    const buttons = (payload.reply_markup?.inline_keyboard ?? []).flat();
    if (buttons.length > 100) return bad("reply markup is too long");
    if (buttons.some((button: any) => Buffer.byteLength(button.callback_data ?? "") > 64)) return bad("BUTTON_DATA_INVALID");
    return undefined;
  }
}

function isValidHtml(text: string): boolean {
  const rest = text.replace(/<b>[^<>]*<\/b>/g, "");
  return !/[<>]/.test(rest) && !/&(?!amp;|lt;|gt;)/.test(rest);
}

/** Подмена Gemini: ответы берутся из очереди. */
export const gemini = {
  /** Число вместо ответа — код ошибки сервера. */
  replies: [] as (string | object | number)[],
  /** Тексты запросов к модели по порядку. */
  prompts: [] as string[],
  install() {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes("generativelanguage.googleapis.com")) return realFetch(input, init);
      gemini.prompts.push(JSON.parse(String(init?.body)).contents?.[0]?.parts?.map((part: any) => part.text ?? "").join("\n") ?? "");
      const reply = gemini.replies.shift();
      if (reply === undefined) return new Response("no reply", { status: 500 });
      if (typeof reply === "number") return new Response("error", { status: reply });
      const text = typeof reply === "string" ? reply : JSON.stringify(reply);
      return Response.json({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] });
    };
  },
};

export async function prepareDatabase() {
  await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
  await prisma.$disconnect();
  const root = path.join(__dirname, "../../../shared");
  execFileSync(process.execPath, [
    require.resolve("prisma/build/index.js", { paths: [root] }),
    "migrate", "deploy", "--schema", path.join(root, "prisma/schema.prisma"),
  ], { stdio: "pipe" });
}

export async function clearDatabase() {
  const tables = ["Settings", "Pause", "Blocker", "TaskComment", "TaskEvent", "Answer", "CheckIn", "QuestionDelivery", "Question", "Task", "Report", "Project", "Absence", "User", "Role", "BotState"];
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((table) => `"${schemaName}"."${table}"`).join(", ")} CASCADE`);
}

let nextTelegramId = 1;
export const createUser = (data: Partial<Prisma.UserCreateInput> = {}) =>
  prisma.user.create({ data: { name: "Иван", telegramId: nextTelegramId++, ...data } });

/** Один человек в личном чате с ботом. */
export class Chat {
  private static updateId = 1;
  constructor(
    private readonly telegram: FakeTelegram,
    readonly id: number,
    public bot = Chat.newBot(telegram),
  ) {}

  static newBot(telegram: FakeTelegram) {
    const bot = createBot("123:TEST", { apiRoot: telegram.root });
    bot.botInfo = { id: 123, is_bot: true, first_name: "Bot", username: "test_bot" } as typeof bot.botInfo;
    return bot;
  }

  /** Новый экземпляр бота: в памяти от прежнего ничего не остаётся. */
  restart() {
    this.bot = Chat.newBot(this.telegram);
  }

  private get base() {
    return {
      from: { id: this.id, is_bot: false, first_name: "User" },
      chat: { id: this.id, type: "private" as const, first_name: "User" },
    };
  }

  /** Передаёт апдейт боту и возвращает то, что бот сделал в ответ. */
  private async dispatch(update: object): Promise<ApiCall[]> {
    const before = this.telegram.calls.length;
    try {
      await this.bot.handleUpdate({ update_id: Chat.updateId++, ...update } as any);
    } catch (error) {
      await this.bot.errorHandler(error as BotError<MyContext>);
    }
    return this.telegram.calls.slice(before);
  }

  send(text: string) {
    const entities = text.startsWith("/")
      ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }]
      : undefined;
    return this.dispatch({ message: { message_id: 1, date: 1, text, entities, ...this.base } });
  }

  voice() {
    return this.dispatch({
      message: { message_id: 1, date: 1, voice: { file_id: "f", file_unique_id: "f", duration: 1 }, ...this.base },
    });
  }

  press(data: string, messageId = 1) {
    const shown = this.telegram.calls.findLast(({ messageId: sent, payload }) =>
      (sent ?? payload.message_id) === messageId && payload.text);
    return this.dispatch({
      callback_query: {
        id: "1", from: this.base.from, chat_instance: "1", data,
        message: { message_id: messageId, date: 1, text: shown?.payload.text ?? "текст", reply_markup: shown?.payload.reply_markup, chat: this.base.chat },
      },
    });
  }

  /** Нажимает кнопку с такой подписью в последнем сообщении этого чата, где она есть. */
  click(label: string) {
    const calls = this.telegram.calls.filter((call) => String(call.payload.chat_id) === String(this.id));
    for (const { payload, messageId } of calls.reverse()) {
      const button = (payload.reply_markup?.inline_keyboard ?? []).flat().find((item: any) => item.text.includes(label));
      if (button) return this.press(button.callback_data, messageId ?? payload.message_id);
    }
    throw new Error(`Нет кнопки «${label}»`);
  }
}

export const texts = (calls: ApiCall[]) =>
  calls.filter((call) => call.payload.text).map((call) => call.payload.text as string).join("\n---\n");
