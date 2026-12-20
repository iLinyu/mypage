// 背景流动点阵：铺在纸面蒙层之上、页面内容之下的一层「笔记本点阵」。
// 一道很慢的波从左上斜着流过来，波峰处的点微微上浮、放大，并透出一点青柠色。
// 固定层配合 transition:persist 跨 SPA 换页不重来；切后台 / 减少动效时停帧。
// 帧率封顶 30fps、像素比封顶 2 —— 慢动效不需要 60 帧，省电也更稳。

import { watchReducedMotion } from './motion';

const FRAME_MS = 1000 / 30;
const TAU = Math.PI * 2;
// 减少动效时停在一帧完整的波形上，而不是一片没有起伏的死点阵
const STATIC_TIME = 5.2;

// 两列方向不同的慢波叠加成缓慢移动的干涉波纹（单位：弧度/秒、1/像素）
const U_SPEED = 0.58;
const V_SPEED = 0.37;
const U_X = 0.0072 * 0.82;
const U_Y = 0.0072 * 0.57;
const V_X = 0.0048 * 0.34;
const V_Y = -0.0048 * 0.94;
const V_SHIFT = 1.9;

interface Dot {
  x: number;
  y: number;
  r: number;
  u: number;
  v: number;
}

interface Palette {
  ink: string;
  lime: string;
}

const readPalette = (): Palette => {
  const styles = getComputedStyle(document.documentElement);
  return {
    ink: styles.getPropertyValue('--bg-dot-ink').trim() || 'rgba(17, 17, 16, 0.16)',
    lime: styles.getPropertyValue('--bg-dot-lime').trim() || 'rgba(197, 229, 72, 0.55)',
  };
};

const buildDots = (w: number, h: number): Dot[] => {
  const spacing = w < 640 ? 26 : 30;
  const cols = Math.ceil(w / spacing) + 1;
  const rows = Math.ceil(h / spacing) + 1;
  // 网格以视口为中心，四周留下的半格更对称
  const ox = (w - (cols - 1) * spacing) / 2;
  const oy = (h - (rows - 1) * spacing) / 2;
  const dots: Dot[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = ox + col * spacing;
      const y = oy + row * spacing;
      // 每颗点大小略有差异，避免整片太机械；由坐标推出来的伪随机，刷新也稳定
      const noise = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      dots.push({
        x,
        y,
        r: 0.88 + noise * 0.32,
        u: x * U_X + y * U_Y,
        v: x * V_X + y * V_Y + V_SHIFT,
      });
    }
  }

  return dots;
};

export const initBgDots = (): void => {
  const canvas = document.querySelector<HTMLCanvasElement>('.bg-dots-canvas');
  if (!canvas || canvas.dataset.bound === '1') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.dataset.bound = '1';

  const abort = new AbortController();
  const { signal } = abort;

  let dots: Dot[] = [];
  let palette = readPalette();
  let w = 0;
  let h = 0;
  let dpr = 0;
  let raf: number | null = null;
  let lastDraw = 0;
  let reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stopped = false;

  const paint = (time: number) => {
    if (!ctx || w <= 0 || h <= 0) return;
    ctx.clearRect(0, 0, w, h);

    const inkPath = new Path2D();
    const limePaths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];

    for (const dot of dots) {
      const energy =
        Math.sin(dot.u - time * U_SPEED) * 0.64 + Math.sin(dot.v + time * V_SPEED) * 0.36;
      const lift = Math.max(0, energy);
      const x = dot.x;
      const y = dot.y - lift * 2.6;

      inkPath.moveTo(x + dot.r, y);
      inkPath.arc(x, y, dot.r, 0, TAU);

      // 波峰：点更大一点，叠一层青柠色；按强度分四档，只有 5 次 fill
      const strength = Math.max(0, (energy - 0.34) / 0.66);
      if (strength > 0.02) {
        const tier = Math.min(3, Math.floor(strength * 4));
        const r = dot.r + 0.15 + strength * 0.9;
        const path = limePaths[tier];
        path.moveTo(x + r, y);
        path.arc(x, y, r, 0, TAU);
      }
    }

    ctx.fillStyle = palette.ink;
    ctx.fill(inkPath);

    const tierAlpha = [0.28, 0.5, 0.74, 1];
    ctx.fillStyle = palette.lime;
    for (let i = 0; i < limePaths.length; i++) {
      ctx.globalAlpha = tierAlpha[i];
      ctx.fill(limePaths[i]);
    }
    ctx.globalAlpha = 1;
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.round(rect.width);
    const nextH = Math.round(rect.height);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (nextW < 2 || nextH < 2) return;
    if (nextW === w && nextH === h && nextDpr === dpr) return;

    w = nextW;
    h = nextH;
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dots = buildDots(w, h);
  };

  const canAnimate = () =>
    !stopped && !reduced && !document.hidden && canvas.isConnected && dots.length > 0;

  const tick = (now: number) => {
    raf = null;
    if (!canAnimate()) {
      if (!canvas.isConnected) stop();
      return;
    }
    // 30fps 封顶：慢波看不出差别，GPU / CPU 少干一半活
    if (now - lastDraw >= FRAME_MS - 2) {
      lastDraw = now;
      paint(now / 1000);
    }
    raf = requestAnimationFrame(tick);
  };

  const sync = () => {
    if (stopped) return;
    if (!canvas.isConnected) {
      stop();
      return;
    }
    if (canAnimate()) {
      if (raf === null) {
        lastDraw = 0;
        raf = requestAnimationFrame(tick);
      }
    } else {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
      // 减少动效：画一帧静态波纹
      if (reduced && dots.length > 0) paint(STATIC_TIME);
    }
  };

  const redraw = () => {
    if (!dots.length) return;
    paint(reduced ? STATIC_TIME : performance.now() / 1000);
  };

  // ---- 尺寸：首帧 + 窗口变化 ----
  resize();
  redraw();
  window.addEventListener(
    'resize',
    () => {
      resize();
      redraw();
      sync();
    },
    { passive: true, signal },
  );

  // ---- 切后台停帧 ----
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        if (raf !== null) {
          cancelAnimationFrame(raf);
          raf = null;
        }
      } else {
        sync();
      }
    },
    { signal },
  );

  // ---- 减少动效开关 ----
  const unwatchReduced = watchReducedMotion((next) => {
    reduced = next;
    sync();
  });
  signal.addEventListener('abort', unwatchReduced);

  // ---- 主题切换：重新读取 CSS 变量里的颜色（data-theme 被替换/修改都会触发）----
  const themeObserver = new MutationObserver(() => {
    palette = readPalette();
    if (raf === null) redraw();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  signal.addEventListener('abort', () => themeObserver.disconnect());

  function stop() {
    if (stopped) return;
    stopped = true;
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    abort.abort();
  }

  sync();
};
