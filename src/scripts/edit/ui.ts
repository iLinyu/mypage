// 编辑模式共用的轻量 UI 件：toast、modal 骨架、popover 定位。

export function toast(message: string, type: 'ok' | 'error' | 'info' = 'ok'): void {
  const el = document.createElement('div');
  el.className = `edit-toast edit-toast-${type}`;
  el.textContent = message;
  document.body.appendChild(el);
  window.setTimeout(() => {
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 260);
  }, 3200);
}

export interface ModalHandle {
  el: HTMLElement;
  body: HTMLElement;
  close: () => void;
}

/** 通用 modal：标题栏 + 内容区 + 底部操作区，Esc/点击遮罩关闭 */
export function openModal(title: string): ModalHandle {
  const el = document.createElement('div');
  el.className = 'edit-modal';
  el.innerHTML = `
    <div class="edit-modal-backdrop"></div>
    <div class="edit-modal-panel" role="dialog" aria-modal="true">
      <div class="edit-modal-head">
        <span class="edit-modal-title"></span>
        <button class="edit-modal-close" type="button" aria-label="关闭">×</button>
      </div>
      <div class="edit-modal-body"></div>
      <div class="edit-modal-foot"></div>
    </div>
  `;
  const panel = el.querySelector<HTMLElement>('.edit-modal-panel')!;
  const titleEl = el.querySelector<HTMLElement>('.edit-modal-title')!;
  titleEl.textContent = title;
  const body = el.querySelector<HTMLElement>('.edit-modal-body')!;

  const close = (): void => {
    el.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  el.querySelector('.edit-modal-backdrop')!.addEventListener('click', close);
  el.querySelector('.edit-modal-close')!.addEventListener('click', close);
  document.addEventListener('keydown', onKey);

  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    // 点击面板外缘（非面板内）关闭。
    // 行内按钮（删除/上移/下移）会在事件冒泡完成前把自己从 DOM 移除，
    // 此时 e.target 已脱离文档，panel.contains 为 false 会误关弹窗，
    // 所以额外要求 target 仍属于 modal 本身。
    const target = e.target as Node;
    if (!panel.contains(target) && el.contains(target)) close();
  });
  return { el, body, close };
}

/** popover 定位：锚定元素附近，夹在视口内；随滚动/缩放重新定位 */
export function positionPopover(
  pop: HTMLElement,
  anchor: HTMLElement,
): () => void {
  const update = (): void => {
    const rect = anchor.getBoundingClientRect();
    const pad = 8;
    const width = Math.min(pop.offsetWidth, window.innerWidth - pad * 2);
    let left = rect.left;
    if (left + width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - width - pad);
    }
    let top = rect.bottom + 6;
    if (top + pop.offsetHeight > window.innerHeight - pad) {
      top = Math.max(pad, rect.top - pop.offsetHeight - 6);
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  };
  update();
  const onScroll = (): void => update();
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);
  // 返回清理函数
  return () => {
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
  };
}

/** 把文件读成 base64 data URL 内容（不含前缀） */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
