import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { deserialize, serialize } from "node:v8";
import { prisma } from "@standup/shared";

/**
 * Хранилище состояния в PostgreSQL для плагинов session и conversations.
 *
 * Сериализация через v8, а не JSON: в состоянии диалогов лежат строки из базы
 * с BigInt (`telegramId`) и Date, которые JSON теряет или не умеет записать.
 */
export function createStateStorage<T>(prefix: string) {
  const toKey = (key: string) => `${prefix}:${key}`;

  return {
    async read(key: string): Promise<T | undefined> {
      const row = await prisma.botState.findUnique({ where: { key: toKey(key) } });
      if (!row) return undefined;
      try {
        return deserialize(row.value) as T;
      } catch (error) {
        console.warn(`Состояние ${toKey(key)} не читается, начинаю с чистого:`, error);
        return undefined;
      }
    },
    async write(key: string, state: T): Promise<void> {
      const value = serialize(state);
      await prisma.botState.upsert({
        where: { key: toKey(key) },
        create: { key: toKey(key), value },
        update: { value },
      });
    },
    async delete(key: string): Promise<void> {
      await prisma.botState.deleteMany({ where: { key: toKey(key) } });
    },
  };
}

/**
 * Версия кода диалогов. Плагин восстанавливает диалог повторным выполнением его
 * функции, поэтому после изменения кода старое состояние применять нельзя.
 * Хеш исходников меняет версию сам, без ручного счётчика.
 */
export function getConversationsVersion(): string {
  const hash = createHash("sha256");
  const dir = path.join(__dirname, "conversations");
  for (const file of readdirSync(dir).sort()) {
    hash.update(file).update(readFileSync(path.join(dir, file)));
  }
  hash.update(readFileSync(path.join(__dirname, "utils", "dialog.ts")));
  return hash.digest("hex").slice(0, 16);
}
