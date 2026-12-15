// 数组表格编辑器（modal）：增删行、上下移、按列输入、图片/音频列上传。
// data-edit-array 取值与 schema 对应关系在 EDITABLE_ARRAYS 里单一维护。

import { enqueueSave } from './api';
import { fileToBase64, openModal, toast } from './ui';

type UploadDir = 'images' | 'photos' | 'projects' | 'music';

type ColumnType = 'text' | 'textarea' | 'tags' | 'image' | 'file' | 'select';

interface ColumnDef {
  key: string;
  label: string;
  type: ColumnType;
  options?: string[];
  placeholder?: string;
}

interface ArraySchema {
  /** 展示名 */
  title: string;
  path: string;
  /** null 表示整个 JSON 文件就是数组 */
  field: string | null;
  uploadDir: UploadDir;
  columns: ColumnDef[];
}

/** 可编辑数组清单。路径与字段与 functions/_shared/validate.ts 的白名单一致。 */
const EDITABLE_ARRAYS: Record<string, ArraySchema> = {
  photos: {
    title: '相册',
    path: 'src/data/photos.json',
    field: null,
    uploadDir: 'photos',
    columns: [
      { key: 'src', label: '图片', type: 'image' },
      { key: 'alt', label: '替代文本', type: 'text', placeholder: '图片描述' },
      { key: 'caption', label: '说明', type: 'text', placeholder: '一句话说明' },
      { key: 'date', label: '日期', type: 'text', placeholder: 'YYYY-MM-DD' },
    ],
  },
  projects: {
    title: '项目',
    path: 'src/data/projects.json',
    field: null,
    uploadDir: 'projects',
    columns: [
      { key: 'cover', label: '封面', type: 'image' },
      { key: 'name', label: '名称', type: 'text' },
      { key: 'description', label: '描述', type: 'textarea' },
      { key: 'href', label: '链接', type: 'text', placeholder: 'https://…' },
      { key: 'label', label: '徽标', type: 'text', placeholder: '如 FEATURED' },
      { key: 'tags', label: '标签', type: 'tags', placeholder: '逗号分隔' },
    ],
  },
  friends: {
    title: '友链',
    path: 'src/data/friends.json',
    field: null,
    uploadDir: 'images',
    columns: [
      { key: 'name', label: '名称', type: 'text' },
      { key: 'href', label: '链接', type: 'text', placeholder: 'https://…' },
      { key: 'description', label: '描述', type: 'text' },
    ],
  },
  'music.playlist': {
    title: '音乐歌单',
    path: 'src/data/music.json',
    field: 'playlist',
    uploadDir: 'music',
    columns: [
      { key: 'cover', label: '封面', type: 'image' },
      { key: 'name', label: '歌名', type: 'text' },
      { key: 'artist', label: '艺术家', type: 'text' },
      { key: 'url', label: '音频', type: 'file' },
    ],
  },
  'site.nav': {
    title: '导航',
    path: 'src/data/site.json',
    field: 'nav',
    uploadDir: 'images',
    columns: [
      { key: 'label', label: '名称', type: 'text' },
      { key: 'href', label: '链接', type: 'text', placeholder: '/about/' },
    ],
  },
  'site.social': {
    title: '社交链接',
    path: 'src/data/site.json',
    field: 'social',
    uploadDir: 'images',
    columns: [
      { key: 'label', label: '名称', type: 'text' },
      { key: 'href', label: '链接', type: 'text', placeholder: 'https://… 或 mailto:…' },
      {
        key: 'icon',
        label: '图标',
        type: 'select',
        options: ['github', 'mail', 'rss', 'link'],
      },
    ],
  },
};

const IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
];
const MAX_BYTES = 8 * 1024 * 1024;

function extFromName(name: string, mime: string): string {
  const dot = name.lastIndexOf('.');
  if (dot >= 0 && name.slice(dot + 1).length <= 5) {
    return name.slice(dot + 1).toLowerCase();
  }
  return mime === 'image/jpeg' ? 'jpg' : (mime.split('/')[1] ?? 'img').slice(0, 4);
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/** 选择文件并上传到 public/{dir}/，返回站点路径（mock 模式返回假路径） */
async function pickAndUpload(dir: UploadDir, accept: string): Promise<string | null> {
  const file = await pickFile(accept);
  if (!file) return null;
  const isImage = accept.startsWith('image/');
  if (isImage && !IMAGE_MIMES.includes(file.type)) {
    toast('不支持的图片类型', 'error');
    return null;
  }
  if (file.size > MAX_BYTES) {
    toast('文件超过 8MB 上限', 'error');
    return null;
  }
  const data = await fileToBase64(file);
  const filename = `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFromName(file.name, file.type)}`;
  const res = await enqueueSave({
    op: 'uploadFile',
    path: `public/${dir}/${filename}`,
    data,
    contentType: file.type,
  });
  if (!res.ok) {
    toast(`上传失败：${res.detail ?? res.error ?? ''}`, 'error');
    return null;
  }
  return res.path ?? `/${dir}/${filename}`;
}

/** 当前数组值从 window.__EDIT_DATA__ 读取（EditMode 构建期注入） */
declare global {
  interface Window {
    __EDIT_DATA__?: Record<string, unknown>;
  }
}

function loadRows(schema: ArraySchema): Record<string, unknown>[] {
  const data = window.__EDIT_DATA__ ?? {};
  const raw = schema.field === null ? data[schema.path] : (data[schema.path] as Record<string, unknown>)?.[schema.field];
  return Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
}

function rowFromInputs(rowEl: HTMLElement, schema: ArraySchema): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const col of schema.columns) {
    const input = rowEl.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      `[data-col="${col.key}"]`,
    );
    const value = input?.value ?? '';
    if (col.type === 'tags') {
      row[col.key] = value
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
    } else {
      row[col.key] = value;
    }
  }
  return row;
}

function buildCell(col: ColumnDef, value: unknown, schema: ArraySchema): HTMLElement {
  const cell = document.createElement('div');
  cell.className = 'edit-table-cell';
  const str = typeof value === 'string' ? value : '';
  const list = Array.isArray(value) ? value.join(', ') : '';

  if (col.type === 'image') {
    const img = document.createElement('img');
    img.className = 'edit-table-thumb';
    img.alt = col.label;
    if (str) img.src = str;
    else img.hidden = true;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'edit-table-upload';
    btn.textContent = '上传';
    btn.addEventListener('click', () => {
      void (async () => {
        const path = await pickAndUpload(schema.uploadDir, 'image/*');
        if (!path) return;
        const input = cell.querySelector<HTMLInputElement>('[data-col]');
        if (input) input.value = path;
        img.src = path;
        img.hidden = false;
      })();
    });
    cell.append(img, btn);
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.dataset.col = col.key;
    hidden.value = str;
    cell.appendChild(hidden);
    return cell;
  }

  if (col.type === 'file') {
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.col = col.key;
    input.value = str;
    input.placeholder = '上传后自动填充';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'edit-table-upload';
    btn.textContent = '上传';
    btn.addEventListener('click', () => {
      void (async () => {
        const path = await pickAndUpload(schema.uploadDir, 'audio/*');
        if (path) input.value = path;
      })();
    });
    cell.append(input, btn);
    return cell;
  }

  if (col.type === 'select') {
    const select = document.createElement('select');
    select.dataset.col = col.key;
    for (const opt of col.options ?? []) {
      const o = document.createElement('option');
      o.value = opt;
      o.textContent = opt;
      if (opt === str) o.selected = true;
      select.appendChild(o);
    }
    cell.appendChild(select);
    return cell;
  }

  if (col.type === 'textarea') {
    const ta = document.createElement('textarea');
    ta.dataset.col = col.key;
    ta.rows = 2;
    ta.value = str;
    cell.appendChild(ta);
    return cell;
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.dataset.col = col.key;
  input.value = col.type === 'tags' ? list : str;
  input.placeholder = col.placeholder ?? '';
  cell.appendChild(input);
  return cell;
}

/** 打开数组编辑器。desc 形如 "photos"、"music.playlist"、"site.social"。 */
export function openListEditor(desc: string): void {
  const schema = EDITABLE_ARRAYS[desc];
  if (!schema) {
    toast(`未知的编辑目标：${desc}`, 'error');
    return;
  }

  const rows = loadRows(schema).map((r) => ({ ...r }));
  const modal = openModal(`编辑${schema.title}`);

  const table = document.createElement('div');
  table.className = 'edit-table';
  table.style.setProperty('--edit-cols', String(schema.columns.length));
  const head = document.createElement('div');
  head.className = 'edit-table-row edit-table-head';
  head.innerHTML = `
    <div class="edit-table-cell edit-table-ops">操作</div>
    ${schema.columns.map((c) => `<div class="edit-table-cell">${c.label}</div>`).join('')}
  `;
  table.appendChild(head);

  const render = (): void => {
    table.querySelectorAll('.edit-table-row:not(.edit-table-head)').forEach((el) => el.remove());
    rows.forEach((row, index) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'edit-table-row';

      const ops = document.createElement('div');
      ops.className = 'edit-table-cell edit-table-ops';
      const up = document.createElement('button');
      up.type = 'button';
      up.textContent = '↑';
      up.title = '上移';
      up.disabled = index === 0;
      up.addEventListener('click', () => {
        [rows[index - 1], rows[index]] = [rows[index], rows[index - 1]];
        render();
      });
      const down = document.createElement('button');
      down.type = 'button';
      down.textContent = '↓';
      down.title = '下移';
      down.disabled = index === rows.length - 1;
      down.addEventListener('click', () => {
        [rows[index + 1], rows[index]] = [rows[index], rows[index + 1]];
        render();
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '×';
      del.title = '删除此行';
      del.addEventListener('click', () => {
        rows.splice(index, 1);
        render();
      });
      ops.append(up, down, del);
      rowEl.appendChild(ops);

      for (const col of schema.columns) {
        rowEl.appendChild(buildCell(col, row[col.key], schema));
      }
      table.appendChild(rowEl);
    });
  };
  render();
  modal.body.appendChild(table);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'edit-table-add';
  addBtn.textContent = '+ 添加一行';
  addBtn.addEventListener('click', () => {
    rows.push({});
    render();
  });
  modal.body.appendChild(addBtn);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-primary btn-small';
  saveBtn.textContent = '保存';
  saveBtn.addEventListener('click', () => {
    void (async () => {
      const value = rows.map((row, index) => {
        const rowEl = table.querySelectorAll<HTMLElement>(
          '.edit-table-row:not(.edit-table-head)',
        )[index];
        return rowEl ? rowFromInputs(rowEl, schema) : row;
      });
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
      try {
        const res =
          schema.field === null
            ? await enqueueSave({ op: 'replaceJson', path: schema.path, value })
            : await enqueueSave({ op: 'updateJson', path: schema.path, field: schema.field, value });
        if (!res.ok) {
          toast(`保存失败：${res.detail ?? res.error ?? ''}`, 'error');
          return;
        }
        if (res.mock) {
          toast('开发模式：保存已记录到控制台（未真正写入）', 'info');
        } else {
          toast(`${schema.title}已保存，1–2 分钟后生效`);
        }
        modal.close();
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = '保存';
      }
    })();
  });
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-ghost btn-small';
  cancelBtn.textContent = '取消';
  cancelBtn.addEventListener('click', modal.close);
  modal.el.querySelector('.edit-modal-foot')!.append(saveBtn, cancelBtn);
}
