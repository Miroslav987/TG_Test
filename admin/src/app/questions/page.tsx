import Link from "next/link";
import { getSettings, prisma, type Prisma } from "@standup/shared";
import { Bell, CalendarClock, MessageCircleQuestionMark, MessagesSquare, Pencil, Plus, Repeat, Sparkles, Users } from "lucide-react";
import { deleteQuestion } from "../../actions/questions";
import ConfirmButton from "../../components/ConfirmButton";
import DialogButton from "../../components/Dialog";
import QuestionForm from "../../components/QuestionForm";
import { EmptyState, PageHeader } from "../../components/ui";
import { requireAdmin } from "../../lib/auth";
import { formatDateTime } from "../../lib/format";
import { QUESTION_TYPES, WEEKLY_DAYS } from "../../lib/questions";
import { timezoneLabel } from "../../lib/timezones";

export const metadata = { title: "Вопросы бота" };

const questionInclude = {
  targetRole: { select: { name: true } },
  targetUser: { select: { name: true } },
  // Одной доставки достаточно, чтобы знать, отправлялся ли вопрос
  deliveries: { orderBy: { createdAt: "asc" }, take: 1 },
} satisfies Prisma.QuestionInclude;

type ListedQuestion = Prisma.QuestionGetPayload<{ include: typeof questionInclude }>;

const HELP = [
  { title: "Как это работает", text: "Ты создаёшь вопрос, а бот сам задаёт его в Telegram в назначенное время. Ответы видны по кнопке «Ответы»." },
  { title: "Кому придёт вопрос", text: "Всем, сотрудникам с выбранной ролью или одному человеку. Тем, кто отсутствует или поставил бота на паузу, он не приходит." },
  { title: "Разовый вопрос", text: "Придёт один раз в указанные дату и время. После отправки изменить его нельзя, можно создать новый." },
  { title: "Обычный вечерний отчёт", text: "Настраивать его не нужно: бот собирает итоги дня и без этих вопросов." },
];

export default async function QuestionsPage() {
  await requireAdmin();
  const { timezone } = await getSettings();
  const [roles, users, questions] = await Promise.all([
    prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.question.findMany({ include: questionInclude, orderBy: { createdAt: "desc" } }),
  ]);
  const formProps = { roles, users, timezone, timezoneName: timezoneLabel(timezone) };

  return (
    <div className="max-w-4xl">
      <PageHeader title="Вопросы бота" description="Опросы, которые бот сам проводит в Telegram по расписанию." help={HELP}>
        <DialogButton label="Новый вопрос" icon={<Plus />} className="btn btn-primary" title="Новый вопрос">
          <QuestionForm {...formProps} />
        </DialogButton>
      </PageHeader>

      {questions.length === 0 ? (
        <EmptyState icon={MessageCircleQuestionMark} title="Вопросов пока нет">Создай первый, например: «Как прошёл день?», каждый день в 18:00.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {questions.map((question) => {
            const sentAt = question.scheduleType === "EXACT_TIME" ? question.deliveries[0]?.createdAt : undefined;
            const { deliveries, targetRole, targetUser, ...editable } = question;
            return (
              <li key={question.id} className="card p-5">
                <h2 className="font-semibold break-words">{question.text}</h2>
                <ul className="flex flex-wrap gap-x-5 gap-y-1.5 mt-2 text-sm text-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_li]:flex [&_li]:items-center [&_li]:gap-1.5">
                  <li>{question.scheduleType === "EXACT_TIME" ? <CalendarClock /> : <Repeat />}{describeSchedule(question, timezone)}</li>
                  <li><Users />{targetRole ? `Роль «${targetRole.name}»` : targetUser?.name ?? "Все сотрудники"}</li>
                  {question.remindUntilAnswered && <li><Bell />С напоминаниями</li>}
                  {question.includeInReport && <li><Sparkles />Входит в ИИ-отчёты</li>}
                </ul>
                <p className="mt-1.5 text-sm text-muted">
                  Ответ: {QUESTION_TYPES[question.type].toLowerCase()}{question.options.length > 0 && ` (${question.options.join(", ")})`}
                  {question.isRequired && " · обязательный"}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-4">
                  <Link href={`/questions/${question.id}`} className="btn btn-small btn-secondary"><MessagesSquare />Ответы</Link>
                  {sentAt ? null : (
                    <DialogButton label="Изменить" icon={<Pencil />} className="btn btn-small btn-secondary" title="Изменить вопрос">
                      <QuestionForm question={editable} {...formProps} />
                    </DialogButton>
                  )}
                  <ConfirmButton
                    action={deleteQuestion}
                    fields={{ id: question.id }}
                    title="Удалить вопрос?"
                    text={`Бот больше не будет спрашивать: «${question.text}». Страница с ответами на него тоже исчезнет.`}
                    success="Вопрос удалён"
                  />
                  {sentAt && <span className="text-sm text-muted">Отправлен {formatDateTime(sentAt, timezone)}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function describeSchedule({ scheduleType, exactTime, recurrenceInterval, recurrenceDay, recurrenceTime }: ListedQuestion, timezone: string) {
  if (scheduleType === "EXACT_TIME") return exactTime ? `Один раз, ${formatDateTime(exactTime, timezone)}` : "Один раз";
  // Старые вопросы без своего расписания бот больше не рассылает
  if (scheduleType === "CHECK_IN" || !recurrenceTime) return "Без расписания, не отправляется";
  return `${recurrenceInterval === "WEEKLY" ? `Раз в неделю ${WEEKLY_DAYS[recurrenceDay ?? 0] ?? ""}` : "Каждый день"} в ${recurrenceTime}`;
}
