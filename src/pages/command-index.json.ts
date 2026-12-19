// 命令面板的静态索引：命令面板首次打开时懒加载，不必把文章列表塞进每个页面的 HTML。
import type { APIRoute } from 'astro';
import { SITE } from '../config';
import { formatMonthDay } from '../utils/formatDate';
import { collectTags, getPublishedPosts, postUrl, tagUrl } from '../utils/posts';

interface PageEntry {
  label: string;
  href: string;
  hint?: string;
}

export const GET: APIRoute = async () => {
  const posts = await getPublishedPosts();
  const tags = collectTags(posts);

  const pages: PageEntry[] = [];
  const seen = new Set<string>();
  const addPage = (entry: PageEntry) => {
    if (entry.href === '/login/' || seen.has(entry.href)) return;
    seen.add(entry.href);
    pages.push(entry);
  };

  for (const item of SITE.nav) addPage({ label: item.label, href: item.href, hint: '页面' });
  addPage({ label: '标签', href: '/tags/', hint: '按标签浏览全部文章' });
  addPage({ label: '搜索', href: '/search/', hint: '打开完整搜索页' });

  const body = {
    pages,
    posts: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description ?? '',
      tags: post.data.tags,
      url: postUrl(post),
      meta: `${formatMonthDay(post.data.pubDate)}${post.data.tags[0] ? ` · ${post.data.tags[0]}` : ''}`,
    })),
    tags: tags.map(({ tag, count }) => ({
      name: tag,
      count,
      url: tagUrl(tag),
    })),
  };

  return new Response(JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
    },
  });
};
