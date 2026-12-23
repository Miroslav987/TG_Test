import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@standup/shared';
import { startSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url); // Оставляем для чтения параметров
  const searchParams = url.searchParams;
  const baseUrl = process.env.APP_URL || request.url;

  const botToken = process.env.BOT_TOKEN;
  if (!botToken || !process.env.AUTH_SECRET) {
    console.error('Вход невозможен: не заданы BOT_TOKEN или AUTH_SECRET');
    return NextResponse.redirect(new URL('/login?error=config', baseUrl));
  }

  const hash = searchParams.get('hash');
  if (!hash) return NextResponse.redirect(new URL('/login?error=invalid', baseUrl));

  const keys = Array.from(searchParams.keys()).filter(k => k !== 'hash').sort();
  const dataCheckString = keys.map(k => `${k}=${searchParams.get(k)}`).join('\n');
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const hmac = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const authDate = Number(searchParams.get('auth_date'));
  const now = Math.floor(Date.now() / 1000);
  
  if (hmac !== hash || (now - authDate) > 86400) {
    return NextResponse.redirect(new URL('/login?error=invalid', baseUrl));
  }

  const telegramId = searchParams.get('id');
  if (!telegramId) return NextResponse.redirect(new URL('/login?error=invalid', baseUrl));

  const user = await prisma.user.findFirst({
    where: { telegramId: BigInt(telegramId) }
  });

  if (!user || !user.isActive) {
    return NextResponse.redirect(new URL('/login?error=denied', baseUrl));
  }

  const response = NextResponse.redirect(new URL('/', baseUrl));
  await startSession(response, { userId: user.id, isWebApp: false });
  return response;
}
