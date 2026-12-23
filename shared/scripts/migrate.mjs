// Применяет миграции. Запускается отдельным шагом перед ботом и админкой.
//
// База, созданная раньше через `prisma db push`, не имеет истории миграций, и
// `migrate deploy` на ней останавливается с ошибкой P3005. Для такой базы один раз
// находим миграцию, после которой схема выглядит так же, и помечаем применёнными
// её и все предыдущие. Снимок схемы лежит рядом с миграцией в файле schema.prisma.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const prismaDir = join(dirname(fileURLToPath(import.meta.url)), "..", "prisma");
const migrationsDir = join(prismaDir, "migrations");
const schema = join(prismaDir, "schema.prisma");
const envFile = join(prismaDir, "..", "..", ".env");
const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");

// Локальный запуск. В Docker переменные приходят из docker-compose.yml
if (existsSync(envFile)) process.loadEnvFile(envFile);

function runPrisma(args, stdio = "inherit") {
  const { status, error } = spawnSync(process.execPath, [prismaCli, ...args], { stdio });
  if (error) throw error;
  return status ?? 1;
}

/** 0: схема базы совпадает со снимком, 2: отличается, остальное: ошибка. */
const compareWith = (migration, stdio) => runPrisma([
  "migrate", "diff", "--exit-code",
  "--from-schema-datasource", schema,
  "--to-schema-datamodel", join(migrationsDir, migration, "schema.prisma"),
], stdio);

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
  console.log("База создана через db push, определяю её версию...");
  const migrations = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const snapshots = migrations.filter((name) => existsSync(join(migrationsDir, name, "schema.prisma")));
  const matched = snapshots.toReversed().find((name) => compareWith(name, "ignore") === 0);

  if (!matched) {
    // Повторяем сравнение с последним снимком уже с выводом, чтобы показать различия
    compareWith(snapshots.at(-1), "inherit");
    console.error(
      `Схема базы не совпадает ни с одной известной версией. Выше её различия с «${snapshots.at(-1)}».\n` +
      "Ничего не изменено. Приведите базу к этой схеме вручную и запустите миграции снова.",
    );
    process.exit(1);
  }

  const applied = migrations.slice(0, migrations.indexOf(matched) + 1);
  for (const name of applied) {
    const resolved = runPrisma(["migrate", "resolve", "--applied", name, "--schema", schema]);
    if (resolved !== 0) process.exit(resolved);
  }
  if (applied.length > 1) {
    console.warn(
      `Схема базы соответствует «${matched}». Миграции до неё включительно отмечены применёнными, их SQL не выполнялся.\n` +
      `Если в них есть команды UPDATE, решите, нужны ли эти исправления вашим данным: ${applied.slice(1).join(", ")}`,
    );
  }
}

process.exit(runPrisma(["migrate", "deploy", "--schema", schema]));
