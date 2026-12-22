import { getTelegramApiRoot, transcribeAudio } from "@standup/shared";

const DOWNLOAD_TIMEOUT_MS = 30_000;

/** Скачивает голосовое по `file_path` из getFile и возвращает расшифровку. */
export async function transcribeVoice(filePath: string | undefined): Promise<string> {
  if (!filePath) throw new Error("Telegram не вернул file_path");
  const url = `${getTelegramApiRoot()}/file/bot${process.env.BOT_TOKEN}/${filePath}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Telegram file HTTP ${response.status}`);

  const transcript = await transcribeAudio(Buffer.from(await response.arrayBuffer()).toString("base64"));
  if (!transcript) throw new Error("Пустая расшифровка");
  return transcript;
}
