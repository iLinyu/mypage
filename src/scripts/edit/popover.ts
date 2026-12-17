// 就地 popover 编辑器：短文本 input / 长文 textarea / 图片上传。

import { enqueueSave } from './api';
import { fileToBase64, positionPopover, toast } from './ui';

const IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
];
const MAX_BYTES = 8 * 1024 * 1024;

function extFromMime(mime: string): string {
  return (
    {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/svg+xml': 'svg',
      'image/avif': 'avif',
    }[mime] ?? 'img'
  );
}

export interface TextPopoverOptions {
  anchor: HTMLElement;
  initial: string;
  /** 强制多行（长文） */
  long?: boolean;
  placeholder?: string;
  onSave: (value: string) => Promise<void> | void;
}

/** 打开就地文本编辑器。返回清理函数（基本由自身管理，仅供测试） */
export function openTextPopover(opts: TextPopoverOptions): void {
  const { anchor, initial, long, placeholder, onSave } = opts;
  const useTextarea = Boolean(long || initial.length > 80 || initial.includes('\n'));

  const pop = document.createElement('div');
  pop.className = 'edit-popover';
  pop.innerHTML = useTextarea
    ? `<textarea class="edit-popover-input" rows="6"></textarea>`
    : `<input class="edit-popover-input" type="text" />`;
  const input = pop.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    '.edit-popover-input',
  )!;
  input.value = initial;
  if (placeholder) input.placeholder = placeholder;

  const actions = document.createElement('div');
  actions.className = 'edit-popover-actions';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'edit-popover-cancel';
  cancelBtn.textContent = '取消';
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'edit-popover-save';
  saveBtn.textContent = '保存';
  actions.append(cancelBtn, saveBtn);
  pop.appendChild(actions);

  let closed = false;
  let cleanup: (() => void) | null = null;
  const close = (): void => {
    if (closed) return;
    closed = true;
    pop.remove();
    cleanup?.();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && !useTextarea) {
      e.preventDefault();
      void doSave();
    }
  };

  const doSave = async (): Promise<void> => {
    const value = input.value;
    if (value === initial) {
      close();
      return;
    }
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    try {
      await onSave(value);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = '保存';
    }
    close();
  };

  cancelBtn.addEventListener('click', close);
  saveBtn.addEventListener('click', () => void doSave());
  document.addEventListener('keydown', onKey);
  document.body.appendChild(pop);
  cleanup = positionPopover(pop, anchor);
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

/** 打开图片编辑器：预览 + 选择文件上传到 public/images，再把新路径写回字段 */
export function openImagePopover(anchor: HTMLElement, desc: string): void {
  const [file, field] = desc.split('.');
  if (!file || !field) return;

  const currentSrc =
    (anchor as HTMLImageElement).src ?? anchor.querySelector('img')?.src ?? '';
  const currentName = currentSrc.split('/').pop() ?? '';

  const pop = document.createElement('div');
  pop.className = 'edit-popover edit-popover-image';
  pop.innerHTML = `
    <div class="edit-image-preview"></div>
    <div class="edit-image-row">
      <button type="button" class="edit-image-upload">上传新图片</button>
      <span class="edit-image-name"></span>
    </div>
    <div class="edit-popover-actions">
      <button type="button" class="edit-popover-cancel">关闭</button>
    </div>
  `;
  const preview = pop.querySelector<HTMLElement>('.edit-image-preview')!;
  const nameEl = pop.querySelector<HTMLElement>('.edit-image-name')!;
  const uploadBtn = pop.querySelector<HTMLButtonElement>('.edit-image-upload')!;
  if (currentSrc) {
    preview.innerHTML = `<img src="${currentSrc}" alt="当前图片" />`;
    nameEl.textContent = currentName;
  } else {
    preview.textContent = '暂无图片';
  }

  let closed = false;
  let cleanup: (() => void) | null = null;
  const close = (): void => {
    if (closed) return;
    closed = true;
    pop.remove();
    cleanup?.();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };

  uploadBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      void (async () => {
        if (!IMAGE_MIMES.includes(f.type)) {
          toast('不支持的图片类型', 'error');
          return;
        }
        if (f.size > MAX_BYTES) {
          toast('图片超过 8MB 上限', 'error');
          return;
        }
        uploadBtn.disabled = true;
        uploadBtn.textContent = '上传中…';
        try {
          const data = await fileToBase64(f);
          const filename = `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFromMime(f.type)}`;
          const up = await enqueueSave({
            op: 'uploadFile',
            path: `public/images/${filename}`,
            data,
            contentType: f.type,
          });
          if (!up.ok) {
            toast(`上传失败：${up.detail ?? up.error ?? ''}`, 'error');
            return;
          }
          const newPath = up.path ?? `/images/${filename}`;
          const res = await enqueueSave({
            op: 'updateJson',
            path: `src/data/${file}.json`,
            field,
            value: newPath,
          });
          if (!res.ok) {
            toast(`更新字段失败：${res.detail ?? res.error ?? ''}`, 'error');
            return;
          }
          document
            .querySelectorAll(`[data-edit-image="${desc}"]`)
            .forEach((el) => {
              if (el instanceof HTMLImageElement) el.src = newPath;
              else {
                const img = el.querySelector('img');
                if (img) img.src = newPath;
              }
            });
          if (res.mock) {
            toast('开发模式：保存已记录到控制台（未真正写入）', 'info');
          } else {
            toast('图片已上传并保存，1–2 分钟后生效');
          }
          close();
        } finally {
          uploadBtn.disabled = false;
          uploadBtn.textContent = '上传新图片';
        }
      })();
    };
    input.click();
  });

  pop.querySelector('.edit-popover-cancel')!.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(pop);
  cleanup = positionPopover(pop, anchor);
}
