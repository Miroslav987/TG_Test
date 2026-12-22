import * as dotenv from "dotenv";
import * as path from "path";

// Импортируется первым в index.ts: остальные модули читают process.env.
dotenv.config({ path: path.join(process.cwd(), "../.env"), quiet: true });

const missing = ["BOT_TOKEN", "DATABASE_URL", "GEMINI_API_KEY"].filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Не заданы переменные окружения: ${missing.join(", ")}`);
  process.exit(1);
}
