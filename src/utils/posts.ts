import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;

/** 已发布文章，按发布时间倒序 */
export async function getPublishedPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  return posts.sort(
    (a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime(),
  );
}

export interface TagCount {
  tag: string;
  count: number;
}

export function collectTags(posts: Post[]): TagCount[] {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.data.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}

export function postUrl(post: Post): string {
  return `/posts/${post.id}/`;
}

let titleNameCache: WeakMap<Post, string> | null = null;

/**
 * 文章标题共享元素转场的名字：列表页与正文页必须算出同一个值。
 * slug 清洗成合法 CSS 标识片段，再加 FNV-1a 短哈希避免重名。
 */
export function postTitleTransitionName(post: Post): string {
  if (!titleNameCache) titleNameCache = new WeakMap();
  const cached = titleNameCache.get(post);
  if (cached) return cached;

  let hash = 0x811c9dc5;
  for (let i = 0; i < post.id.length; i++) {
    hash ^= post.id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const slug =
    post.id
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'post';
  const name = `post-title-${slug}-${(hash >>> 0).toString(36)}`;
  titleNameCache.set(post, name);
  return name;
}

export function tagUrl(tag: string): string {
  return `/tags/${encodeURIComponent(tag)}/`;
}
