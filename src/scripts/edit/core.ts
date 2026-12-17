// 编辑模式控制器：dock、开关、[data-edit*] 事件委托、分发到各编辑器。

import { enqueueSave, fetchPostBody, setMockMode } from './api';
import { openImagePopover, openTextPopover } from './popover';
import { toast } from './ui';
import type { PostIndexEntry, SaveResult } from './types';

declare global {
  interface Window {
    __EDIT_POSTS__?: PostIndexEntry[];
  }
}

const STORAGE_KEY = 'edit-mode-on';

function isEditOn(): boolean {
  return document.documentElement.classList.contains('edit-mode');
}

function setEditMode(on: boolean): void {
  document.documentElement.classList.toggle('edit-mode', on);
  if (on) {
    localStorage.setItem(STORAGE_KEY, '1');
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}

/** 保存成功后的统一反馈：乐观更新 DOM + toast */
function handleSaved(selector: string, value: string, result: SaveResult): void {
  if (!result.ok) {
    toast(`保存失败：${result.detail ?? result.error ?? '未知错误'}`, 'error');
    return;
  }
  document.querySelectorAll(selector).forEach((el) => {
    el.textContent = value;
  });
  if (result.mock) {
    toast('开发模式：保存已记录到控制台（未真正写入）', 'info');
  } else {
    toast('已保存到 main 分支，Cloudflare 正在重建，约 1–2 分钟后生效');
  }
}

/** dock「管理」菜单项：所有内容模块的统一添加入口 */
const MANAGE_ITEMS: { label: string; hint: string; action: () => Promise<void> }[] = [
  {
    label: '文章',
    hint: '新建 / 编辑 / 删除',
    action: async () => {
      const { openPostManager } = await import('./post-manager');
      openPostManager();
    },
  },
  {
    label: '相册',
    hint: '照片增删改 + 上传',
    action: async () => {
      const { openListEditor } = await import('./list-editor');
      openListEditor('photos');
    },
  },
  {
    label: '项目',
    hint: '项目增删改 + 封面上传',
    action: async () => {
      const { openListEditor } = await import('./list-editor');
      openListEditor('projects');
    },
  },
  {
    label: '友链',
    hint: '友链增删改',
    action: async () => {
      const { openListEditor } = await import('./list-editor');
      openListEditor('friends');
    },
  },
  {
    label: '音乐歌单',
    hint: '歌曲增删改 + 音频上传',
    action: async () => {
      const { openListEditor } = await import('./list-editor');
      openListEditor('music.playlist');
    },
  },
  {
    label: '导航',
    hint: '页头菜单项',
    action: async () => {
      const { openListEditor } = await import('./list-editor');
      openListEditor('site.nav');
    },
  },
  {
    label: '社交链接',
    hint: 'GitHub / 邮箱 / RSS',
    action: async () => {
      const { openListEditor } = await import('./list-editor');
      openListEditor('site.social');
    },
  },
];

/** 编辑 UI 的挂载点：persist 的 #edit-root，换页不销毁；兜底 body */
function editRoot(): HTMLElement {
  return document.getElementById('edit-root') ?? document.body;
}

function mountDock(login: string): void {
  const wrap = document.createElement('div');
  wrap.className = 'edit-dock-wrap';
  const dock = document.createElement('div');
  dock.className = 'edit-dock';
  dock.innerHTML = `
    <button type="button" class="edit-dock-btn edit-dock-toggle" title="切换编辑模式">✎ 编辑</button>
    <button type="button" class="edit-dock-btn" data-dock="manage" title="内容管理">管理</button>
    <span class="edit-dock-user">@${login}</span>
    <a class="edit-dock-btn" href="/auth/logout" data-astro-reload title="退出登录">退出</a>
  `;
  wrap.appendChild(dock);

  const toggle = dock.querySelector<HTMLButtonElement>('.edit-dock-toggle')!;
  const syncToggle = (): void => {
    toggle.classList.toggle('is-on', isEditOn());
    toggle.textContent = isEditOn() ? '✓ 编辑中' : '✎ 编辑';
  };
  toggle.addEventListener('click', () => {
    setEditMode(!isEditOn());
    syncToggle();
    if (isEditOn()) {
      toast('编辑模式已开启：点击带虚线框的内容即可修改', 'info');
    }
  });

  // 「管理」菜单：所有模块的统一添加入口，任何页面都能打开
  const manageBtn = dock.querySelector<HTMLButtonElement>('[data-dock="manage"]')!;
  manageBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (wrap.querySelector('.edit-dock-menu')) {
      wrap.querySelector('.edit-dock-menu')!.remove();
      return;
    }
    const menu = document.createElement('div');
    menu.className = 'edit-dock-menu';
    menu.innerHTML = `
      <p class="edit-dock-menu-title">内容管理</p>
      ${MANAGE_ITEMS.map(
        (item, i) => `
          <button type="button" class="edit-dock-menu-item" data-menu-item="${i}">
            <span class="edit-dock-menu-label">${item.label}</span>
            <span class="edit-dock-menu-hint">${item.hint}</span>
          </button>`,
      ).join('')}
      <p class="edit-dock-menu-note">头像 / 昵称：打开编辑模式后，直接点击首页上的头像和名字即可修改。保存的内容提交到 main 分支，1–2 分钟后同步到全站（含首页）。</p>
    `;
    wrap.appendChild(menu);
    menu.querySelectorAll<HTMLButtonElement>('[data-menu-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        menu.remove();
        void MANAGE_ITEMS[Number(btn.dataset.menuItem)].action();
      });
    });
    const closeMenu = (ev: MouseEvent): void => {
      if (!wrap.contains(ev.target as Node)) {
        menu.remove();
        document.removeEventListener('click', closeMenu);
      }
    };
    window.setTimeout(() => document.addEventListener('click', closeMenu), 0);
  });

  editRoot().appendChild(wrap);
  syncToggle();
}

async function onDocumentClick(e: MouseEvent): Promise<void> {
  if (!isEditOn()) return;
  const target = e.target as Element;
  // 编辑器自身与 dock（含管理菜单）内的点击不处理
  if (target.closest('.edit-dock-wrap, .edit-popover, .edit-modal')) return;

  const el = target.closest<HTMLElement>(
    '[data-edit], [data-edit-image], [data-edit-array], [data-edit-post]',
  );
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();

  const array = el.getAttribute('data-edit-array');
  if (array) {
    const { openListEditor } = await import('./list-editor');
    openListEditor(array);
    return;
  }
  const image = el.getAttribute('data-edit-image');
  if (image) {
    openImagePopover(el, image);
    return;
  }
  const post = el.getAttribute('data-edit-post');
  if (post) {
    await openPostField(el, post);
    return;
  }
  const edit = el.getAttribute('data-edit');
  if (edit) {
    openJsonField(el, edit);
  }
}

/** JSON 标量字段就地编辑（data-edit="file.field"） */
function openJsonField(anchor: HTMLElement, desc: string): void {
  const [file, field] = desc.split('.');
  if (!file || !field) return;
  openTextPopover({
    anchor,
    initial: anchor.textContent?.trim() ?? '',
    onSave: async (value) => {
      const res = await enqueueSave({
        op: 'updateJson',
        path: `src/data/${file}.json`,
        field,
        value,
      });
      handleSaved(`[data-edit="${desc}"]`, value, res);
    },
  });
}

/** 文章字段就地编辑（data-edit-post="slug:field"） */
async function openPostField(anchor: HTMLElement, desc: string): Promise<void> {
  const idx = desc.indexOf(':');
  const slug = desc.slice(0, idx);
  const field = desc.slice(idx + 1);
  const entry = window.__EDIT_POSTS__?.find((p) => p.id === slug);
  if (!entry) {
    toast('找不到该文章（可能尚未重建）', 'error');
    return;
  }

  if (field === 'body' || field === 'meta') {
    const { openPostEditor } = await import('./post-editor');
    openPostEditor(entry, field === 'meta' ? 'meta' : 'body');
    return;
  }

  const initial =
    field === 'tags'
      ? entry.tags.join(', ')
      : anchor.textContent?.trim() ?? '';
  openTextPopover({
    anchor,
    initial,
    placeholder: field === 'tags' ? '逗号分隔多个标签' : undefined,
    onSave: async (value) => {
      const bodyRes = await fetchPostBody(slug);
      if (!bodyRes.ok || bodyRes.body === undefined) {
        toast('无法获取文章正文，请稍后重试', 'error');
        return;
      }
      const data: PostIndexEntry = { ...entry };
      if (field === 'tags') {
        data.tags = value
          .split(/[,，、\s]+/)
          .map((t) => t.trim())
          .filter(Boolean);
      } else if (field === 'title') {
        data.title = value;
      } else if (field === 'description') {
        data.description = value;
      } else {
        toast(`不支持的字段：${field}`, 'error');
        return;
      }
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
        body: bodyRes.body,
      });
      // 同步本地索引，避免后续编辑用旧数据
      if (res.ok) {
        entry.tags = data.tags;
        entry.title = data.title;
        entry.description = data.description;
      }
      const displayValue =
        field === 'tags' ? data.tags.join(', ') : value;
      handleSaved(`[data-edit-post="${desc}"]`, displayValue, res);
    },
  });
}

/** 入口：boot.ts 在 /api/me 通过后调用。CSS 以 ?inline 打进本模块，随动态加载注入。 */
export async function mountEditor(login: string, mock: boolean): Promise<void> {
  const css = (await import('../../styles/edit.css?inline')) as { default: string };
  // head 在 SPA 换页时会被整体替换，样式注入到 persist 的挂载点里才能跨页存活
  const style = document.createElement('style');
  style.textContent = css.default;
  editRoot().appendChild(style);

  setMockMode(mock);
  mountDock(login);
  if (localStorage.getItem(STORAGE_KEY) === '1') setEditMode(true);
  // 捕获阶段监听：卡片本身是链接时（如相册卡里的贴纸），先于 ClientRouter 的冒泡监听拦下点击，
  // 否则路由会先把页面切走，编辑弹窗还没打开就没了。
  document.addEventListener('click', (e) => void onDocumentClick(e), true);
  // SPA 换页会重置 <html> 属性（含 edit-mode 类），换页后重新应用开关状态
  document.addEventListener('astro:after-swap', () => {
    if (localStorage.getItem(STORAGE_KEY) === '1') setEditMode(true);
  });
}
