// 文章编辑器（modal）：frontmatter 表单 + markdown 正文 textarea。新建/编辑共用。

import { enqueueSave, fetchPostBody } from './api';
import { openModal, toast } from './ui';
import type { PostIndexEntry } from './types';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

declare global {
  interface Window {
    __EDIT_POSTS__?: PostIndexEntry[];
  }
}

function today(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function syncIndex(slug: string, data: PostIndexEntry): void {
  const list = window.__EDIT_POSTS__ ?? [];
  const idx = list.findIndex((p) => p.id === slug);
  if (idx >= 0) {
    list[idx] = data;
  } else {
    list.push(data);
  }
  window.__EDIT_POSTS__ = list;
}

/** entry 为 null 时是新建文章 */
export async function openPostEditor(
  entry: PostIndexEntry | null,
  tab: 'body' | 'meta' = 'meta',
): Promise<void> {
  const modal = openModal(entry ? `编辑文章 · ${entry.id}` : '新建文章');
  modal.el.classList.add('edit-modal-post');

  modal.body.innerHTML = `
    ${entry ? '' : `
      <label class="edit-form-field">
        <span class="edit-form-label">slug（文件名，小写字母数字连字符）</span>
        <input class="edit-form-input" data-f="slug" type="text" placeholder="my-new-post" />
      </label>`}
    <label class="edit-form-field">
      <span class="edit-form-label">标题（≤120 字）</span>
      <input class="edit-form-input" data-f="title" type="text" />
    </label>
    <label class="edit-form-field">
      <span class="edit-form-label">摘要</span>
      <input class="edit-form-input" data-f="description" type="text" />
    </label>
    <div class="edit-form-row">
      <label class="edit-form-field">
        <span class="edit-form-label">发布日期</span>
        <input class="edit-form-input" data-f="pubDate" type="date" />
      </label>
      <label class="edit-form-field">
        <span class="edit-form-label">更新日期（留空则不显示）</span>
        <input class="edit-form-input" data-f="updatedDate" type="date" />
      </label>
      <label class="edit-form-field">
        <span class="edit-form-label">标签（逗号分隔）</span>
        <input class="edit-form-input" data-f="tags" type="text" />
      </label>
    </div>
    <label class="edit-form-check">
      <input data-f="draft" type="checkbox" />
      <span>草稿（不在站点任何列表/RSS/搜索中出现）</span>
    </label>
    <div class="edit-form-field">
      <span class="edit-form-label">正文（Markdown，保持原格式）</span>
      <textarea class="edit-form-body" data-f="body" rows="18" spellcheck="false"></textarea>
      <span class="edit-form-hint" data-f="body-hint"></span>
    </div>
  `;

  const $ = <T extends HTMLElement = HTMLElement>(f: string): T | null =>
    modal.body.querySelector<T>(`[data-f="${f}"]`);

  const titleInput = $<HTMLInputElement>('title')!;
  const descriptionInput = $<HTMLInputElement>('description')!;
  const pubDateInput = $<HTMLInputElement>('pubDate')!;
  const updatedDateInput = $<HTMLInputElement>('updatedDate')!;
  const tagsInput = $<HTMLInputElement>('tags')!;
  const draftInput = $<HTMLInputElement>('draft')!;
  const bodyInput = $<HTMLTextAreaElement>('body')!;
  const bodyHint = $('body-hint')!;

  if (entry) {
    titleInput.value = entry.title;
    descriptionInput.value = entry.description;
    pubDateInput.value = entry.pubDate;
    // 编辑已有文章时，更新日期默认置今天；用户清空则不写
    updatedDateInput.value = today();
    tagsInput.value = entry.tags.join(', ');
    draftInput.checked = entry.draft;
    bodyHint.textContent = '正在读取正文…';
    const bodyRes = await fetchPostBody(entry.id);
    if (bodyRes.ok && bodyRes.body !== undefined) {
      bodyInput.value = bodyRes.body;
      bodyHint.textContent = `${bodyRes.body.length} 字符`;
    } else {
      bodyHint.textContent = '无法读取正文，保存只会更新 frontmatter 之外的正文为空，请谨慎';
      if (tab === 'body') toast('正文读取失败（本地开发模式不支持）', 'error');
    }
  } else {
    pubDateInput.value = today();
    draftInput.checked = true;
    bodyHint.textContent = '0 字符';
  }

  bodyInput.addEventListener('input', () => {
    bodyHint.textContent = `${bodyInput.value.length} 字符`;
  });

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-primary btn-small';
  saveBtn.textContent = '保存并提交';
  saveBtn.addEventListener('click', () => {
    void (async () => {
      let slug = entry?.id ?? '';
      if (!entry) {
        slug = $<HTMLInputElement>('slug')?.value.trim().toLowerCase() ?? '';
        if (!SLUG_RE.test(slug)) {
          toast('slug 只允许小写字母、数字和连字符，且不能为空', 'error');
          return;
        }
        const exists = (window.__EDIT_POSTS__ ?? []).some((p) => p.id === slug);
        if (exists) {
          toast('该 slug 已存在', 'error');
          return;
        }
      }
      const title = titleInput.value.trim();
      if (!title) {
        toast('标题不能为空', 'error');
        return;
      }
      if (title.length > 120) {
        toast('标题不能超过 120 字', 'error');
        return;
      }
      if (!pubDateInput.value) {
        toast('请选择发布日期', 'error');
        return;
      }

      const data: PostIndexEntry = {
        id: slug,
        title,
        description: descriptionInput.value.trim(),
        pubDate: pubDateInput.value,
        updatedDate: updatedDateInput.value,
        tags: tagsInput.value
          .split(/[,，、\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        draft: draftInput.checked,
      };

      saveBtn.disabled = true;
      saveBtn.textContent = '提交中…';
      try {
        const res = await enqueueSave({
          op: 'writePost',
          slug,
          data: {
            title: data.title,
            description: data.description,
            pubDate: data.pubDate,
            updatedDate: data.updatedDate || undefined,
            tags: data.tags,
            draft: data.draft,
          },
          body: bodyInput.value,
        });
        if (!res.ok) {
          toast(`保存失败：${res.detail ?? res.error ?? ''}`, 'error');
          return;
        }
        syncIndex(slug, data);
        if (res.mock) {
          toast('开发模式：保存已记录到控制台（未真正写入）', 'info');
        } else {
          toast('文章已提交，Cloudflare 正在重建，约 1–2 分钟后生效');
        }
        modal.close();
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = '保存并提交';
      }
    })();
  });
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-ghost btn-small';
  cancelBtn.textContent = '取消';
  cancelBtn.addEventListener('click', modal.close);
  modal.el.querySelector('.edit-modal-foot')!.append(saveBtn, cancelBtn);

  if (tab === 'body') bodyInput.focus();
  else titleInput.focus();
}
