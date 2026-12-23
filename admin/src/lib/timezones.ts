export const TIMEZONES = [
  "Europe/Moscow", "Asia/Bishkek", "Asia/Almaty",
  "Asia/Tashkent", "Asia/Tbilisi", "Asia/Yerevan",
  "Europe/Kyiv", "Europe/London", "UTC",
];

/** Список для выбора. Текущее значение остаётся в нём, даже если оно нестандартное. */
export const timezoneOptions = (current: string) => (TIMEZONES.includes(current) ? TIMEZONES : [current, ...TIMEZONES]);
