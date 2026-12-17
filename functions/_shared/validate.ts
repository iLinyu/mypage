// 保存载荷与路径校验。纯函数，前端编辑器遵守同一套规则（规则表在此单一来源）。

/** updateJson / replaceJson 允许写入的 JSON 文件 */
export const JSON_PATHS = [
  'src/data/site.json',
  'src/data/profile.json',
  'src/data/music.json',
  'src/data/photos.json',
  'src/data/projects.json',
  'src/data/friends.json',
] as const;

/** updateJson 允许修改的顶层字段 */
export const JSON_FIELDS: Record<string, readonly string[]> = {
  'src/data/site.json': [
    'title',
    'wordmark',
    'tagline',
    'description',
    'author',
    'url',
    'twikooEnvId',
    'favicon',
    'ogImage',
    'nav',
    'social',
    'analytics',
  ],
  'src/data/profile.json': [
    'name',
    'avatar',
    'role',
    'status',
    'location',
    'timezone',
    'since',
    'headlineLead',
    'headlineHighlight',
    'bio',
    'heroImage',
    'heroAlt',
    'stickerImage',
    'lionSticker',
    'courierSticker',
    'sparkSticker',
  ],
  'src/data/music.json': ['title', 'note', 'playlist'],
};

/** 文章 slug：小写字母数字连字符，天然杜绝路径穿越 */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
];

/** 单文件上限 8MB（GitHub 上限 100MB；8MB 足够照片与压缩音频，也低于 Functions 请求体限制） */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export interface UploadTarget {
  dir: 'images' | 'photos' | 'projects' | 'music';
  filename: string;
}

/** 上传路径校验：public/{images,photos,projects,music}/{文件名}，禁子目录 */
export function validateUploadPath(path: string): UploadTarget | null {
  const m = /^public\/(images|photos|projects|music)\/([a-zA-Z0-9._-]+)$/.exec(path);
  if (!m) return null;
  return { dir: m[1] as UploadTarget['dir'], filename: m[2] };
}

export function validateMime(dir: UploadTarget['dir'], mime: string): boolean {
  if (IMAGE_MIMES.includes(mime)) return true;
  return dir === 'music' && mime.startsWith('audio/');
}

export interface PostPayload {
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  tags: string[];
  draft: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 文章载荷校验：返回人话错误，合法则 null */
export function validatePostPayload(data: unknown): { error: string } | { data: PostPayload } {
  if (typeof data !== 'object' || data === null) return { error: '文章数据格式错误' };
  const d = data as Record<string, unknown>;

  if (typeof d.title !== 'string' || d.title.trim() === '') {
    return { error: '标题不能为空' };
  }
  if (d.title.length > 120) return { error: '标题不能超过 120 字' };
  if (typeof d.description !== 'string') return { error: '摘要必须是字符串' };
  if (typeof d.pubDate !== 'string' || !DATE_RE.test(d.pubDate)) {
    return { error: '发布日期格式应为 YYYY-MM-DD' };
  }
  if (d.updatedDate !== undefined && d.updatedDate !== '' && (typeof d.updatedDate !== 'string' || !DATE_RE.test(d.updatedDate))) {
    return { error: '更新日期格式应为 YYYY-MM-DD' };
  }
  if (!Array.isArray(d.tags) || !d.tags.every((t) => typeof t === 'string')) {
    return { error: '标签必须是字符串数组' };
  }
  if (typeof d.draft !== 'boolean') return { error: 'draft 必须是布尔值' };

  return {
    data: {
      title: d.title.trim(),
      description: d.description,
      pubDate: d.pubDate,
      updatedDate: typeof d.updatedDate === 'string' && d.updatedDate ? d.updatedDate : undefined,
      tags: d.tags,
      draft: d.draft,
    },
  };
}
