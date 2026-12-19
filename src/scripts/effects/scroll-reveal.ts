// 滚动入场：把现有但没用上的 .rise 变成渐进增强的揭示动画。
// 默认全部可见；只有脚本成功运行且元素在视口下方时才临时隐藏。
// 首屏元素只在「硬加载」时做一次错峰入场，SPA 换页交给 ClientRouter 的根转场。

import { watchReducedMotion } from './motion';

const processed = new WeakSet<Element>();
let initialPhaseDone = false;
let cleanup: (() => void) | null = null;

const revealNow = (el: Element) => {
  el.classList.remove('is-entering');
  el.classList.add('is-visible');
};

export const initScrollReveal = (): void => {
  cleanup?.();
  cleanup = null;

  const isInitial = !initialPhaseDone;
  initialPhaseDone = true;

  const abort = new AbortController();
  const { signal } = abort;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 减少动效：不藏任何东西；把之前可能挂着的 pending 直接显示
  if (reduced) {
    document.querySelectorAll('.rise.reveal-pending').forEach(revealNow);
    return;
  }

  const candidates = Array.from(document.querySelectorAll<HTMLElement>('.rise'));
  if (candidates.length === 0) return;

  if (typeof IntersectionObserver === 'undefined') {
    // 没有 IO 就什么都不藏，内容照常可见
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      let order = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        io.unobserve(el);
        if (el.classList.contains('is-visible')) continue;
        const delay = Math.min(order * 65, 240);
        order++;
        el.style.setProperty('--reveal-delay', `${delay}ms`);
        el.classList.add('is-visible');
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.01 },
  );

  // 上一次 init 留下的 pending（同页重复初始化）继续观察
  document
    .querySelectorAll<HTMLElement>('.rise.reveal-pending:not(.is-visible)')
    .forEach((el) => {
      processed.add(el);
      io.observe(el);
    });

  let inViewIndex = 0;
  const viewportH = window.innerHeight;

  for (const el of candidates) {
    if (processed.has(el)) continue;
    processed.add(el);

    const rect = el.getBoundingClientRect();
    const below = rect.top >= viewportH - 4;
    const inView = rect.bottom > 0 && rect.top < viewportH - 4;

    if (below) {
      el.classList.add('reveal-pending');
      io.observe(el);
      continue;
    }

    if (isInitial && inView) {
      const delay = Math.min(inViewIndex * 70, 240);
      inViewIndex++;
      el.style.setProperty('--reveal-delay', `${delay}ms`);
      el.classList.add('is-entering');
      const onEnd = () => {
        el.classList.remove('is-entering');
        el.style.removeProperty('--reveal-delay');
      };
      el.addEventListener('animationend', onEnd, { once: true, signal });
    }
  }

  const unwatchReduced = watchReducedMotion((isReduced) => {
    if (!isReduced) return;
    document.querySelectorAll<HTMLElement>('.rise.reveal-pending').forEach((el) => {
      el.style.removeProperty('--reveal-delay');
      revealNow(el);
    });
    document.querySelectorAll<HTMLElement>('.rise.is-entering').forEach((el) => {
      el.classList.remove('is-entering');
      el.style.removeProperty('--reveal-delay');
    });
  });

  cleanup = () => {
    io.disconnect();
    unwatchReduced();
    abort.abort();
  };
};
