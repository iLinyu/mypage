// GET /auth/callback — OAuth 回调：校验 state → 换 token → 白名单校验 → 签会话 cookie
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, type Env } from '../_shared/env';
import { clearCookie, parseCookies, serializeCookie } from '../_shared/cookies';
import { signSession } from '../_shared/jwt';
import { exchangeCodeForToken, getUser, revokeToken } from '../_shared/github';

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const cfg = getConfig(env);
  const url = new URL(request.url);

  const redirect = (query: string): Response => {
    const headers = new Headers();
    headers.set('Location', `/login${query}`);
    // 无论成功失败，state 只用一次
    headers.append('Set-Cookie', clearCookie('oauth_state', '/auth/callback'));
    return new Response(null, { status: 302, headers });
  };

  const error = url.searchParams.get('error');
  if (error) return redirect('?error=denied');

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookieState = parseCookies(request.headers.get('cookie'))['oauth_state'];
  if (!code || !state || state !== cookieState) return redirect('?error=state');

  try {
    const token = await exchangeCodeForToken(code, cfg.clientId, cfg.clientSecret);
    const user = await getUser(token);

    if (cfg.allowedLogins && !cfg.allowedLogins.includes(user.login)) {
      await revokeToken(token, cfg.clientId);
      return redirect('?error=forbidden');
    }

    const session = await signSession(
      { login: user.login, uid: user.id, token },
      cfg.sessionSecret,
    );

    const headers = new Headers();
    headers.set('Location', '/login?ok=1');
    headers.append('Set-Cookie', clearCookie('oauth_state', '/auth/callback'));
    headers.append(
      'Set-Cookie',
      serializeCookie('session', session, {
        maxAge: 604800, // 7 天
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      }),
    );
    return new Response(null, { status: 302, headers });
  } catch (err) {
    console.error('oauth callback failed:', err);
    return redirect('?error=failed');
  }
};
