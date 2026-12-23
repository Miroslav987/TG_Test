import { getSettings, prisma } from "@standup/shared";
import { requireAdmin } from "../../../lib/auth";
import { formatDateTime } from "../../../lib/format";
import { notFound } from "next/navigation";
import { MessagesSquare, Users } from "lucide-react";
import Hint from "../../../components/Hint";
import { Avatar, BackLink, EmptyState, PageHeader } from "../../../components/ui";

export const metadata = { title: "Ответы на вопрос" };

export default async function QuestionHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { timezone } = await getSettings();
  const { id } = await params;

  const question = await prisma.question.findUnique({
    where: { id },
    include: {
      answers: {
        include: {
          user: { select: { name: true } },
          checkIn: { include: { user: { select: { name: true } } } }
        },
        orderBy: { createdAt: 'desc' }
      }
    }
  });

  if (!question) notFound();

  // 1. ОПРЕДЕЛЯЕМ АУДИТОРИЮ (ЦЕЛЕВЫХ ПОЛЬЗОВАТЕЛЕЙ)
  let targetUsers: any[] = [];
  if (question.targetUserId) {
    targetUsers = await prisma.user.findMany({
      where: { id: question.targetUserId, isActive: true },
      orderBy: { name: 'asc' }
    });
  } else if (question.targetRoleId) {
    targetUsers = await prisma.user.findMany({
      where: { roles: { some: { id: question.targetRoleId } }, isActive: true },
      orderBy: { name: 'asc' }
    });
  } else {
    // Общий вопрос — для всех активных
    targetUsers = await prisma.user.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' }
    });
  }

  // 2. СОБИРАЕМ СТАТИСТИКУ (ДОСТАВКА И ПОСЛЕДНИЙ ОТВЕТ)
  const audienceStats = await Promise.all(targetUsers.map(async (user) => {
    const lastDelivery = await prisma.questionDelivery.findFirst({
      where: { questionId: question.id, userId: user.id },
      orderBy: { createdAt: 'desc' }
    });
    const lastAnswer = await prisma.answer.findFirst({
      where: { questionId: question.id, userId: user.id },
      orderBy: { createdAt: 'desc' }
    });
    return { user, lastDelivery, lastAnswer };
  }));

  const answered = audienceStats.filter(({ lastAnswer }) => lastAnswer).length;

  return (
    <div className="max-w-4xl">
      <BackLink href="/questions">Ко всем вопросам</BackLink>
      <PageHeader title={question.text} description="Что ответили сотрудники и кому бот задаёт этот вопрос." />

      <section className="mb-10">
        <h2 className="mb-3 text-lg font-semibold">Все ответы</h2>
        {question.answers.length === 0 ? (
          <EmptyState icon={MessagesSquare} title="Ответов пока нет">Они появятся здесь, как только кто-то ответит боту.</EmptyState>
        ) : (
          <ul className="card divide-y">
            {question.answers.map((answer) => {
              const name = answer.user?.name ?? answer.checkIn?.user.name ?? "Неизвестно";
              return (
                <li key={answer.id} className="p-4 flex gap-3">
                  <Avatar name={name} />
                  <div className="min-w-0">
                    <div className="text-sm"><b className="font-medium">{name}</b> <span className="text-muted ml-1">{formatDateTime(answer.createdAt, timezone)}</span></div>
                    <p className="whitespace-pre-wrap break-words">{answer.value}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="flex items-center gap-2 mb-3 text-lg font-semibold">
          Кому задаётся
          <Hint about="Кому задаётся">Сотрудники с доступом, которым подходит этот вопрос: когда он приходил в последний раз и что человек ответил.</Hint>
        </h2>
        {audienceStats.length === 0 ? (
          <EmptyState icon={Users} title="Вопрос некому задавать">Нет сотрудников с доступом, которым он подходит.</EmptyState>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">Хотя бы раз ответили {answered} из {audienceStats.length}.</p>
            <ul className="card divide-y text-sm">
              {audienceStats.map(({ user, lastDelivery, lastAnswer }) => (
                <li key={user.id} className="p-4 grid sm:grid-cols-[12rem_minmax(0,1fr)] gap-x-6 gap-y-1">
                  <span className="font-medium break-words">{user.name}</span>
                  <span className="min-w-0">
                    <span className="block text-muted">{lastDelivery ? `Отправлен ${formatDateTime(lastDelivery.createdAt, timezone)}` : "Ещё не отправлялся"}</span>
                    {lastAnswer
                      ? <span className="block truncate" title={lastAnswer.value}>{lastAnswer.value}</span>
                      : <span className="block text-muted">Ответа нет</span>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
