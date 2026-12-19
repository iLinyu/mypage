// 首页 Featured photo 轮换状态机：
// 进度环 + 预加载自动切换 + Ken Burns + 横向拖拽/滑动，保留原有暂停语义。
// SPA 换页后由 astro:page-load 重新初始化；init 会先拆掉上一轮的监听与循环。

import {
  clamp,
  prefersReducedMotion,
  springStep,
  watchReducedMotion,
  type SpringState,
} from './motion';
import { isEditMode, watchEditMode } from './env';

interface Photo {
  src: string;
  alt: string;
  caption: string;
  date: string;
}

type Direction = 1 | -1;
type PauseReason = 'hover' | 'focus' | 'hidden' | 'edit' | 'drag' | 'offscreen';

const INTERVAL = 5000;
const KB_CLASSES = ['kb-0', 'kb-1', 'kb-2', 'kb-3'];
const DRAG_THRESHOLD = 8;
const COMMIT_RATIO = 0.22;
const FLICK_VELOCITY = 0.5; // px / ms

let teardown: (() => void) | null = null;

export const initPhotoRotator = (): void => {
  teardown?.();
  teardown = null;

  const card = document.getElementById('photo-card') as HTMLAnchorElement | null;
  const data = document.getElementById('photo-rotator-data');
  const coverA = document.getElementById('photo-cover') as HTMLImageElement | null;
  const coverB = document.getElementById('photo-cover-next') as HTMLImageElement | null;
  if (!card || !data || !coverA || !coverB) return;

  let photos: Photo[];
  try {
    photos = JSON.parse(data.textContent || '[]') as Photo[];
  } catch {
    return;
  }
  if (photos.length < 2) return;
  if (prefersReducedMotion()) return;

  const captionEl = card.querySelector<HTMLElement>('.photo-caption');
  const dateEl = card.querySelector<HTMLElement>('.photo-date');
  const metaEl = card.querySelector<HTMLElement>('.photo-meta');

  const abort = new AbortController();
  const { signal } = abort;
  let cancelled = false;

  let index = 0;
  let front: HTMLImageElement = coverA;
  let back: HTMLImageElement = coverB;
  let elapsed = 0;
  let busy = false;
  let raf: number | null = null;
  let lastTime = 0;
  const pauseReasons = new Set<PauseReason>();
  let preloadToken = 0;

  // -------------------------------------------------------------------
  // 基础状态
  // -------------------------------------------------------------------
  const paintProgress = (ratio: number) => {
    card.style.setProperty('--photo-progress', clamp(ratio, 0, 1).toFixed(4));
  };

  const syncLoop = () => {
    if (cancelled || !card.isConnected) return;
    const shouldRun = pauseReasons.size === 0;
    if (shouldRun) {
      if (raf === null) {
        lastTime = 0;
        raf = requestAnimationFrame(tick);
      }
    } else if (raf !== null) {
      cancelAnimationFrame(raf);
      raf = null;
      lastTime = 0;
    }
  };

  const setPause = (reason: PauseReason, on: boolean) => {
    const had = pauseReasons.has(reason);
    if (on) pauseReasons.add(reason);
    else pauseReasons.delete(reason);
    if (had !== on) {
      card.classList.toggle('is-paused', pauseReasons.size > 0);
      syncLoop();
    }
  };

  const paintMeta = (photo: Photo) => {
    if (captionEl) captionEl.textContent = photo.caption;
    if (dateEl) dateEl.textContent = photo.date;
    if (metaEl) {
      metaEl.classList.remove('is-swapping');
      void metaEl.offsetWidth;
      metaEl.classList.add('is-swapping');
    }
    card.setAttribute('aria-label', `查看相册：${photo.caption}`);
  };

  const clearDragInline = () => {
    for (const img of [coverA, coverB]) {
      img.style.removeProperty('translate');
      img.style.removeProperty('opacity');
    }
  };

  const performSwap = (nextIndex: number) => {
    const photo = photos[nextIndex];
    const outgoing = front;
    const incoming = back;

    if (incoming.getAttribute('src') !== photo.src) incoming.src = photo.src;
    incoming.alt = photo.alt;
    incoming.removeAttribute('aria-hidden');

    outgoing.alt = '';
    outgoing.setAttribute('aria-hidden', 'true');
    outgoing.classList.remove('is-active');

    incoming.classList.add('is-active');
    incoming.classList.remove(...KB_CLASSES);
    // 强制一次重排：即使前后两次是同一张，也重新开始 Ken Burns
    void incoming.offsetWidth;
    incoming.classList.add(`kb-${nextIndex % KB_CLASSES.length}`);

    [front, back] = [back, front];
    index = nextIndex;

    paintMeta(photo);
    elapsed = 0;
    busy = false;
    paintProgress(0);
    syncLoop();
  };

  // -------------------------------------------------------------------
  // 自动轮换
  // -------------------------------------------------------------------
  const autoAdvance = () => {
    if (busy || cancelled) return;
    busy = true;
    const token = ++preloadToken;
    const nextIndex = (index + 1) % photos.length;
    const photo = photos[nextIndex];
    const preload = new Image();
    let done = false;

    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      preload.onload = null;
      preload.onerror = null;
      if (cancelled || token !== preloadToken) return;
      busy = false;
      // 预加载期间用户悬停 / 聚焦 / 进编辑模式：本次不换，进度归零
      if (!ok || pauseReasons.size > 0 || isEditMode()) {
        elapsed = 0;
        paintProgress(0);
        syncLoop();
        return;
      }
      performSwap(nextIndex);
    };

    preload.onload = () => finish(true);
    preload.onerror = () => finish(false);
    preload.src = photo.src;
    if (preload.complete && preload.naturalWidth > 0) finish(true);
  };

  const tick = (now: number) => {
    raf = null;
    if (cancelled || !card.isConnected) return;
    if (pauseReasons.size > 0) return;

    if (lastTime) {
      const dt = Math.min(now - lastTime, 50);
      if (!busy && !drag.settling) elapsed = Math.min(INTERVAL, elapsed + dt);
    }
    lastTime = now;

    paintProgress(elapsed / INTERVAL);

    if (elapsed >= INTERVAL && !busy) autoAdvance();

    if (!cancelled && card.isConnected && pauseReasons.size === 0) {
      raf = requestAnimationFrame(tick);
    }
  };

  // -------------------------------------------------------------------
  // 拖拽 / 滑动：前景不动，另一层从侧边滑入；松手用弹簧收敛
  // -------------------------------------------------------------------
  const drag = {
    pointerId: -1,
    startX: 0,
    startY: 0,
    decided: false,
    active: false,
    settling: false,
    direction: 1 as Direction,
    layer: null as HTMLImageElement | null,
    width: 1,
    progress: 0,
    target: 0,
    samples: [] as { x: number; t: number }[],
    state: { value: 0, velocity: 0 } as SpringState,
    raf: null as number | null,
    lastTime: 0,
    settleStart: 0,
    suppressClick: false,
    suppressTimer: 0,
  };

  const paintPreview = (progress: number) => {
    const width = drag.width;
    const p = clamp(progress, 0, 1);
    const tx = (drag.direction > 0 ? 1 : -1) * width * (1 - p);
    if (drag.layer) {
      drag.layer.style.translate = `${tx.toFixed(2)}px 0px`;
      drag.layer.style.opacity = '1';
    }
    front.style.opacity = (1 - p * 0.36).toFixed(3);
  };

  const prepareLayer = (direction: Direction) => {
    const layer = back;
    const nextIndex = (index + direction + photos.length) % photos.length;
    const photo = photos[nextIndex];
    if (layer.getAttribute('src') !== photo.src) layer.src = photo.src;
    layer.alt = photo.alt;
    layer.removeAttribute('aria-hidden');
    layer.classList.remove('is-active', ...KB_CLASSES);
    drag.direction = direction;
    drag.layer = layer;
  };

  const beginDrag = (event: PointerEvent, dx: number) => {
    drag.decided = true;
    drag.active = true;
    drag.width = card.clientWidth || card.getBoundingClientRect().width || 1;
    drag.samples = [{ x: event.clientX, t: performance.now() }];
    prepareLayer(dx < 0 ? 1 : -1);
    card.classList.add('is-dragging');
    setPause('drag', true);
    try {
      card.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    drag.progress = clamp(Math.abs(dx) / drag.width, 0, 1);
    paintPreview(drag.progress);
  };

  const stopSettle = () => {
    if (drag.raf !== null) cancelAnimationFrame(drag.raf);
    drag.raf = null;
    drag.lastTime = 0;
  };

  const resetDragState = () => {
    stopSettle();
    drag.pointerId = -1;
    drag.decided = false;
    drag.active = false;
    drag.settling = false;
    drag.layer = null;
    drag.progress = 0;
  };

  const finishDrag = (commit: boolean) => {
    stopSettle();
    drag.settling = false;
    if (commit) {
      const direction = drag.direction;
      const nextIndex = (index + direction + photos.length) % photos.length;
      // 1) 还在 is-dragging（transition:none）时切换激活层并重启 KB
      performSwap(nextIndex);
      // 2) 打开过渡、清掉内联样式：旧图带着当前明度平滑淡出
      card.classList.remove('is-dragging');
      drag.layer = null;
      drag.pointerId = -1;
      drag.decided = false;
      drag.active = false;
      setPause('drag', false);
      clearDragInline();
    } else {
      // 取消：趁 transition 还被 is-dragging 关掉时把内联值清干净，避免残影滑回
      clearDragInline();
      card.classList.remove('is-dragging');
      drag.layer = null;
      drag.pointerId = -1;
      drag.decided = false;
      drag.active = false;
      setPause('drag', false);
    }
    drag.progress = 0;
  };

  const abortDragToRest = () => {
    stopSettle();
    if (drag.active || drag.settling || drag.decided) {
      clearDragInline();
      card.classList.remove('is-dragging');
      drag.layer = null;
      drag.progress = 0;
      setPause('drag', false);
    }
    resetDragState();
    for (const img of [coverA, coverB]) img.style.removeProperty('opacity');
  };

  const settleFrame = (now: number) => {
    drag.raf = null;
    if (cancelled) return;
    const dt = drag.lastTime ? clamp((now - drag.lastTime) / 1000, 0, 0.05) : 1 / 60;
    if (!drag.settleStart) drag.settleStart = now;
    drag.lastTime = now;
    springStep(drag.state, drag.target, dt, { stiffness: 190, damping: 24 });
    const p = clamp(drag.state.value, 0, 1);
    drag.progress = p;
    paintPreview(p);

    const settled =
      Math.abs(drag.state.value - drag.target) < 0.004 &&
      Math.abs(drag.state.velocity) < 0.08;
    if (settled || now - drag.settleStart > 1600) {
      finishDrag(drag.target === 1);
      return;
    }
    drag.raf = requestAnimationFrame(settleFrame);
  };

  const startSettle = (target: 0 | 1, velocityPerSecond: number) => {
    drag.active = false;
    drag.settling = true;
    drag.target = target;
    drag.state = {
      value: clamp(drag.progress, 0, 1),
      velocity: clamp(velocityPerSecond, -6, 6) * (target === 0 ? 0.5 : 1),
    };
    drag.lastTime = 0;
    drag.settleStart = 0;
    stopSettle();
    drag.raf = requestAnimationFrame(settleFrame);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (cancelled || isEditMode() || busy) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (drag.pointerId !== -1 || drag.settling) return;
    drag.pointerId = event.pointerId;
    drag.startX = event.clientX;
    drag.startY = event.clientY;
    drag.decided = false;
    drag.active = false;
    drag.layer = null;
    drag.progress = 0;
    drag.samples = [{ x: event.clientX, t: performance.now() }];
  };

  const onPointerMove = (event: PointerEvent) => {
    if (cancelled || event.pointerId !== drag.pointerId || drag.settling) return;
    if (isEditMode()) {
      abortDragToRest();
      return;
    }

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.decided) {
      if (Math.abs(dx) <= DRAG_THRESHOLD || Math.abs(dx) <= Math.abs(dy)) return;
      beginDrag(event, dx);
      return;
    }
    if (!drag.active) return;

    const dir: Direction = dx < 0 ? 1 : -1;
    if (dir !== drag.direction) prepareLayer(dir);

    const now = performance.now();
    drag.samples.push({ x: event.clientX, t: now });
    while (drag.samples.length > 8) drag.samples.shift();

    drag.progress = clamp(Math.abs(dx) / drag.width, 0, 1);
    paintPreview(drag.progress);
  };

  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      drag.pointerId = -1;
      drag.decided = false;
      drag.samples = [];
      return;
    }

    const now = performance.now();
    const recent = drag.samples.filter((s) => now - s.t <= 120);
    let vx = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = last.t - first.t;
      if (dt > 0) vx = (last.x - first.x) / dt;
    }

    const flick =
      (drag.direction === 1 && vx < -FLICK_VELOCITY) ||
      (drag.direction === -1 && vx > FLICK_VELOCITY);
    const commit = event.type === 'pointerup' && (drag.progress > COMMIT_RATIO || flick);

    // 拖过之后浏览器可能补发一次 click：拦掉它，别让卡片跳去相册
    drag.suppressClick = true;
    window.clearTimeout(drag.suppressTimer);
    drag.suppressTimer = window.setTimeout(() => {
      drag.suppressClick = false;
    }, 80);

    try {
      card.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    drag.pointerId = -1;
    drag.samples = [];

    // 把「手指/鼠标瞬时速度」换算成进度方向的速度（向右滑 = 进度增加）
    const progressVelocity = ((drag.direction === 1 ? -vx : vx) / drag.width) * 1000;
    startSettle(commit ? 1 : 0, progressVelocity);
  };

  const onPointerCancel = (event: PointerEvent) => {
    if (event.pointerId !== drag.pointerId) return;
    if (drag.active) {
      drag.pointerId = -1;
      drag.samples = [];
      startSettle(0, 0);
    } else {
      drag.pointerId = -1;
      drag.decided = false;
    }
  };

  // -------------------------------------------------------------------
  // 监听绑定（全部挂在一个 AbortController 上，teardown 时一次摘干净）
  // -------------------------------------------------------------------
  card.addEventListener('pointerdown', onPointerDown, { signal });
  card.addEventListener('pointermove', onPointerMove, { signal });
  card.addEventListener('pointerup', onPointerUp, { signal });
  card.addEventListener('pointercancel', onPointerCancel, { signal });
  card.addEventListener('dragstart', (event) => event.preventDefault(), { signal });

  // 捕获阶段拦掉拖拽后的那一次点击（ClientRouter 在冒泡阶段监听）
  card.addEventListener(
    'click',
    (event) => {
      if (!drag.suppressClick) return;
      drag.suppressClick = false;
      window.clearTimeout(drag.suppressTimer);
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, signal },
  );

  card.addEventListener(
    'pointerenter',
    (event) => {
      if (event.pointerType === 'mouse') setPause('hover', true);
    },
    { signal },
  );
  card.addEventListener(
    'pointerleave',
    (event) => {
      if (event.pointerType === 'mouse') setPause('hover', false);
    },
    { signal },
  );

  // 只认键盘焦点；鼠标点击后的 :focus 不应该把轮换永久卡住
  card.addEventListener(
    'focusin',
    () => {
      if (card.matches(':focus-visible')) setPause('focus', true);
    },
    { signal },
  );
  card.addEventListener('focusout', () => setPause('focus', false), { signal });

  const onVisibility = () => setPause('hidden', document.hidden);
  document.addEventListener('visibilitychange', onVisibility, { signal });

  let io: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setPause('offscreen', !visible);
      },
      { threshold: 0.01 },
    );
    io.observe(card);
    signal.addEventListener('abort', () => io?.disconnect());
  }

  const unwatchEdit = watchEditMode((on) => {
    if (on) abortDragToRest();
    setPause('edit', on);
  });
  signal.addEventListener('abort', unwatchEdit);

  const unwatchReduced = watchReducedMotion((reduced) => {
    if (reduced) teardown?.();
  });
  signal.addEventListener('abort', unwatchReduced);

  // ---- 启动 ----
  coverA.draggable = false;
  coverB.draggable = false;
  front.classList.add('kb-0');
  paintProgress(0);
  if (document.hidden) pauseReasons.add('hidden');
  if (isEditMode()) pauseReasons.add('edit');
  card.classList.toggle('is-paused', pauseReasons.size > 0);
  card.dataset.rotatable = 'true';
  syncLoop();

  teardown = () => {
    if (cancelled) return;
    cancelled = true;
    preloadToken++;
    abort.abort();
    if (io) io.disconnect();
    stopSettle();
    drag.suppressClick = false;
    window.clearTimeout(drag.suppressTimer);
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    clearDragInline();
    card.classList.remove('is-dragging', 'is-paused');
    for (const img of [coverA, coverB]) img.classList.remove(...KB_CLASSES);
    delete card.dataset.rotatable;
    card.style.removeProperty('--photo-progress');
    teardown = null;
  };
};
