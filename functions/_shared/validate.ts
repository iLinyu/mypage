// 保存载荷与路径校验。纯函数，前端编辑器遵守同一套规则（规则表在此单一来源）。

/** updateJson / replaceJson 允许写入的 JSON 文件 */
export const JSON_PATHS = [
  'src/data/site.json',
  'src/data/profile.json',
  'src/data/music.json',
  'src/data/photos.json',
  'src/data/projects.json',
  'src/data/friends.json',
  'src/data/calendar.json',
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

// ---- 日历手记 ----
export const CALENDAR_NOTE_MAX_CHARS = 2000;
export const CALENDAR_MAX_NOTES = 1000;

export interface CalendarNotePayload {
  date: string;
  text: string;
}

const isValidDateKey = (value: string): boolean => {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};

/**
 * 整文件替换时校验 calendar.json：{ notes: [{ date: 'YYYY-MM-DD', text }] }。
 * 去掉空记录、按日期排序，返回可直接写入仓库的规范结构。
 */
export function validateCalendarPayload(
  value: unknown,
): { error: string } | { data: { notes: CalendarNotePayload[] } } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { error: '日历记录格式错误' };
  }
  const rawNotes = (value as { notes?: unknown }).notes;
  if (!Array.isArray(rawNotes)) return { error: '日历数据需要包含 notes 数组' };
  if (rawNotes.length > CALENDAR_MAX_NOTES) {
    return { error: `日历记录不能超过 ${CALENDAR_MAX_NOTES} 条` };
  }

  const byDate = new Map<string, string>();
  for (const item of rawNotes) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { error: '日历记录条目格式错误' };
    }
    const date = (item as { date?: unknown }).date;
    const text = (item as { text?: unknown }).text;
    if (typeof date !== 'string' || !isValidDateKey(date)) {
      return { error: '日期格式应为有效的 YYYY-MM-DD' };
    }
    if (typeof text !== 'string') return { error: `${date} 的内容必须是文字` };
    if (byDate.has(date)) return { error: `${date} 出现了重复记录` };
    const trimmed = text.trim();
    if (trimmed.length > CALENDAR_NOTE_MAX_CHARS) {
      return { error: `${date} 的记录超过 ${CALENDAR_NOTE_MAX_CHARS} 字` };
    }
    if (trimmed) byDate.set(date, trimmed);
  }

  const notes = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, text]) => ({ date, text }));
  return { data: { notes } };
}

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
