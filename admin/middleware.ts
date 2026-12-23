import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

/**
 * Проверяет только подпись и срок сессии. Права здесь не решаются: в сессии они
 * могли устареть. Их читают из базы функции из src/lib/auth.ts, которые обязана
 * вызвать каждая страница и каждое серверное действие.
 */
export async function middleware(request: NextRequest) {
  const session = request.cookies.get('session')?.value;
  const baseUrl = process.env.APP_URL || request.url;
  const isLoginPage = request.nextUrl.pathname === '/login';

  if (!session) {
    return isLoginPage ? NextResponse.next() : NextResponse.redirect(new URL('/login', baseUrl));
  }

  try {
    await jwtVerify(session, new TextEncoder().encode(process.env.AUTH_SECRET));
  } catch {
    // Токен невалиден или истёк. На самой странице входа перенаправлять некуда
    const response = isLoginPage ? NextResponse.next() : NextResponse.redirect(new URL('/login', baseUrl));
    response.cookies.delete('session');
    return response;
  }

  return isLoginPage ? NextResponse.redirect(new URL('/', baseUrl)) : NextResponse.next();
}

export const config = {
  matcher: ['/((?!api/auth|_next/static|_next/image|favicon.ico).*)'],
};
