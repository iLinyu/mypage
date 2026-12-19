// 页面环境判断：编辑模式、可编辑焦点、偏好变化。

export const isEditMode = (): boolean =>
  document.documentElement.classList.contains('edit-mode');

export const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
    )
  ) {
    return true;
  }
  return target instanceof HTMLElement && target.isContentEditable;
};

/** 编辑模式开关会改 <html> 的 class，用 MutationObserver 实时通知 */
export const watchEditMode = (onChange: (active: boolean) => void): (() => void) => {
  const root = document.documentElement;
  const observer = new MutationObserver(() => onChange(isEditMode()));
  observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
};
