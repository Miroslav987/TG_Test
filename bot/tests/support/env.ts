import * as path from "node:path";

// Импортируется раньше остальных модулей: им нужны переменные окружения
export const databaseUrl = process.env.TEST_DATABASE_URL;
export const schemaName = `test_${path.basename(process.argv[1] ?? "main").replace(/\W+/g, "_")}`;

if (databaseUrl) {
  const url = new URL(databaseUrl);
  url.searchParams.set("schema", schemaName);
  process.env.DATABASE_URL = url.toString();
}
process.env.BOT_TOKEN = "123:TEST";
process.env.GEMINI_API_KEY = "test";
