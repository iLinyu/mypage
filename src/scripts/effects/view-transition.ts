// 同文档 View Transition 的串行守卫。
// 主题切换、灯箱这类「不换页」的转场要临时覆盖全站 root 动画，
// 并且不能和 ClientRouter 的导航转场同时进行。

import { prefersReducedMotion } from './motion';

interface ActiveTransition {
  vt: ViewTransition;
  cleanup: () => void;
}

let active: ActiveTransition | null = null;

export const supportsViewTransition = (): boolean =>
  typeof document !== 'undefined' && typeof document.startViewTransition === 'function';

export const isViewTransitionActive = (): boolean => active !== null;

export interface RunViewTransitionOptions {
  /** 加到 <html> 上的临时类，用于覆盖 root 转场动画；结束时自动移除 */
  className?: string;
  /** 必须在快照之间同步执行的 DOM/状态更新 */
  update: () => void;
  /** 转场就绪后（旧快照已冻结）调用，可用来驱动伪元素动画 */
  onReady?: (vt: ViewTransition, root: HTMLElement) => void;
}

/**
 * 在不支持 / 减少动效 / 已有转场进行中时，直接执行 update 并返回 null。
 * 调用方要保证 update 只做同步操作。
 */
export const runViewTransition = ({
  className,
  update,
  onReady,
}: RunViewTransitionOptions): ViewTransition | null => {
  const root = document.documentElement;

  if (!supportsViewTransition() || prefersReducedMotion() || active) {
    update();
    return null;
  }

  if (className) root.classList.add(className);

  let vt: ViewTransition;
  try {
    vt = document.startViewTransition(() => {
      update();
    });
  } catch {
    if (className) root.classList.remove(className);
    update();
    return null;
  }

  let finished = false;
  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (className) root.classList.remove(className);
    if (active?.vt === vt) active = null;
  };

  active = { vt, cleanup };

  if (onReady) {
    vt.ready.then(
      () => {
        if (active?.vt !== vt) return;
        try {
          onReady(vt, root);
        } catch {
          /* 忽略：让转场按默认方式结束 */
        }
      },
      () => {
        /* 转场在 ready 前被跳过 */
      },
    );
  }

  vt.finished.then(cleanup, cleanup);
  return vt;
};

/** 跳过并清理正在进行的同文档转场（导航开始、弹窗被强制关闭时用） */
export const abortViewTransition = (): void => {
  if (!active) return;
  const { vt, cleanup } = active;
  try {
    vt.skipTransition();
  } catch {
    /* ignore */
  }
  cleanup();
};

/** 页面开始切换时，同文档转场必须先让路给 ClientRouter */
if (typeof document !== 'undefined') {
  document.addEventListener('astro:before-preparation', () => {
    abortViewTransition();
  });
}
