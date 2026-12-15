// 编辑模式前端共享类型。与 functions/_shared/validate.ts 的规则保持一致。

export interface PostFrontmatter {
  title: string;
  description: string;
  pubDate: string; // YYYY-MM-DD
  updatedDate?: string;
  tags: string[];
  draft: boolean;
}

export interface PostIndexEntry extends PostFrontmatter {
  id: string; // slug
}

export type SavePayload =
  | { op: 'updateJson'; path: string; field: string; value: unknown }
  | { op: 'replaceJson'; path: string; value: unknown }
  | { op: 'uploadFile'; path: string; data: string; contentType: string }
  | { op: 'writePost'; slug: string; data: PostFrontmatter; body: string }
  | { op: 'deletePost'; slug: string };

export interface SaveResult {
  ok: boolean;
  op?: string;
  commit?: { sha: string; htmlUrl: string };
  path?: string;
  error?: string;
  detail?: string;
  /** 本地 mock 保存（astro dev 无 Functions） */
  mock?: boolean;
}

export interface PostBodyResult {
  ok: boolean;
  body?: string;
  error?: string;
}
