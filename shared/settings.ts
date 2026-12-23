import type { Settings } from "@prisma/client";
import { prisma } from "./client";
import { DEFAULT_TIMEZONE } from "./dates";

export const SETTINGS_ID = "main";

const DEFAULTS: Settings = { id: SETTINGS_ID, timezone: DEFAULT_TIMEZONE, digestEnabled: true, digestTime: "20:30" };

export async function getSettings(): Promise<Settings> {
  return (await prisma.settings.findUnique({ where: { id: SETTINGS_ID } })) ?? DEFAULTS;
}
