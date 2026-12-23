import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const baseUrl = process.env.APP_URL || request.url;
  // Сюда же попадает тот, у кого отключили доступ: объясняем это на странице входа
  const denied = new URL(request.url).searchParams.get('error') === 'denied';
  const response = NextResponse.redirect(new URL(denied ? '/login?error=denied' : '/login', baseUrl));
  response.cookies.delete('session');
  return response;
}
