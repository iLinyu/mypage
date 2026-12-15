// GitHub REST API 封装：OAuth token 交换、用户信息、Contents 读写删、token 吊销。

const API = 'https://api.github.com';
const BASE_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'lin-notes-editor',
  'X-GitHub-Api-Version': '2022-11-28',
};

function authHeaders(token: string): Record<string, string> {
  return { ...BASE_HEADERS, Authorization: `Bearer ${token}` };
}

export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** UTF-8 安全 base64（btoa 只能处理 latin1） */
export function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function fromBase64(b64: string): string {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
}

export async function exchangeCodeForToken(
  code: string,
  clientId: string,
  clientSecret: string,
): Promise<string> {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'lin-notes-editor',
    },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
  });
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  const data = (await res.json()) as { access_token?: string; error?: string };
  if (!data.access_token) {
    throw new Error(`token exchange error: ${data.error ?? 'unknown'}`);
  }
  return data.access_token;
}

export async function getUser(token: string): Promise<GitHubUser> {
  const res = await fetch(`${API}/user`, { headers: authHeaders(token) });
  if (!res.ok) throw new GitHubError(res.status, `get user failed: ${res.status}`);
  return (await res.json()) as GitHubUser;
}

/** 读取文件。不存在返回 null。 */
export async function getFile(
  token: string,
  owner: string,
  repo: string,
  path: string,
  branch: string,
): Promise<{ sha: string; content: string } | null> {
  const res = await fetch(
    `${API}/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`,
    { headers: authHeaders(token) },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubError(res.status, `get file failed: ${res.status}`);
  const data = (await res.json()) as { sha: string; content?: string };
  if (!data.content) throw new GitHubError(500, 'get file: unexpected response');
  return { sha: data.sha, content: fromBase64(data.content.replace(/\n/g, '')) };
}

export interface CommitResult {
  sha: string;
  htmlUrl: string;
}

export interface Committer {
  name: string;
  email: string;
}

/** 新建（无 sha）或更新（带 sha）文件。contentIsBase64=true 时 content 直接作为 base64 提交（二进制上传用） */
export async function putFile(
  token: string,
  owner: string,
  repo: string,
  path: string,
  content: string,
  message: string,
  branch: string,
  committer: Committer,
  sha?: string,
  opts?: { contentIsBase64?: boolean },
): Promise<CommitResult> {
  const body: Record<string, unknown> = {
    message,
    content: opts?.contentIsBase64 ? content : toBase64(content),
    branch,
    committer,
  };
  if (sha) body.sha = sha;

  const res = await fetch(`${API}/repos/${owner}/${repo}/contents/${path}`, {
    method: 'PUT',
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new GitHubError(res.status, `put file failed: ${res.status}`);
  }
  const data = (await res.json()) as {
    commit?: { sha?: string; html_url?: string };
  };
  return {
    sha: data.commit?.sha ?? '',
    htmlUrl: data.commit?.html_url ?? '',
  };
}

export async function deleteFile(
  token: string,
  owner: string,
  repo: string,
  path: string,
  message: string,
  branch: string,
  committer: Committer,
  sha: string,
): Promise<CommitResult> {
  const res = await fetch(`${API}/repos/${owner}/${repo}/contents/${path}`, {
    method: 'DELETE',
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sha, branch, committer }),
  });
  if (!res.ok) {
    throw new GitHubError(res.status, `delete file failed: ${res.status}`);
  }
  const data = (await res.json()) as {
    commit?: { sha?: string; html_url?: string };
  };
  return {
    sha: data.commit?.sha ?? '',
    htmlUrl: data.commit?.html_url ?? '',
  };
}

/** 尽力吊销 token（登出时调用，失败不影响登出） */
export async function revokeToken(token: string, clientId: string): Promise<void> {
  try {
    await fetch(`${API}/applications/${clientId}/token`, {
      method: 'DELETE',
      headers: {
        ...BASE_HEADERS,
        Authorization: `Basic ${toBase64(`${clientId}:`)}`,
      },
      body: JSON.stringify({ access_token: token }),
    });
  } catch {
    /* 忽略：吊销失败只意味着 token 在到期前仍有效 */
  }
}

/** 提交文件到仓库，遇到 409/422 冲突（他人并发提交）时重新取 sha 重试一次 */
export async function commitFile(
  token: string,
  cfg: { owner: string; repo: string; branch: string },
  path: string,
  content: string,
  message: string,
  committer: Committer,
  opts?: { contentIsBase64?: boolean },
): Promise<CommitResult> {
  let sha = (await getFile(token, cfg.owner, cfg.repo, path, cfg.branch))?.sha;
  for (let attempt = 0; ; attempt++) {
    try {
      return await putFile(
        token,
        cfg.owner,
        cfg.repo,
        path,
        content,
        message,
        cfg.branch,
        committer,
        sha,
        opts,
      );
    } catch (err) {
      const isConflict =
        err instanceof GitHubError && (err.status === 409 || err.status === 422);
      if (isConflict && attempt === 0) {
        sha = (await getFile(token, cfg.owner, cfg.repo, path, cfg.branch))?.sha;
        continue;
      }
      throw err;
    }
  }
}
