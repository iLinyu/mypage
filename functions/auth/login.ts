// GET /auth/login — 生成 state 并跳转 GitHub 授权页
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, type Env } from '../_shared/env';
import { serializeCookie } from '../_shared/cookies';

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const cfg = getConfig(env);

  // 64 位十六进制随机 state（randomUUID 去连字符拼接两次）
  const state =
    crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: `${cfg.siteUrl}/auth/callback`,
    scope: 'repo',
    state,
  });

  const headers = new Headers();
  headers.set(
    'Location',
    `https://github.com/login/oauth/authorize?${params.toString()}`,
  );
  headers.append(
    'Set-Cookie',
    serializeCookie('oauth_state', state, {
      maxAge: 600,
      path: '/auth/callback',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }),
  );

  return new Response(null, { status: 302, headers });
};
