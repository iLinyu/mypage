// 首页便当卡片：指针倾斜（≤4°）、青柠追光、贴纸/插画景深视差。
// 只在 fine pointer + 鼠标、非编辑模式、非减少动效时生效；不捕获指针，链接照常可点。

import { clamp, finePointer, lerp, prefersReducedMotion, watchReducedMotion } from './motion';
import { isEditMode, watchEditMode } from './env';

const MAX_TILT = 3.8;
const STICKER_PAR_X = 9;
const STICKER_PAR_Y = 6.5;
const ART_SCALE = 0.62;

interface Values {
  tx: number;
  ty: number;
  px: number;
  py: number;
  sx: number;
  sy: number;
  spot: number;
}

interface CardFx {
  card: HTMLElement;
  stickers: HTMLElement[];
  art: HTMLElement | null;
  rect: DOMRect;
  inside: boolean;
  pointerX: number;
  pointerY: number;
  target: Values;
  current: Values;
  raf: number | null;
  lastTime: number;
}

let active: CardFx | null = null;
let cards: CardFx[] = [];
let teardown: (() => void) | null = null;

const zeroValues = (): Values => ({ tx: 0, ty: 0, px: 0, py: 0, sx: 0, sy: 0, spot: 0 });

const isStickerDragging = () =>
  document.documentElement.classList.contains('is-sticker-dragging');

const canInteract = () => finePointer() && !prefersReducedMotion() && !isEditMode();

const clearInlineVars = (fx: CardFx) => {
  const { card } = fx;
  for (const name of ['--tilt-x', '--tilt-y', '--spot-x', '--spot-y', '--spot']) {
    card.style.removeProperty(name);
  }
  for (const sticker of fx.stickers) {
    sticker.style.removeProperty('--par-x');
    sticker.style.removeProperty('--par-y');
  }
  if (fx.art) {
    fx.art.style.removeProperty('--par-x');
    fx.art.style.removeProperty('--par-y');
  }
};

const stopLoop = (fx: CardFx) => {
  if (fx.raf !== null) cancelAnimationFrame(fx.raf);
  fx.raf = null;
  fx.lastTime = 0;
};

const hardReset = (fx: CardFx) => {
  stopLoop(fx);
  fx.inside = false;
  fx.target = zeroValues();
  fx.current = zeroValues();
  fx.card.classList.remove('is-tilting');
  clearInlineVars(fx);
  if (active === fx) active = null;
};

const resetAll = () => {
  for (const fx of cards) hardReset(fx);
};

const applyValues = (fx: CardFx) => {
  const c = fx.current;
  const { card } = fx;
  card.style.setProperty('--tilt-x', `${c.tx.toFixed(3)}deg`);
  card.style.setProperty('--tilt-y', `${c.ty.toFixed(3)}deg`);
  card.style.setProperty('--spot-x', `${c.sx.toFixed(1)}px`);
  card.style.setProperty('--spot-y', `${c.sy.toFixed(1)}px`);
  card.style.setProperty('--spot', c.spot.toFixed(3));

  if (fx.stickers.length > 0) {
    const px = `${c.px.toFixed(2)}px`;
    const py = `${c.py.toFixed(2)}px`;
    for (const sticker of fx.stickers) {
      sticker.style.setProperty('--par-x', px);
      sticker.style.setProperty('--par-y', py);
    }
  }

  if (fx.art) {
    fx.art.style.setProperty('--par-x', `${(-c.px * ART_SCALE).toFixed(2)}px`);
    fx.art.style.setProperty('--par-y', `${(-c.py * ART_SCALE).toFixed(2)}px`);
  }
};

const frame = (now: number) => {
  const fx = active;
  if (!fx) return;
  fx.raf = null;
  if (isStickerDragging() || !canInteract()) {
    hardReset(fx);
    return;
  }

  const dt = fx.lastTime ? clamp((now - fx.lastTime) / 1000, 0, 0.05) : 1 / 60;
  fx.lastTime = now;
  const k = 1 - Math.exp(-dt * 13);
  const ks = 1 - Math.exp(-dt * 18);

  fx.current.tx = lerp(fx.current.tx, fx.target.tx, k);
  fx.current.ty = lerp(fx.current.ty, fx.target.ty, k);
  fx.current.px = lerp(fx.current.px, fx.target.px, k);
  fx.current.py = lerp(fx.current.py, fx.target.py, k);
  fx.current.sx = lerp(fx.current.sx, fx.target.sx, ks);
  fx.current.sy = lerp(fx.current.sy, fx.target.sy, ks);
  fx.current.spot = lerp(fx.current.spot, fx.target.spot, ks);
  applyValues(fx);

  if (!fx.inside) {
    const c = fx.current;
    const settled =
      Math.abs(c.tx) < 0.04 &&
      Math.abs(c.ty) < 0.04 &&
      Math.abs(c.px) < 0.08 &&
      Math.abs(c.py) < 0.08 &&
      Math.abs(c.spot) < 0.02;
    if (settled) {
      hardReset(fx);
      return;
    }
  }

  fx.raf = requestAnimationFrame(frame);
};

const ensureLoop = (fx: CardFx) => {
  if (fx.raf === null) {
    fx.lastTime = 0;
    fx.raf = requestAnimationFrame(frame);
  }
};

const updateTarget = (fx: CardFx, clientX: number, clientY: number) => {
  const { rect } = fx;
  if (rect.width <= 0 || rect.height <= 0) return;
  const nx = clamp(((clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
  const ny = clamp(((clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
  fx.target.tx = -ny * MAX_TILT;
  fx.target.ty = nx * MAX_TILT;
  fx.target.px = nx * STICKER_PAR_X;
  fx.target.py = ny * STICKER_PAR_Y;
  fx.target.sx = clamp(clientX - rect.left, 0, rect.width);
  fx.target.sy = clamp(clientY - rect.top, 0, rect.height);
  fx.target.spot = 1;
};

const enterCard = (fx: CardFx, event: PointerEvent) => {
  if (event.pointerType !== 'mouse' || !canInteract() || isStickerDragging()) return;
  if (active && active !== fx) hardReset(active);
  active = fx;
  fx.inside = true;
  fx.pointerX = event.clientX;
  fx.pointerY = event.clientY;
  fx.rect = fx.card.getBoundingClientRect();
  fx.current.sx = clamp(event.clientX - fx.rect.left, 0, fx.rect.width);
  fx.current.sy = clamp(event.clientY - fx.rect.top, 0, fx.rect.height);
  fx.card.classList.add('is-tilting');
  updateTarget(fx, event.clientX, event.clientY);
  applyValues(fx);
  ensureLoop(fx);
};

const moveCard = (fx: CardFx, event: PointerEvent) => {
  if (event.pointerType !== 'mouse') return;
  if (!canInteract() || isStickerDragging()) {
    if (fx.inside) leaveCard(fx);
    return;
  }
  if (!fx.inside) {
    enterCard(fx, event);
    return;
  }
  fx.pointerX = event.clientX;
  fx.pointerY = event.clientY;
  updateTarget(fx, event.clientX, event.clientY);
  ensureLoop(fx);
};

const leaveCard = (fx: CardFx) => {
  if (!fx.inside) return;
  fx.inside = false;
  fx.target.tx = 0;
  fx.target.ty = 0;
  fx.target.px = 0;
  fx.target.py = 0;
  fx.target.spot = 0;
  fx.card.style.setProperty('--spot', '0');
  ensureLoop(fx);
};

export const initBentoPointer = (): void => {
  // 先拆掉上一次（SPA 换页后卡片是新的）
  teardown?.();
  teardown = null;
  active = null;
  cards = [];

  const root = document.querySelector<HTMLElement>('.bento');
  if (!root) return;

  const abort = new AbortController();
  const { signal } = abort;

  const list = Array.from(root.querySelectorAll<HTMLElement>(':scope > .bento-card')).filter(
    // 日历卡内部有 3D 翻面，再叠一层指针倾斜会跟按钮交互打架，留给它自己
    (card) => !card.classList.contains('calendar-card'),
  );
  const fxList: CardFx[] = list.map((card) => ({
    card,
    stickers: Array.from(card.querySelectorAll<HTMLElement>('.sticker')),
    art: card.querySelector<HTMLElement>('.hero-art img'),
    rect: card.getBoundingClientRect(),
    inside: false,
    pointerX: 0,
    pointerY: 0,
    target: zeroValues(),
    current: zeroValues(),
    raf: null,
    lastTime: 0,
  }));
  cards = fxList;

  for (const fx of fxList) {
    const { card } = fx;
    card.addEventListener(
      'pointerenter',
      (event) => {
        if (event.pointerType === 'mouse') enterCard(fx, event);
      },
      { signal },
    );
    card.addEventListener('pointermove', (event) => moveCard(fx, event), { signal });
    card.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse') leaveCard(fx);
    }, { signal });
    card.addEventListener('pointercancel', () => leaveCard(fx), { signal });
  }

  // 页面滚动时 rect 会变：用最后的指针位置重新算目标，追光和倾斜不会跑偏
  window.addEventListener(
    'scroll',
    () => {
      const fx = active;
      if (!fx || !fx.inside) return;
      fx.rect = fx.card.getBoundingClientRect();
      updateTarget(fx, fx.pointerX, fx.pointerY);
      ensureLoop(fx);
    },
    { passive: true, signal },
  );

  const unwatchReduced = watchReducedMotion(() => {
    if (prefersReducedMotion()) resetAll();
  });
  const unwatchEdit = watchEditMode((on) => {
    if (on) resetAll();
  });
  signal.addEventListener('abort', () => {
    unwatchReduced();
    unwatchEdit();
  });

  // 贴纸拖拽会把卡片上的指针事件带走：通过 class 变化即时复位
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(() => {
      if (isStickerDragging()) resetAll();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    signal.addEventListener('abort', () => mo.disconnect());
  }

  teardown = () => {
    abort.abort();
    for (const fx of fxList) hardReset(fx);
    cards = [];
    active = null;
  };
};
