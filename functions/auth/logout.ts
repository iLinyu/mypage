// GET /auth/logout — 尽力吊销 token 并清会话
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, type Env } from '../_shared/env';
import { clearCookie, parseCookies } from '../_shared/cookies';
import { verifySession } from '../_shared/jwt';
import { revokeToken } from '../_shared/github';

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const cfg = getConfig(env);
  const session = await verifySession(
    parseCookies(request.headers.get('cookie'))['session'] ?? '',
    cfg.sessionSecret,
  );
  if (session) {
    await revokeToken(session.token, cfg.clientId);
  }

  const headers = new Headers();
  headers.set('Location', '/login');
  headers.append('Set-Cookie', clearCookie('session'));
  return new Response(null, { status: 302, headers });
};
