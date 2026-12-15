// 文章 markdown 的最小序列化/解析。不做格式化：正文原样写回，frontmatter 由表单全量重建。

import type { PostPayload } from './validate';

function yamlString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** 组装 frontmatter + 正文 */
export function serializePost(fm: PostPayload, body: string): string {
  const lines: string[] = [];
  lines.push(`title: ${yamlString(fm.title)}`);
  if (fm.description) lines.push(`description: ${yamlString(fm.description)}`);
  lines.push(`pubDate: ${fm.pubDate}`);
  if (fm.updatedDate) lines.push(`updatedDate: ${fm.updatedDate}`);
  if (fm.tags.length > 0) {
    lines.push('tags:');
    for (const tag of fm.tags) lines.push(`  - ${yamlString(tag)}`);
  }
  if (fm.draft) lines.push('draft: true');
  return `---\n${lines.join('\n')}\n---\n\n${body}`;
}

/** 剥掉 frontmatter，返回正文。没有 frontmatter 时返回 null（按原样内容处理）。 */
export function stripFrontmatter(md: string): string | null {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/.exec(md);
  return m ? m[1] : null;
}
