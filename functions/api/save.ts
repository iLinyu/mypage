// POST /api/save — 内容保存核心：会话校验 → 载荷/路径校验 → 分发 op → GitHub 提交。
//
// 安全防线：
//   1. 会话 cookie（HS256 签名 JWT）校验
//   2. Origin 必须等于 SITE_URL（或本地调试地址）
//   3. 自定义头 X-Edit-Request: 1 —— 跨域 fetch 带自定义头会触发 CORS preflight 被浏览器拦截
//   4. 路径白名单（validate.ts）：src/data 白名单文件、posts slug 规则、public 四目录
import type { PagesFunction } from '@cloudflare/workers-types';
import { getConfig, isAllowedOrigin, type Env } from '../_shared/env';
import { parseCookies } from '../_shared/cookies';
import { verifySession } from '../_shared/jwt';
import { commitFile, deleteFile, getFile, GitHubError } from '../_shared/github';
import {
  JSON_FIELDS,
  JSON_PATHS,
  MAX_UPLOAD_BYTES,
  SLUG_RE,
  validateCalendarPayload,
  validateMime,
  validatePostPayload,
  validateUploadPath,
  type PostPayload,
} from '../_shared/validate';
import { serializePost } from '../_shared/markdown';

type SavePayload =
  | { op: 'updateJson'; path: string; field: string; value: unknown }
  | { op: 'replaceJson'; path: string; value: unknown }
  | { op: 'uploadFile'; path: string; data: string; contentType: string }
  | { op: 'writePost'; slug: string; data: PostPayload; body: string }
  | { op: 'deletePost'; slug: string };

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const err = (status: number, error: string, detail = ''): Response =>
  json({ ok: false, error, detail }, status);

function isJsonPath(path: string): path is (typeof JSON_PATHS)[number] {
  return (JSON_PATHS as readonly string[]).includes(path);
}

/** base64 解码并检查体积 */
function decodeBase64(data: string): { bytes: Uint8Array } | { error: string } {
  try {
    const binary = atob(data);
    if (binary.length > MAX_UPLOAD_BYTES) {
      return { error: `文件超过 ${MAX_UPLOAD_BYTES / 1024 / 1024}MB 上限` };
    }
    return { bytes: Uint8Array.from(binary, (c) => c.charCodeAt(0)) };
  } catch {
    return { error: 'base64 数据无效' };
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  // ---- 请求形状校验 ----
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return err(400, 'invalid_request', '需要 application/json');
  }

  // ---- CSRF 防线 ----
  let cfg;
  try {
    cfg = getConfig(env);
  } catch (e) {
    console.error(e);
    return err(500, 'server_config_error', '服务器缺少环境变量配置');
  }
  if (!isAllowedOrigin(request.headers.get('origin'), cfg.siteUrl)) {
    return err(403, 'forbidden', '来源不可信');
  }
  if (request.headers.get('x-edit-request') !== '1') {
    return err(403, 'forbidden', '缺少编辑请求头');
  }

  // ---- 会话校验 ----
  const session = await verifySession(
    parseCookies(request.headers.get('cookie'))['session'] ?? '',
    cfg.sessionSecret,
  );
  if (!session) return err(401, 'unauthorized', '请先登录');

  // ---- 载荷解析 ----
  let payload: SavePayload;
  try {
    payload = (await request.json()) as SavePayload;
  } catch {
    return err(400, 'invalid_request', 'JSON 解析失败');
  }

  const committer = {
    name: session.login,
    email: `${session.uid}+${session.login}@users.noreply.github.com`,
  };

  try {
    switch (payload.op) {
      // ---- 更新 JSON 文件的单个顶层字段 ----
      case 'updateJson': {
        if (!isJsonPath(payload.path)) return err(403, 'forbidden_path');
        const fields = JSON_FIELDS[payload.path] ?? [];
        if (!fields.includes(payload.field)) return err(403, 'forbidden_path');

        const file = await getFile(session.token, cfg.owner, cfg.repo, payload.path, cfg.branch);
        if (!file) return err(404, 'not_found', '文件不存在');
        const current = JSON.parse(file.content) as Record<string, unknown>;
        current[payload.field] = payload.value;
        const content = JSON.stringify(current, null, 2) + '\n';
        const commit = await commitFile(
          session.token,
          cfg,
          payload.path,
          content,
          `content: update ${payload.path.replace('src/data/', '').replace('.json', '')}.${payload.field}`,
          committer,
        );
        return json({ ok: true, op: payload.op, commit });
      }

      // ---- 整文件/整数组替换 ----
      case 'replaceJson': {
        if (!isJsonPath(payload.path)) return err(403, 'forbidden_path');
        if (typeof payload.value !== 'object' || payload.value === null) {
          return err(400, 'invalid_request', 'replaceJson 的 value 必须是对象或数组');
        }
        // 日历手记是用户逐日写的长文本：整文件替换时校验日期、去重、限长并排序
        let nextValue: unknown = payload.value;
        if (payload.path === 'src/data/calendar.json') {
          const checked = validateCalendarPayload(payload.value);
          if ('error' in checked) return err(400, 'invalid_request', checked.error);
          nextValue = checked.data;
        }
        const name = payload.path.replace('src/data/', '').replace('.json', '');
        const content = JSON.stringify(nextValue, null, 2) + '\n';
        const commit = await commitFile(
          session.token,
          cfg,
          payload.path,
          content,
          `content: update ${name}`,
          committer,
        );
        return json({ ok: true, op: payload.op, commit });
      }

      // ---- 上传图片/音频 ----
      case 'uploadFile': {
        const target = validateUploadPath(payload.path);
        if (!target) return err(403, 'forbidden_path');
        if (!validateMime(target.dir, payload.contentType)) {
          return err(400, 'invalid_request', '不支持的文件类型');
        }
        const decoded = decodeBase64(payload.data);
        if ('error' in decoded) return err(400, 'invalid_request', decoded.error);

        // 二进制文件以 base64 原文提交（ContentIsBase64），避免 UTF-8 往返损坏数据
        const commit = await commitFile(
          session.token,
          cfg,
          payload.path,
          payload.data,
          `upload: ${payload.path}`,
          committer,
          { contentIsBase64: true },
        );
        return json({ ok: true, op: payload.op, commit, path: `/${target.dir}/${target.filename}` });
      }

      // ---- 新建/更新文章 ----
      case 'writePost': {
        if (!SLUG_RE.test(payload.slug)) return err(400, 'invalid_request', 'slug 只允许小写字母数字连字符');
        const validated = validatePostPayload(payload.data);
        if ('error' in validated) return err(400, 'invalid_request', validated.error);
        if (typeof payload.body !== 'string') return err(400, 'invalid_request', '正文必须是字符串');

        const path = `src/content/posts/${payload.slug}.md`;
        const existing = await getFile(session.token, cfg.owner, cfg.repo, path, cfg.branch);
        const content = serializePost(validated.data, payload.body);
        const commit = await commitFile(
          session.token,
          cfg,
          path,
          content,
          `post: ${existing ? 'update' : 'create'} ${payload.slug}`,
          committer,
        );
        return json({ ok: true, op: payload.op, commit });
      }

      // ---- 删除文章 ----
      case 'deletePost': {
        if (!SLUG_RE.test(payload.slug)) return err(400, 'invalid_request');
        const path = `src/content/posts/${payload.slug}.md`;
        const file = await getFile(session.token, cfg.owner, cfg.repo, path, cfg.branch);
        if (!file) return err(404, 'not_found', '文章不存在');
        const commit = await deleteFile(
          session.token,
          cfg.owner,
          cfg.repo,
          path,
          `post: delete ${payload.slug}`,
          cfg.branch,
          committer,
          file.sha,
        );
        return json({ ok: true, op: payload.op, commit });
      }

      default:
        return err(400, 'invalid_request', '未知操作类型');
    }
  } catch (e) {
    if (e instanceof GitHubError) {
      if (e.status === 403) {
        return err(502, 'github_error', 'GitHub 拒绝了提交（token 可能已过期或无仓库权限）');
      }
      return err(502, 'github_error', `GitHub 提交失败: ${e.message}`);
    }
    console.error('save failed:', e);
    return err(500, 'internal_error', '保存失败，请查看 Functions 日志');
  }
};
