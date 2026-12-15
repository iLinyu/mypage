// 环境变量读取与校验。缺变量时抛错，错误信息会出现在 Functions 日志里。

export interface Env {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  SESSION_SECRET?: string;
  SITE_URL?: string;
  GITHUB_ALLOWED_LOGINS?: string;
  ALLOW_LOCAL_PAT?: string;
}

export interface EditorConfig {
  clientId: string;
  clientSecret: string;
  owner: string;
  repo: string;
  branch: string;
  sessionSecret: string;
  siteUrl: string;
  /** 逗号分隔的登录名白名单，未配置则为 null（不限制） */
  allowedLogins: string[] | null;
  /** 仅本地调试开启：允许用 PAT 直接登录 */
  allowLocalPat: boolean;
}

export function getConfig(env: Env): EditorConfig {
  const required = [
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
    'GITHUB_OWNER',
    'GITHUB_REPO',
    'SESSION_SECRET',
    'SITE_URL',
  ] as const;
  const missing = required.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(
      `缺少环境变量: ${missing.join(', ')}（在 Cloudflare Pages 项目设置或本地 .dev.vars 中配置）`,
    );
  }
  return {
    clientId: env.GITHUB_CLIENT_ID!,
    clientSecret: env.GITHUB_CLIENT_SECRET!,
    owner: env.GITHUB_OWNER!,
    repo: env.GITHUB_REPO!,
    branch: env.GITHUB_BRANCH || 'main',
    sessionSecret: env.SESSION_SECRET!,
    siteUrl: env.SITE_URL!.replace(/\/+$/, ''),
    allowedLogins: env.GITHUB_ALLOWED_LOGINS
      ? env.GITHUB_ALLOWED_LOGINS.split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : null,
    allowLocalPat: env.ALLOW_LOCAL_PAT === '1',
  };
}

/** 请求来源是否可信：生产域名，或本地调试地址 */
export function isAllowedOrigin(origin: string | null, siteUrl: string): boolean {
  if (!origin) return false;
  if (origin === siteUrl) return true;
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}
