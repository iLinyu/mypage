// 手机端首页：首屏以下的便当卡片先藏好，随着滑动逐张浮现。
// 只在单列布局（<=760px）且未开启减少动效时启用；离开首页、切回宽屏或开启减少动效都会恢复。

import { prefersReducedMotion, watchReducedMotion } from './motion';

const MOBILE_QUERY = '(max-width: 760px)';

let cleanup: (() => void) | null = null;

export const initBentoReveal = (): void => {
  cleanup?.();
  cleanup = null;

  const bento = document.querySelector<HTMLElement>('.bento');
  if (!bento) return;
  const cards = Array.from(bento.querySelectorAll<HTMLElement>(':scope > .bento-card'));
  if (cards.length === 0) return;

  const mobile = window.matchMedia(MOBILE_QUERY);
  let reduced = prefersReducedMotion();
  let observer: IntersectionObserver | null = null;

  const resetCard = (card: HTMLElement) => {
    card.classList.remove('is-reveal-pending', 'is-revealed');
    card.style.removeProperty('--bento-reveal-delay');
  };

  const revealCard = (card: HTMLElement, delay: number) => {
    if (!card.classList.contains('is-reveal-pending')) return;
    card.style.setProperty('--bento-reveal-delay', `${delay}ms`);
    card.classList.remove('is-reveal-pending');
    card.classList.add('is-revealed');
  };

  const setup = () => {
    observer?.disconnect();
    observer = null;
    for (const card of cards) resetCard(card);

    // 宽屏或减少动效：保持原有行为，全部直接可见
    if (!mobile.matches || reduced) return;
    // 不支持 IntersectionObserver 时也什么都不藏
    if (typeof IntersectionObserver === 'undefined') return;

    observer = new IntersectionObserver(
      (entries) => {
        let order = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const card = entry.target as HTMLElement;
          if (!card.classList.contains('is-reveal-pending')) continue;
          observer?.unobserve(card);
          // 一次滚进来好几张时错开一点，最多 210ms，避免拖沓
          revealCard(card, Math.min(order * 70, 210));
          order += 1;
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.01 },
    );

    const viewportH = window.innerHeight;
    for (const card of cards) {
      const top = card.getBoundingClientRect().top;
      // 首屏已经露出的卡片保留原本的 card-in 入场，不重复动画
      if (top < viewportH - 16) continue;
      card.classList.add('is-reveal-pending');
      observer.observe(card);
    }
  };

  const onMobileChange = () => setup();
  mobile.addEventListener('change', onMobileChange);

  const unwatchReduced = watchReducedMotion((isReduced) => {
    reduced = isReduced;
    setup();
  });

  setup();

  cleanup = () => {
    mobile.removeEventListener('change', onMobileChange);
    unwatchReduced();
    observer?.disconnect();
    observer = null;
    for (const card of cards) resetCard(card);
  };
};
