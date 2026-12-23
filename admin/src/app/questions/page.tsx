import Link from "next/link";
import { audienceInclude, getSettings, prisma, type Prisma } from "@standup/shared";
import { Bell, CalendarClock, Copy, MessageCircleQuestionMark, MessagesSquare, Pause, Pencil, Play, Plus, Repeat, Sparkles, Users } from "lucide-react";
import { deleteQuestion, toggleQuestion } from "../../actions/questions";
import ActionForm, { SubmitButton } from "../../components/ActionForm";
import ConfirmButton from "../../components/ConfirmButton";
import DialogButton from "../../components/Dialog";
import QuestionForm from "../../components/QuestionForm";
import { EmptyState, PageHeader } from "../../components/ui";
import { requireAdmin } from "../../lib/auth";
import { formatDateTime } from "../../lib/format";
import { findPeople } from "../../lib/people";
import { QUESTION_TYPES, WEEKLY_DAYS } from "../../lib/questions";
import { timezoneLabel } from "../../lib/timezones";

export const metadata = { title: "Вопросы бота" };

const questionInclude = {
  ...audienceInclude,
  // Одной доставки достаточно, чтобы знать, отправлялся ли вопрос
  deliveries: { orderBy: { createdAt: "asc" }, take: 1 },
} satisfies Prisma.QuestionInclude;

type ListedQuestion = Prisma.QuestionGetPayload<{ include: typeof questionInclude }>;

const HELP = [
  { title: "Как это работает", text: "Ты создаёшь вопрос, а бот сам задаёт его в Telegram в назначенное время. Ответы видны по кнопке «Ответы»." },
  { title: "Кому придёт вопрос", text: "Всем, сотрудникам с выбранными ролями или только тем, кого отметишь. Тем, кто отсутствует или поставил бота на паузу, он не приходит." },
  { title: "Разовый вопрос", text: "Придёт один раз в указанные дату и время. После отправки изменить его нельзя, но можно нажать «Повторить» и назначить новое время." },
  { title: "Остановить вопрос", text: "Кнопка «Остановить» прекращает рассылку, а ответы сохраняются. Удаление убирает и вопрос, и страницу с ответами." },
  { title: "Обычный вечерний отчёт", text: "Настраивать его не нужно: бот собирает итоги дня и без этих вопросов." },
];

export default async function QuestionsPage() {
  await requireAdmin();
  const { timezone } = await getSettings();
  const [roles, people, questions] = await Promise.all([
    prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    // Отключённые нужны, пока числятся среди адресатов вопроса
    findPeople({ OR: [{ isActive: true }, { questions: { some: {} } }] }),
    prisma.question.findMany({ include: questionInclude, orderBy: { createdAt: "desc" } }),
  ]);
  const formProps = { roles, people, timezone, timezoneName: timezoneLabel(timezone) };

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
            return (
              <li key={question.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <h2 className={`min-w-0 font-semibold break-words ${question.isActive ? "" : "text-muted"}`}>{question.text}</h2>
                  {!question.isActive && <span className="badge bg-todo-soft text-todo-ink"><Pause />Остановлен</span>}
                </div>
                <ul className="flex flex-wrap gap-x-5 gap-y-1.5 mt-2 text-sm text-muted [&_svg]:size-4 [&_svg]:shrink-0 [&_li]:flex [&_li]:items-center [&_li]:gap-1.5">
                  <li>{question.scheduleType === "EXACT_TIME" ? <CalendarClock /> : <Repeat />}{describeSchedule(question, timezone)}</li>
                  <li><Users />{describeAudience(question)}</li>
                  {question.remindUntilAnswered && <li><Bell />С напоминаниями</li>}
                  {question.includeInReport && <li><Sparkles />Входит в ИИ-отчёты</li>}
                </ul>
                <p className="mt-1.5 text-sm text-muted">
                  Ответ: {QUESTION_TYPES[question.type].toLowerCase()}{question.options.length > 0 && ` (${question.options.join(", ")})`}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-4">
                  <Link href={`/questions/${question.id}`} className="btn btn-small btn-secondary"><MessagesSquare />Ответы</Link>
                  {sentAt ? (
                    <DialogButton label="Повторить" icon={<Copy />} className="btn btn-small btn-secondary" title="Повторить вопрос" description="Появится новый вопрос с теми же настройками.">
                      <QuestionForm question={pickEditable(question)} isCopy {...formProps} />
                    </DialogButton>
                  ) : (
                    <>
                      <DialogButton label="Изменить" icon={<Pencil />} className="btn btn-small btn-secondary" title="Изменить вопрос">
                        <QuestionForm question={pickEditable(question)} {...formProps} />
                      </DialogButton>
                      <ActionForm action={toggleQuestion} success={question.isActive ? "Вопрос остановлен" : "Вопрос снова задаётся"}>
                        <input type="hidden" name="id" value={question.id} />
                        <input type="hidden" name="isActive" value={String(question.isActive)} />
                        <SubmitButton className="btn btn-small btn-secondary" icon={question.isActive ? <Pause /> : <Play />}>
                          {question.isActive ? "Остановить" : "Возобновить"}
                        </SubmitButton>
                      </ActionForm>
                    </>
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

/** Без получателей вопрос не придёт никому: такое бывает, если удалили роль или профиль. */
function describeAudience({ audience, targetRoles, targetUsers }: ListedQuestion): string {
  if (audience === "ALL") return "Все сотрудники";
  const names = audience === "ROLES" ? targetRoles.map(({ name }) => `«${name}»`) : targetUsers.map(({ name }) => name);
  if (names.length === 0) return "Никому: выбранных больше нет, отметь новых";
  return audience === "ROLES" ? `${names.length > 1 ? "Роли" : "Роль"} ${names.join(", ")}` : names.join(", ");
}

/** Только поля формы. */
const pickEditable = ({ deliveries, checkInTime, createdAt, isActive, isRequired, targetRoleId, targetUserId, ...editable }: ListedQuestion) => editable;

function describeSchedule({ scheduleType, exactTime, recurrenceInterval, recurrenceDay, recurrenceTime }: ListedQuestion, timezone: string) {
  if (scheduleType === "EXACT_TIME") return exactTime ? `Один раз, ${formatDateTime(exactTime, timezone)}` : "Один раз";
  // Старые вопросы без своего расписания бот больше не рассылает
  if (scheduleType === "CHECK_IN" || !recurrenceTime) return "Без расписания, не отправляется";
  return `${recurrenceInterval === "WEEKLY" ? `Раз в неделю ${WEEKLY_DAYS[recurrenceDay ?? 0] ?? ""}` : "Каждый день"} в ${recurrenceTime}`;
}
