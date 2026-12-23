-- CreateEnum
CREATE TYPE "QuestionAudience" AS ENUM ('ALL', 'ROLES', 'USERS');

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "audience" "QuestionAudience" NOT NULL DEFAULT 'ALL',
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "_QuestionTargetRoles" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "_QuestionTargetUsers" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "_QuestionTargetRoles_AB_unique" ON "_QuestionTargetRoles"("A", "B");

-- CreateIndex
CREATE INDEX "_QuestionTargetRoles_B_index" ON "_QuestionTargetRoles"("B");

-- CreateIndex
CREATE UNIQUE INDEX "_QuestionTargetUsers_AB_unique" ON "_QuestionTargetUsers"("A", "B");

-- CreateIndex
CREATE INDEX "_QuestionTargetUsers_B_index" ON "_QuestionTargetUsers"("B");

-- AddForeignKey
ALTER TABLE "_QuestionTargetRoles" ADD CONSTRAINT "_QuestionTargetRoles_A_fkey" FOREIGN KEY ("A") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_QuestionTargetRoles" ADD CONSTRAINT "_QuestionTargetRoles_B_fkey" FOREIGN KEY ("B") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_QuestionTargetUsers" ADD CONSTRAINT "_QuestionTargetUsers_A_fkey" FOREIGN KEY ("A") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_QuestionTargetUsers" ADD CONSTRAINT "_QuestionTargetUsers_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Перенос получателей из прежних колонок targetRoleId и targetUserId
INSERT INTO "_QuestionTargetRoles" ("A", "B") SELECT "id", "targetRoleId" FROM "Question" WHERE "targetRoleId" IS NOT NULL;
INSERT INTO "_QuestionTargetUsers" ("A", "B") SELECT "id", "targetUserId" FROM "Question" WHERE "targetUserId" IS NOT NULL;
UPDATE "Question" SET "audience" = 'ROLES' WHERE "targetRoleId" IS NOT NULL;
UPDATE "Question" SET "audience" = 'USERS' WHERE "targetUserId" IS NOT NULL;
