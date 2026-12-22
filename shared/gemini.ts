import { GoogleGenerativeAI } from "@google/generative-ai";

const MODEL_NAME = "gemini-3.5-flash-lite";

/** Без таймаута зависший запрос держал бы диалог пользователя бесконечно. */
const DEFAULT_TIMEOUT_MS = 30_000;
export const REPORT_TIMEOUT_MS = 90_000;

export function getGeminiModel(options: { json?: boolean; timeoutMs?: number } = {}) {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  return genAI.getGenerativeModel(
    {
      model: MODEL_NAME,
      ...(options.json ? { generationConfig: { responseMimeType: "application/json" } } : {}),
    },
    { timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS },
  );
}

/** Разбирает JSON из ответа модели, даже если он обёрнут в markdown-блок. */
export function parseModelJson(text: string): any {
  return JSON.parse(text.replace(/```json/gi, "").replace(/```/g, "").trim());
}
