import type { QuestionType } from "@standup/shared";

export const QUESTION_TYPES: Record<QuestionType, string> = {
  TEXT: "Любой текст",
  NUMBER: "Число",
  TIME: "Время",
  YES_NO: "Да или нет",
  SELECT: "Один вариант из списка",
  MULTI_SELECT: "Несколько вариантов из списка",
};

/** «по понедельникам» — для расписания раз в неделю. */
export const WEEKLY_DAYS = ["", "по понедельникам", "по вторникам", "по средам", "по четвергам", "по пятницам", "по субботам", "по воскресеньям"];
