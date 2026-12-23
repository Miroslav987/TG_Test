import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { endSession, readSession } from './src/lib/session';

/**
 * Проверяет только подпись и срок сессии. Права здесь не решаются: в сессии они
 * могли устареть. Их читают из базы функции из src/lib/auth.ts, которые обязана
 * вызвать каждая страница и каждое серверное действие.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Вход внутри Telegram: страница сама проверит подпись и создаст сессию
  if (pathname === '/app') return NextResponse.next();

  const baseUrl = process.env.APP_URL || request.url;
  const isLoginPage = pathname === '/login';
  const token = request.cookies.get('session')?.value;

  if (await readSession(token)) {
    return isLoginPage ? NextResponse.redirect(new URL('/', baseUrl)) : NextResponse.next();
  }
  // На самой странице входа перенаправлять некуда
  const response = isLoginPage ? NextResponse.next() : NextResponse.redirect(new URL('/login', baseUrl));
  if (token) endSession(response);
  return response;
}

export const config = {
  matcher: ['/((?!api/auth|_next/static|_next/image|favicon.ico).*)'],
};
