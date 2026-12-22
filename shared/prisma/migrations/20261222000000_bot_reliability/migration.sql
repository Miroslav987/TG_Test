-- AlterTable
ALTER TABLE "User" ADD COLUMN     "botBlockedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "QuestionDelivery" ADD COLUMN     "reminderCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BotState" (
    "key" TEXT NOT NULL,
    "value" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotState_pkey" PRIMARY KEY ("key")
);


-- Раньше отсутствия записывали свой конец в pausedUntil (всегда 23:59:59.999).
-- Теперь это поле только для ручной /pause, поэтому старые автоматические паузы убираем.
-- Ручная пауза хранит момент вызова команды и под это условие не попадает.
UPDATE "User"
SET "pausedUntil" = NULL
WHERE date_part('minute', "pausedUntil") IN (14, 29, 44, 59)
  AND to_char("pausedUntil", 'SS.MS') = '59.999';

-- Раньше границы отсутствий считались по Asia/Bishkek для всех. Теперь это полночь
-- в поясе сотрудника: сохраняем ту же календарную дату для тех, у кого пояс другой.
UPDATE "Absence" a
SET "startDate" = a."startDate" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bishkek' AT TIME ZONE u."timezone" AT TIME ZONE 'UTC',
    "endDate"   = a."endDate"   AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bishkek' AT TIME ZONE u."timezone" AT TIME ZONE 'UTC'
FROM "User" u
WHERE u."id" = a."userId"
  AND u."timezone" <> 'Asia/Bishkek';
