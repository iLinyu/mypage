// POST /auth/local — 仅本地调试（ALLOW_LOCAL_PAT=1）时存在：用 PAT 直接签会话。
// 生产环境不配置 ALLOW_LOCAL_PAT 即天然不存在此端点。
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, isAllowedOrigin, type Env } from '../_shared/env';
import { serializeCookie } from '../_shared/cookies';
import { signSession } from '../_shared/jwt';
import { getUser } from '../_shared/github';

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  const cfg = getConfig(env);
  if (!cfg.allowLocalPat) {
    return new Response(JSON.stringify({ ok: false, error: 'not_found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (!isAllowedOrigin(request.headers.get('origin'), cfg.siteUrl)) {
    return new Response(JSON.stringify({ ok: false, error: 'forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let pat = '';
  try {
    const body = (await request.json()) as { pat?: string };
    pat = body.pat ?? '';
  } catch {
    /* 走下方校验失败分支 */
  }
  if (!pat) {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_request', detail: '缺少 pat' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const user = await getUser(pat);
    const session = await signSession(
      { login: user.login, uid: user.id, token: pat },
      cfg.sessionSecret,
    );
    return new Response(JSON.stringify({ ok: true, login: user.login }), {
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': serializeCookie('session', session, {
          maxAge: 604800,
          path: '/',
          httpOnly: true,
          secure: false, // 本地 http
          sameSite: 'Lax',
        }),
      },
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_request', detail: 'PAT 校验失败' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
