// GET /api/post?slug=xxx — 读取文章正文（剥掉 frontmatter），供文章编辑器打开时按需拉取。
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, type Env } from '../_shared/env';
import { parseCookies } from '../_shared/cookies';
import { verifySession } from '../_shared/jwt';
import { getFile } from '../_shared/github';
import { SLUG_RE } from '../_shared/validate';
import { stripFrontmatter } from '../_shared/markdown';

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const cfg = getConfig(env);
  const session = await verifySession(
    parseCookies(request.headers.get('cookie'))['session'] ?? '',
    cfg.sessionSecret,
  );
  if (!session) return json({ ok: false, error: 'unauthorized' }, 401);

  const slug = new URL(request.url).searchParams.get('slug') ?? '';
  if (!SLUG_RE.test(slug)) return json({ ok: false, error: 'invalid_request' }, 400);

  try {
    const file = await getFile(
      session.token,
      cfg.owner,
      cfg.repo,
      `src/content/posts/${slug}.md`,
      cfg.branch,
    );
    if (!file) return json({ ok: false, error: 'not_found' }, 404);

    const body = stripFrontmatter(file.content);
    return json({ ok: true, slug, body: body ?? file.content });
  } catch {
    return json({ ok: false, error: 'github_error' }, 502);
  }
};
