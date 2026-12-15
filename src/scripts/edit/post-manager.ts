// 文章管理 modal：列表（含草稿标注）、新建、删除、打开编辑器。

import { enqueueSave } from './api';
import { openModal, toast } from './ui';
import type { PostIndexEntry } from './types';

declare global {
  interface Window {
    __EDIT_POSTS__?: PostIndexEntry[];
  }
}

export async function openPostManager(): Promise<void> {
  const modal = openModal('文章管理');
  const list = document.createElement('div');
  list.className = 'edit-post-list';
  modal.body.appendChild(list);

  const render = (): void => {
    const posts = [...(window.__EDIT_POSTS__ ?? [])].sort((a, b) =>
      b.pubDate.localeCompare(a.pubDate),
    );
    list.innerHTML = '';
    if (posts.length === 0) {
      list.innerHTML = '<p class="empty-state">还没有文章。</p>';
      return;
    }
    for (const post of posts) {
      const row = document.createElement('div');
      row.className = 'edit-post-row';
      const info = document.createElement('div');
      info.className = 'edit-post-info';
      const title = document.createElement('span');
      title.className = 'edit-post-title';
      title.textContent = post.title;
      info.appendChild(title);
      if (post.draft) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = '草稿';
        info.appendChild(badge);
      }
      const meta = document.createElement('span');
      meta.className = 'edit-post-meta';
      meta.textContent = `${post.id} · ${post.pubDate}${post.tags.length ? ' · ' + post.tags.join(', ') : ''}`;
      info.appendChild(meta);
      row.appendChild(info);

      const actions = document.createElement('div');
      actions.className = 'edit-post-actions';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-ghost btn-small';
      editBtn.textContent = '编辑';
      editBtn.addEventListener('click', () => {
        modal.close();
        void import('./post-editor').then(({ openPostEditor }) =>
          openPostEditor(post),
        );
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-small edit-post-del';
      delBtn.textContent = '删除';
      delBtn.addEventListener('click', () => {
        if (!window.confirm(`确定删除文章「${post.title}」？删除会提交一个 commit，可从 Git 历史恢复。`)) {
          return;
        }
        void (async () => {
          delBtn.disabled = true;
          const res = await enqueueSave({ op: 'deletePost', slug: post.id });
          delBtn.disabled = false;
          if (!res.ok) {
            toast(`删除失败：${res.detail ?? res.error ?? ''}`, 'error');
            return;
          }
          window.__EDIT_POSTS__ = (window.__EDIT_POSTS__ ?? []).filter(
            (p) => p.id !== post.id,
          );
          render();
          toast(res.mock ? '开发模式：删除已记录到控制台' : '文章已删除，1–2 分钟后生效');
        })();
      });
      actions.append(editBtn, delBtn);
      row.appendChild(actions);
      list.appendChild(row);
    }
  };
  render();

  const newBtn = document.createElement('button');
  newBtn.type = 'button';
  newBtn.className = 'btn btn-primary btn-small';
  newBtn.textContent = '+ 新建文章';
  newBtn.addEventListener('click', () => {
    modal.close();
    void import('./post-editor').then(({ openPostEditor }) =>
      openPostEditor(null),
    );
  });
  modal.el.querySelector('.edit-modal-foot')!.appendChild(newBtn);
}
