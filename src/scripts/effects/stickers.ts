// 贴纸小彩蛋：轻点冒星星（不拦链接），拖过 5px 就能抓起来甩、松手弹簧回原位。
// 用文档级事件委托，SPA 换页后新贴纸无需逐个绑定。
// 编辑模式、减少动效、404 的狮子（有专属脚本）都不参与。

import { clamp, prefersReducedMotion, springStep, watchReducedMotion } from './motion';
import { isEditMode } from './env';

interface Session {
  el: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dragging: boolean;
  baseLeft: number;
  baseTop: number;
  baseRight: number;
  baseBottom: number;
  host: HTMLElement | null;
  samples: { x: number; y: number; t: number }[];
  raf: number | null;
  lastTime: number;
  startedAt: number;
}

let session: Session | null = null;
let installed = false;
let suppressClick = false;
let suppressTimer = 0;

const isLion404 = (el: Element) =>
  el.classList.contains('sticker-404') && Boolean(el.closest('.not-found'));

const canStart = () => !isEditMode() && !prefersReducedMotion();

// ---------------------------------------------------------------------------
// 星星
// ---------------------------------------------------------------------------
const getFxLayer = (): HTMLElement => {
  let layer = document.getElementById('fx-sparkles');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'fx-sparkles';
    layer.className = 'fx-sparkles';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
};

const SPARK_COLORS = ['#d8f45f', '#c5e548', '#f4f4ee', '#111110'];

const sparkleBurst = (x: number, y: number, count = 6) => {
  if (prefersReducedMotion()) return;
  const layer = getFxLayer();
  for (let i = 0; i < count; i++) {
    const spark = document.createElement('span');
    spark.className = 'fx-sparkle';
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.7;
    const distance = 16 + Math.random() * 26;
    spark.style.setProperty('--sx', `${(Math.cos(angle) * distance).toFixed(1)}px`);
    spark.style.setProperty('--sy', `${(Math.sin(angle) * distance - 6).toFixed(1)}px`);
    spark.style.setProperty('--sr', `${Math.round((Math.random() - 0.5) * 180)}deg`);
    spark.style.setProperty('--sc', (0.5 + Math.random() * 0.9).toFixed(2));
    spark.style.background = SPARK_COLORS[i % SPARK_COLORS.length];
    layer.appendChild(spark);

    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      spark.remove();
    };
    spark.addEventListener('animationend', remove, { once: true });
    window.setTimeout(remove, 900);
  }
};

// ---------------------------------------------------------------------------
// 拖拽状态
// ---------------------------------------------------------------------------
const applyDrag = (el: HTMLElement, x: number, y: number, rot: number) => {
  el.style.setProperty('--drag-x', `${x.toFixed(2)}px`);
  el.style.setProperty('--drag-y', `${y.toFixed(2)}px`);
  el.style.setProperty('--drag-rot', `${rot.toFixed(2)}deg`);
};

const clearDragVars = (el: HTMLElement) => {
  el.style.removeProperty('--drag-x');
  el.style.removeProperty('--drag-y');
  el.style.removeProperty('--drag-rot');
};

const armClickSuppression = () => {
  suppressClick = true;
  window.clearTimeout(suppressTimer);
  suppressTimer = window.setTimeout(() => {
    suppressClick = false;
  }, 140);
};

const finishSession = (el: HTMLElement, host: HTMLElement | null) => {
  el.classList.remove('is-dragging');
  host?.classList.remove('is-sticker-host');
  clearDragVars(el);
  document.documentElement.classList.remove('is-sticker-dragging');
  session = null;
};

const stopSpring = (s: Session) => {
  if (s.raf !== null) cancelAnimationFrame(s.raf);
  s.raf = null;
};

const cancelSession = () => {
  const s = session;
  if (!s) return;
  stopSpring(s);
  try {
    if (s.el.hasPointerCapture?.(s.pointerId)) s.el.releasePointerCapture(s.pointerId);
  } catch {
    /* ignore */
  }
  finishSession(s.el, s.host);
};

const springFrame = (now: number) => {
  const s = session;
  if (!s) return;
  s.raf = null;
  const dt = s.lastTime ? clamp((now - s.lastTime) / 1000, 0, 0.05) : 1 / 60;
  s.lastTime = now;

  const stateX = { value: s.x, velocity: s.vx };
  const stateY = { value: s.y, velocity: s.vy };
  springStep(stateX, 0, dt, { stiffness: 170, damping: 16 });
  springStep(stateY, 0, dt, { stiffness: 175, damping: 17 });
  s.x = stateX.value;
  s.y = stateY.value;
  s.vx = stateX.velocity;
  s.vy = stateY.velocity;

  const rot = clamp(s.x * 0.035 + s.vx * 0.012, -18, 18);
  applyDrag(s.el, s.x, s.y, rot);

  const settled =
    Math.abs(s.x) < 0.4 &&
    Math.abs(s.y) < 0.4 &&
    Math.abs(s.vx) < 8 &&
    Math.abs(s.vy) < 8;
  if (settled || now - s.startedAt > 2400) {
    finishSession(s.el, s.host);
    return;
  }
  s.raf = requestAnimationFrame(springFrame);
};

const startSpring = (s: Session) => {
  stopSpring(s);
  s.lastTime = 0;
  s.startedAt = performance.now();
  s.raf = requestAnimationFrame(springFrame);
};

const beginDrag = (s: Session, dx: number, dy: number) => {
  s.dragging = true;
  const rect = s.el.getBoundingClientRect();
  s.baseLeft = rect.left;
  s.baseTop = rect.top;
  s.baseRight = rect.right;
  s.baseBottom = rect.bottom;
  s.el.classList.add('is-dragging');
  s.host?.classList.add('is-sticker-host');
  document.documentElement.classList.add('is-sticker-dragging');
  try {
    s.el.setPointerCapture(s.pointerId);
  } catch {
    /* ignore */
  }
  updateDrag(s, dx, dy);
};

const updateDrag = (s: Session, dx: number, dy: number) => {
  // 别让贴纸被拖出视口
  const minX = 6 - s.baseLeft;
  const maxX = window.innerWidth - 6 - s.baseRight;
  const minY = 6 - s.baseTop;
  const maxY = window.innerHeight - 6 - s.baseBottom;
  s.x = clamp(dx, minX, maxX);
  s.y = clamp(dy, minY, maxY);

  const now = performance.now();
  s.samples.push({ x: s.x, y: s.y, t: now });
  while (s.samples.length > 8) s.samples.shift();

  // 最近 100ms 的速度（px/s）
  const recent = s.samples.filter((sample) => now - sample.t <= 110);
  if (recent.length >= 2) {
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt > 0.008) {
      s.vx = (last.x - first.x) / dt;
      s.vy = (last.y - first.y) / dt;
    }
  }

  const rot = clamp(s.x * 0.035 + s.vx * 0.012, -18, 18);
  applyDrag(s.el, s.x, s.y, rot);
};

// ---------------------------------------------------------------------------
// 事件
// ---------------------------------------------------------------------------
const onPointerDown = (event: PointerEvent) => {
  if (event.button !== 0 || !canStart() || session) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const sticker = target.closest<HTMLElement>('.sticker');
  if (!sticker || isLion404(sticker)) return;

  session = {
    el: sticker,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    dragging: false,
    baseLeft: 0,
    baseTop: 0,
    baseRight: 0,
    baseBottom: 0,
    host: sticker.closest<HTMLElement>('.bento-card'),
    samples: [{ x: 0, y: 0, t: performance.now() }],
    raf: null,
    lastTime: 0,
    startedAt: 0,
  };
};

const onPointerMove = (event: PointerEvent) => {
  const s = session;
  if (!s || event.pointerId !== s.pointerId) return;
  if (isEditMode() || prefersReducedMotion()) {
    cancelSession();
    return;
  }
  const dx = event.clientX - s.startX;
  const dy = event.clientY - s.startY;
  if (!s.dragging) {
    if (Math.hypot(dx, dy) <= 5) return;
    if (event.cancelable) event.preventDefault();
    beginDrag(s, dx, dy);
    return;
  }
  if (event.cancelable) event.preventDefault();
  updateDrag(s, dx, dy);
};

const onPointerUp = (event: PointerEvent) => {
  const s = session;
  if (!s || event.pointerId !== s.pointerId) return;

  if (!s.dragging) {
    // 轻点：冒星星，但绝不拦截链接跳转
    sparkleBurst(event.clientX, event.clientY, 6);
    session = null;
    return;
  }

  // 拖过之后浏览器会补发一次 click：拦掉它，别让外层链接（比如相册卡）跳走
  armClickSuppression();
  try {
    s.el.releasePointerCapture(s.pointerId);
  } catch {
    /* ignore */
  }

  // 用松手瞬间的速度作为弹簧初速度，先甩出去一点再弹回原位
  const now = performance.now();
  const recent = s.samples.filter((sample) => now - sample.t <= 130);
  if (recent.length >= 2) {
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt > 0.008) {
      s.vx = clamp((last.x - first.x) / dt, -1600, 1600);
      s.vy = clamp((last.y - first.y) / dt, -1600, 1600);
    }
  }
  startSpring(s);
};

const onPointerCancel = (event: PointerEvent) => {
  const s = session;
  if (!s || event.pointerId !== s.pointerId) return;
  if (!s.dragging) {
    session = null;
    return;
  }
  startSpring(s);
};

const onReducedChange = (reduced: boolean) => {
  if (reduced) {
    cancelSession();
    suppressClick = false;
    window.clearTimeout(suppressTimer);
  }
  markDraggable();
};

export const markDraggable = (): void => {
  const enabled = !prefersReducedMotion();
  document.querySelectorAll<HTMLElement>('.sticker').forEach((sticker) => {
    sticker.classList.toggle('is-draggable', enabled && !isLion404(sticker));
  });
};

/** 只在全站脚本里调用一次；幂等 */
export const setupStickerPlay = (): void => {
  if (installed) {
    markDraggable();
    return;
  }
  installed = true;

  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  window.addEventListener('pointercancel', onPointerCancel, { passive: true });

  // 拖动贴纸时别触发原生链接/图片拖拽幽灵
  document.addEventListener(
    'dragstart',
    (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.sticker')) event.preventDefault();
    },
    { capture: true },
  );

  // 捕获阶段吃掉拖拽后的那一次 click（ClientRouter 在冒泡阶段监听）
  document.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      window.clearTimeout(suppressTimer);
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true },
  );

  document.addEventListener('astro:before-swap', () => {
    cancelSession();
    suppressClick = false;
    window.clearTimeout(suppressTimer);
  });

  document.addEventListener('astro:page-load', markDraggable);
  watchReducedMotion(onReducedChange);
  markDraggable();
};
