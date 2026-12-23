import { GoogleGenerativeAI, GoogleGenerativeAIFetchError } from "@google/generative-ai";

const MODEL_NAME = "gemini-3.5-flash-lite";

/** Без таймаута зависший запрос держал бы диалог пользователя бесконечно. */
const DEFAULT_TIMEOUT_MS = 30_000;
export const REPORT_TIMEOUT_MS = 90_000;

/** Паузы перед повторами, когда модель перегружена (503). Обычно хватает одного, но перегрузка бывает и дольше. */
const OVERLOAD_RETRY_DELAYS_MS = [1_000, 3_000, 8_000];

export function getGeminiModel(options: { json?: boolean; timeoutMs?: number } = {}) {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  const model = genAI.getGenerativeModel({
    model: MODEL_NAME,
    ...(options.json ? { generationConfig: { responseMimeType: "application/json" } } : {}),
  });

  const send = model.generateContent.bind(model);
  // Свой таймаут вместо параметра timeout: тот не сбрасывает таймер и не даёт процессу завершиться
  const generateContent: typeof send = (request) =>
    send(request, { signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS) });
  model.generateContent = async (request) => {
    for (const delay of OVERLOAD_RETRY_DELAYS_MS) {
      try {
        return await generateContent(request);
      } catch (error) {
        if (!(error instanceof GoogleGenerativeAIFetchError) || error.status !== 503) throw error;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    return generateContent(request);
  };
  return model;
}

/** Разбирает JSON из ответа модели, даже если он обёрнут в markdown-блок. */
export function parseModelJson(text: string): any {
  return JSON.parse(text.replace(/```json/gi, "").replace(/```/g, "").trim());
}
