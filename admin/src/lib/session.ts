import { jwtVerify, SignJWT } from "jose";
import type { NextResponse } from "next/server";

// Без обращений к базе: модуль использует и middleware

const COOKIE = "session";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export interface Session {
  userId: string;
  /** Вход выполнен внутри Telegram: там нет смысла в кнопке «Выйти». */
  isWebApp: boolean;
}

const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET);

/** Возвращает null для чужой, испорченной или истёкшей сессии. */
export async function readSession(token: string | undefined): Promise<Session | null> {
  if (!token || !process.env.AUTH_SECRET) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload.sub ? { userId: payload.sub, isWebApp: payload.webApp === true } : null;
  } catch {
    return null;
  }
}

export async function startSession(response: NextResponse, { userId, isWebApp }: Session): Promise<void> {
  const token = await new SignJWT({ webApp: isWebApp })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setExpirationTime("30d")
    .sign(secret());
  response.cookies.set(COOKIE, token, {
    httpOnly: true,
    maxAge: MAX_AGE_SECONDS,
    path: "/",
    // Веб-версия Telegram открывает приложение во фрейме, обычные cookie туда не доходят.
    // partitioned привязывает cookie к Telegram, поэтому на других сайтах она не действует
    ...(isWebApp
      ? { secure: true, sameSite: "none", partitioned: true }
      : { secure: process.env.NODE_ENV === "production", sameSite: "lax" }),
  });
}

export function endSession(response: NextResponse): void {
  response.cookies.delete(COOKIE);
  // Cookie из Telegram хранится отдельно, поэтому удалять её нужно с теми же признаками
  response.headers.append("Set-Cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`);
}
