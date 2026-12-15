// GET /api/me — 会话状态探测。前端引导脚本据此决定是否加载编辑 UI。
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, type Env } from '../_shared/env';
import { parseCookies } from '../_shared/cookies';
import { verifySession } from '../_shared/jwt';

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const cfg = getConfig(env);
  const session = await verifySession(
    parseCookies(request.headers.get('cookie'))['session'] ?? '',
    cfg.sessionSecret,
  );
  if (!session) {
    return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({ ok: true, login: session.login }), {
    headers: { 'Content-Type': 'application/json' },
  });
};
