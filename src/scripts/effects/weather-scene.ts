// 时间卡里的天气氛围层。
// 只占卡片内部、绝不接指针；没天气数据 / 减少动效 / 离屏 / 切后台时都不跑循环。

import { clamp, watchReducedMotion } from './motion';

type SceneKind =
  | 'rain'
  | 'snow'
  | 'fog'
  | 'cloud'
  | 'sun'
  | 'partly-day'
  | 'stars'
  | 'partly-night';

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  width: number;
  lime: boolean;
}

interface Flake {
  baseX: number;
  y: number;
  r: number;
  speed: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  alpha: number;
  lime: boolean;
}

interface Blob {
  x: number;
  baseY: number;
  rx: number;
  ryRatio: number;
  vx: number;
  alpha: number;
  bobAmp: number;
  bobSpeed: number;
  phase: number;
  lime: boolean;
}

interface Dot {
  x: number;
  y: number;
  r: number;
  alpha: number;
  twinkle: number;
  phase: number;
  vy: number;
  swayAmp: number;
  swaySpeed: number;
  lime: boolean;
  star: boolean;
}

interface SceneData {
  drops: RainDrop[];
  flakes: Flake[];
  blobs: Blob[];
  dots: Dot[];
  glow: boolean;
  glowAt: 'top' | 'soft';
}

interface ActiveScene {
  card: HTMLElement;
  kind: SceneKind;
  stop: () => void;
}

const LIME = [216, 244, 95] as const;
const ICE = [244, 244, 238] as const;
const MIST = [196, 214, 222] as const;

const rgba = (color: readonly [number, number, number], alpha: number) =>
  `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;

const rand = (min: number, max: number) => min + Math.random() * (max - min);

const resolveKind = (icon: string, isDay?: boolean): SceneKind | null => {
  const night = isDay === false || icon === 'moon' || icon === 'stars';
  switch (icon) {
    case 'rain':
    case 'storm':
      return 'rain';
    case 'snow':
      return 'snow';
    case 'fog':
      return 'fog';
    case 'cloud':
      return 'cloud';
    case 'moon':
      return 'stars';
    case 'sun':
      return night ? 'stars' : 'sun';
    case 'partly':
      return night ? 'partly-night' : 'partly-day';
    default:
      return null;
  }
};

const buildScene = (kind: SceneKind, w: number, h: number): SceneData => {
  const scale = clamp(Math.sqrt((w * h) / 120_000), 0.72, 1.35);
  const small = w < 320 ? 0.8 : 1;
  const count = (base: number) => Math.max(3, Math.round(base * scale * small));
  const data: SceneData = {
    drops: [],
    flakes: [],
    blobs: [],
    dots: [],
    glow: kind === 'sun' || kind === 'partly-day',
    glowAt: kind === 'sun' || kind === 'partly-day' ? 'top' : 'soft',
  };

  const addBlobs = (
    n: number,
    opts: { rx: [number, number]; flat: number; alpha: [number, number]; speed: [number, number]; lime: boolean },
  ) => {
    for (let i = 0; i < n; i++) {
      const rx = w * rand(opts.rx[0], opts.rx[1]);
      data.blobs.push({
        x: rand(-w * 0.25, w * 1.1),
        baseY: h * rand(0.08, 0.82),
        rx,
        ryRatio: rand(opts.flat * 0.8, opts.flat * 1.2),
        vx: rand(opts.speed[0], opts.speed[1]) * (Math.random() < 0.5 ? -1 : 1),
        alpha: rand(opts.alpha[0], opts.alpha[1]),
        bobAmp: rand(3, 9),
        bobSpeed: rand(0.18, 0.36),
        phase: rand(0, Math.PI * 2),
        lime: opts.lime,
      });
    }
  };

  const addMotes = (n: number) => {
    for (let i = 0; i < n; i++) {
      data.dots.push({
        x: rand(0, w),
        y: rand(0, h),
        r: rand(0.9, 2.1),
        alpha: rand(0.18, 0.45),
        twinkle: rand(0.8, 1.8),
        phase: rand(0, Math.PI * 2),
        vy: rand(-11, -4),
        swayAmp: rand(3, 8),
        swaySpeed: rand(0.3, 0.7),
        lime: Math.random() < 0.7,
        star: false,
      });
    }
  };

  const addStars = (n: number) => {
    for (let i = 0; i < n; i++) {
      data.dots.push({
        x: rand(0, w),
        y: rand(0, h * 0.88),
        r: rand(0.6, 1.7),
        alpha: rand(0.25, 0.7),
        twinkle: rand(0.5, 1.7),
        phase: rand(0, Math.PI * 2),
        vy: 0,
        swayAmp: 0,
        swaySpeed: 0,
        lime: Math.random() < 0.22,
        star: true,
      });
    }
  };

  switch (kind) {
    case 'rain': {
      const n = count(36);
      for (let i = 0; i < n; i++) {
        data.drops.push({
          x: rand(-w * 0.05, w * 1.05),
          y: rand(-h * 0.2, h),
          len: rand(11, 24),
          speed: rand(250, 430),
          alpha: rand(0.14, 0.36),
          width: rand(0.8, 1.5),
          lime: Math.random() < 0.55,
        });
      }
      break;
    }
    case 'snow': {
      const n = count(26);
      for (let i = 0; i < n; i++) {
        data.flakes.push({
          baseX: rand(0, w),
          y: rand(0, h),
          r: rand(1.1, 2.6),
          speed: rand(14, 34),
          swayAmp: rand(10, 28),
          swaySpeed: rand(0.5, 1.2),
          phase: rand(0, Math.PI * 2),
          alpha: rand(0.22, 0.55),
          lime: Math.random() < 0.18,
        });
      }
      break;
    }
    case 'fog':
      addBlobs(count(7), { rx: [0.32, 0.58], flat: 0.32, alpha: [0.055, 0.12], speed: [4, 11], lime: true });
      break;
    case 'cloud':
      addBlobs(count(5), { rx: [0.3, 0.5], flat: 0.42, alpha: [0.05, 0.09], speed: [3, 8], lime: false });
      break;
    case 'sun':
      addMotes(count(20));
      break;
    case 'partly-day':
      addBlobs(count(3), { rx: [0.3, 0.46], flat: 0.4, alpha: [0.045, 0.085], speed: [3, 7], lime: false });
      addMotes(count(14));
      break;
    case 'stars':
      addStars(count(34));
      break;
    case 'partly-night':
      addStars(count(26));
      addBlobs(count(3), { rx: [0.3, 0.46], flat: 0.4, alpha: [0.04, 0.07], speed: [2.5, 6], lime: false });
      break;
  }

  return data;
};

const drawBlob = (ctx: CanvasRenderingContext2D, blob: Blob, x: number, y: number) => {
  const color = blob.lime ? LIME : ICE;
  const rx = blob.rx;
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  gradient.addColorStop(0, rgba(color, blob.alpha));
  gradient.addColorStop(0.55, rgba(color, blob.alpha * 0.5));
  gradient.addColorStop(1, rgba(color, 0));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, blob.ryRatio);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

const startScene = (card: HTMLElement, canvas: HTMLCanvasElement, kind: SceneKind): (() => void) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const abort = new AbortController();
  let stopped = false;
  let reduced = reducedQuery.matches;
  let visible = true;
  let w = 0;
  let h = 0;
  let data: SceneData | null = null;
  let raf: number | null = null;
  let lastFrame = 0;
  let time = 0;

  const canAnimate = () =>
    !stopped &&
    !reduced &&
    !document.hidden &&
    visible &&
    card.isConnected &&
    data !== null &&
    w > 0 &&
    h > 0;

  const rebuild = () => {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.round(rect.width);
    const nextH = Math.round(rect.height);
    if (nextW < 10 || nextH < 10) return;
    if (nextW === w && nextH === h && data) return;
    w = nextW;
    h = nextH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    data = buildScene(kind, w, h);
    time = 0;
    drawFrame(0, false);
  };

  const update = (dt: number) => {
    if (!data || !w || !h) return;
    for (const drop of data.drops) {
      drop.y += drop.speed * dt;
      drop.x -= drop.speed * 0.2 * dt;
      if (drop.y > h + drop.len) {
        drop.y = -drop.len - rand(0, 24);
        drop.x = rand(0, w * 1.08);
      }
      if (drop.x < -12) drop.x = w + 8;
    }
    for (const flake of data.flakes) {
      flake.y += flake.speed * dt;
      if (flake.y > h + 4) {
        flake.y = -4;
        flake.baseX = rand(0, w);
      }
    }
    for (const blob of data.blobs) {
      blob.x += blob.vx * dt;
      if (blob.vx > 0 && blob.x - blob.rx > w) blob.x = -blob.rx;
      if (blob.vx < 0 && blob.x + blob.rx < 0) blob.x = w + blob.rx;
    }
    for (const dot of data.dots) {
      if (dot.star) continue;
      dot.y += dot.vy * dt;
      dot.x += Math.sin(time * dot.swaySpeed + dot.phase) * dot.swayAmp * dt;
      if (dot.y < -6) {
        dot.y = h + 6;
        dot.x = rand(0, w);
      }
      if (dot.x < -8) dot.x = w + 6;
      if (dot.x > w + 8) dot.x = -6;
    }
  };

  const drawFrame = (dt: number, advance: boolean) => {
    if (!data || !w || !h) return;
    if (advance) {
      time += dt;
      update(dt);
    }
    ctx.clearRect(0, 0, w, h);

    // 柔光底：晴天右上角一点暖光，起放松散的亮斑
    if (data.glow) {
      const gx = data.glowAt === 'top' ? w * 0.82 : w * 0.7;
      const gy = data.glowAt === 'top' ? h * 0.14 : h * 0.24;
      const radius = Math.max(w, h) * 0.85;
      const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
      glow.addColorStop(0, rgba(LIME, kind === 'sun' ? 0.16 : 0.1));
      glow.addColorStop(0.5, rgba(LIME, 0.035));
      glow.addColorStop(1, rgba(LIME, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }

    for (const blob of data.blobs) {
      const y = blob.baseY + Math.sin(time * blob.bobSpeed + blob.phase) * blob.bobAmp;
      drawBlob(ctx, blob, blob.x, y);
    }

    for (const dot of data.dots) {
      const pulse = 0.55 + 0.45 * Math.sin(time * dot.twinkle + dot.phase);
      const alpha = dot.alpha * pulse;
      ctx.fillStyle = rgba(dot.lime ? LIME : ICE, alpha);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const flake of data.flakes) {
      const x = flake.baseX + Math.sin(time * flake.swaySpeed + flake.phase) * flake.swayAmp;
      ctx.fillStyle = rgba(flake.lime ? LIME : ICE, flake.alpha);
      ctx.beginPath();
      ctx.arc(x, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (data.drops.length > 0) {
      ctx.lineCap = 'round';
      for (const drop of data.drops) {
        ctx.strokeStyle = rgba(drop.lime ? LIME : ICE, drop.alpha);
        ctx.lineWidth = drop.width;
        ctx.beginPath();
        ctx.moveTo(drop.x, drop.y);
        ctx.lineTo(drop.x - drop.len * 0.2, drop.y + drop.len);
        ctx.stroke();
      }
    }
  };

  let stop = () => {};

  const tick = (now: number) => {
    raf = null;
    if (!canAnimate()) {
      if (reduced) drawFrame(0, false);
      if (!card.isConnected) stop();
      return;
    }
    const dt = lastFrame ? clamp((now - lastFrame) / 1000, 0, 0.05) : 0;
    lastFrame = now;
    drawFrame(dt, true);
    if (canAnimate()) raf = requestAnimationFrame(tick);
  };

  const sync = () => {
    if (stopped) return;
    if (!card.isConnected) {
      stop();
      return;
    }
    if (canAnimate()) {
      if (raf === null) {
        lastFrame = 0;
        raf = requestAnimationFrame(tick);
      }
    } else {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
      if (reduced) drawFrame(0, false);
    }
  };

  // ---- 观察：尺寸 / 可见性 / 减少动效 ----
  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(() => {
      rebuild();
      sync();
    });
    resizeObserver.observe(canvas);
    abort.signal.addEventListener('abort', () => resizeObserver.disconnect());
  } else {
    window.addEventListener(
      'resize',
      () => {
        rebuild();
        sync();
      },
      { passive: true, signal: abort.signal },
    );
  }

  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        sync();
      },
      { threshold: 0.01 },
    );
    io.observe(card);
    abort.signal.addEventListener('abort', () => io.disconnect());
  }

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
    { signal: abort.signal },
  );

  const unwatchReduced = watchReducedMotion((next) => {
    reduced = next;
    sync();
  });
  abort.signal.addEventListener('abort', unwatchReduced);

  stop = () => {
    if (stopped) return;
    stopped = true;
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    abort.abort();
    card.classList.remove('has-weather-fx');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  card.classList.add('has-weather-fx');
  rebuild();
  sync();

  return stop;
};

// ---------------------------------------------------------------------------
// 控制器：TimeCard 只和它打交道，同卡片 + 同场景重复 set 不会重启。
// ---------------------------------------------------------------------------

let active: ActiveScene | null = null;

const stopCurrent = () => {
  active?.stop();
  active = null;
};

export interface WeatherSceneOptions {
  icon: string;
  isDay?: boolean;
}

export const weatherScene = {
  set(card: HTMLElement, options: WeatherSceneOptions) {
    const canvas = card.querySelector<HTMLCanvasElement>('.time-weather-fx');
    const kind = canvas ? resolveKind(options.icon, options.isDay) : null;
    if (!canvas || !kind) {
      stopCurrent();
      return;
    }
    if (active && active.card === card && active.kind === kind && card.isConnected) return;
    stopCurrent();
    const stop = startScene(card, canvas, kind);
    active = { card, kind, stop };
  },

  /** 离开首页 / SPA 换页后调用：停掉已经脱离文档的实例 */
  prune() {
    if (active && !active.card.isConnected) stopCurrent();
  },

  stop: stopCurrent,
};
