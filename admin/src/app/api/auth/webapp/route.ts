import { NextResponse } from "next/server";
import { prisma, verifyWebAppInitData } from "@standup/shared";
import { endSession, startSession } from "../../../../lib/session";

export const dynamic = "force-dynamic";

/** Вход из Mini App по данным, которые подписал Telegram. */
export async function POST(request: Request) {
  // Чужой сайт не сможет отправить такой запрос без разрешения браузера
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "invalid" }, { status: 415 });
  }
  const botToken = process.env.BOT_TOKEN;
  if (!botToken || !process.env.AUTH_SECRET) {
    console.error("Вход невозможен: не заданы BOT_TOKEN или AUTH_SECRET");
    return NextResponse.json({ error: "config" }, { status: 500 });
  }

  const body = await request.json().catch(() => null);
  const telegramId = typeof body?.initData === "string" ? verifyWebAppInitData(body.initData, botToken) : null;
  const user = telegramId === null ? null : await prisma.user.findUnique({ where: { telegramId } });
  if (!user?.isActive) {
    // Прежняя сессия могла принадлежать другому человеку на этом же устройстве
    const response = NextResponse.json({ error: telegramId === null ? "invalid" : "denied" }, { status: 401 });
    endSession(response);
    return response;
  }

  const response = NextResponse.json({ ok: true });
  await startSession(response, { userId: user.id, isWebApp: true });
  return response;
}
