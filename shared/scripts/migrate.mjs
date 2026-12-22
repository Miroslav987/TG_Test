// Применяет миграции. Запускается отдельным шагом перед ботом и админкой.
//
// База, созданная раньше через `prisma db push`, не имеет истории миграций, и
// `migrate deploy` на ней останавливается с ошибкой P3005. Такую базу один раз
// помечаем как уже содержащую 0_init, но только если её схема действительно совпадает.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const prismaDir = join(dirname(fileURLToPath(import.meta.url)), "..", "prisma");
const schema = join(prismaDir, "schema.prisma");
const envFile = join(prismaDir, "..", "..", ".env");
const baseline = "0_init";
const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");

// Локальный запуск. В Docker переменные приходят из docker-compose.yml
if (existsSync(envFile)) process.loadEnvFile(envFile);

function runPrisma(...args) {
  const { status, error } = spawnSync(process.execPath, [prismaCli, ...args], { stdio: "inherit" });
  if (error) throw error;
  return status ?? 1;
}

async function needsBaseline() {
  const prisma = new PrismaClient();
  try {
    const [row] = await prisma.$queryRaw`
      SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS "hasHistory",
             to_regclass('"User"') IS NOT NULL AS "hasTables"`;
    return row.hasTables && !row.hasHistory;
  } finally {
    await prisma.$disconnect();
  }
}

if (await needsBaseline()) {
  console.log("База создана через db push, сверяю её с начальной миграцией...");
  const diff = runPrisma(
    "migrate", "diff", "--exit-code",
    "--from-schema-datasource", schema,
    "--to-schema-datamodel", join(prismaDir, "migrations", baseline, "schema.prisma"),
  );
  if (diff !== 0) {
    console.error(
      "Схема базы отличается от начальной миграции (различия выше). Ничего не изменено.\n" +
      "Приведите базу к этой схеме вручную и запустите миграции снова.",
    );
    process.exit(1);
  }
  const resolved = runPrisma("migrate", "resolve", "--applied", baseline, "--schema", schema);
  if (resolved !== 0) process.exit(resolved);
}

process.exit(runPrisma("migrate", "deploy", "--schema", schema));
