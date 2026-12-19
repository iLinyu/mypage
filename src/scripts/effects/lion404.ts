// 404 页的狮子：鼠标靠近时眯着眼偷看，点一下在卡片里蹦两下躲开。
// 只在非减少动效、非编辑模式下启用；离开页面 / 重新初始化时会把 rAF 和监听都收干净。

import { clamp, lerp, prefersReducedMotion, watchReducedMotion } from './motion';
import { isEditMode, watchEditMode } from './env';

let cleanup: (() => void) | null = null;

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const initLion404 = (): void => {
  cleanup?.();
  cleanup = null;

  const root = document.querySelector<HTMLElement>('.not-found');
  const lion = root?.querySelector<HTMLElement>('.sticker-404');
  if (!root || !lion) return;
  if (prefersReducedMotion()) return;

  const abort = new AbortController();
  const { signal } = abort;

  const state = {
    baseX: 0,
    baseY: 0,
    peekX: 0,
    peekY: 0,
    targetPeekX: 0,
    targetPeekY: 0,
    targetPeekRot: 0,
    peekRot: 0,
    hopping: false,
    disabled: false,
    hopRaf: null as number | null,
    peekRaf: null as number | null,
    peekLast: 0,
    natural: { left: 0, top: 0, width: 0, height: 0 },
    bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 } as Bounds,
  };

  const applyBase = () => {
    lion.style.setProperty('--lion-x', `${state.baseX.toFixed(2)}px`);
    lion.style.setProperty('--lion-y', `${state.baseY.toFixed(2)}px`);
  };

  const applyPeek = () => {
    lion.style.setProperty('--peek-x', `${state.peekX.toFixed(2)}px`);
    lion.style.setProperty('--peek-y', `${state.peekY.toFixed(2)}px`);
    lion.style.setProperty('--peek-rot', `${state.peekRot.toFixed(2)}deg`);
  };

  const measure = () => {
    // 用当前渲染位置反推「没有偏移时」的自然位置
    const rect = lion.getBoundingClientRect();
    state.natural = {
      left: rect.left - state.baseX - state.peekX,
      top: rect.top - state.baseY - state.peekY,
      width: rect.width,
      height: rect.height,
    };
    const cr = root.getBoundingClientRect();
    const inset = 12;
    state.bounds = {
      minX: cr.left + inset - state.natural.left,
      maxX: cr.right - inset - (state.natural.left + state.natural.width),
      minY: cr.top + inset - state.natural.top,
      maxY: cr.bottom - inset - (state.natural.top + state.natural.height),
    };
    if (state.bounds.minX > state.bounds.maxX) {
      state.bounds.minX = state.bounds.maxX = (state.bounds.minX + state.bounds.maxX) / 2;
    }
    if (state.bounds.minY > state.bounds.maxY) {
      state.bounds.minY = state.bounds.maxY = (state.bounds.minY + state.bounds.maxY) / 2;
    }
  };

  const stopPeek = () => {
    if (state.peekRaf !== null) cancelAnimationFrame(state.peekRaf);
    state.peekRaf = null;
    state.peekLast = 0;
  };

  const stopHop = () => {
    if (state.hopRaf !== null) cancelAnimationFrame(state.hopRaf);
    state.hopRaf = null;
    state.hopping = false;
  };

  const resetPeek = () => {
    state.targetPeekX = 0;
    state.targetPeekY = 0;
    state.targetPeekRot = 0;
  };

  // ---- 偷看 ----
  const peekFrame = (now: number) => {
    state.peekRaf = null;
    if (!root.isConnected || state.disabled) return;
    const dt = state.peekLast ? clamp((now - state.peekLast) / 1000, 0, 0.05) : 1 / 60;
    state.peekLast = now;
    const k = 1 - Math.exp(-dt * 11);
    state.peekX = lerp(state.peekX, state.targetPeekX, k);
    state.peekY = lerp(state.peekY, state.targetPeekY, k);
    state.peekRot = lerp(state.peekRot, state.targetPeekRot, k);
    applyPeek();

    const settled =
      Math.abs(state.peekX - state.targetPeekX) < 0.05 &&
      Math.abs(state.peekY - state.targetPeekY) < 0.05 &&
      Math.abs(state.peekRot - state.targetPeekRot) < 0.05;
    if (settled) return;
    state.peekRaf = requestAnimationFrame(peekFrame);
  };

  const ensurePeekLoop = () => {
    if (state.peekRaf === null) {
      state.peekLast = 0;
      state.peekRaf = requestAnimationFrame(peekFrame);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (state.disabled || state.hopping || isEditMode()) return;
    if (event.pointerType === 'touch') return;
    measure();
    const centerX = state.natural.left + state.natural.width / 2 + state.baseX;
    const centerY = state.natural.top + state.natural.height / 2 + state.baseY;
    const nx = clamp((event.clientX - centerX) / 170, -1, 1);
    const ny = clamp((event.clientY - centerY) / 130, -1, 1);
    state.targetPeekX = nx * 8;
    state.targetPeekY = ny * 6;
    state.targetPeekRot = nx * 5;
    ensurePeekLoop();
  };

  const onPointerLeave = () => {
    if (state.disabled || state.hopping) return;
    resetPeek();
    ensurePeekLoop();
  };

  // ---- 点击蹦走 ----
  const pickTarget = (): { x: number; y: number } | null => {
    measure();
    const { minX, maxX, minY, maxY } = state.bounds;
    if (minX > maxX || minY > maxY) return null;

    const back = root.querySelector<HTMLElement>('.back');
    const backRect = back?.getBoundingClientRect() ?? null;
    const cx = state.baseX;
    const cy = state.baseY;
    const pad = 8;

    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 70 + Math.random() * 150;
      const x = clamp(cx + Math.cos(angle) * dist, minX, maxX);
      const y = clamp(cy + Math.sin(angle) * dist * 0.8, minY, maxY);
      if (Math.hypot(x - cx, y - cy) < 52) continue;

      if (backRect) {
        const left = state.natural.left + x - pad;
        const right = state.natural.left + x + state.natural.width + pad;
        const top = state.natural.top + y - pad;
        const bottom = state.natural.top + y + state.natural.height + pad;
        const overlaps =
          left < backRect.right + 6 &&
          right > backRect.left - 6 &&
          top < backRect.bottom + 6 &&
          bottom > backRect.top - 6;
        if (overlaps) continue;
      }
      return { x, y };
    }

    // 实在挑不到就朝左右横向挪一点
    const dir = Math.random() < 0.5 ? -1 : 1;
    return {
      x: clamp(cx + dir * (state.natural.width + 24), minX, maxX),
      y: clamp(cy, minY, maxY),
    };
  };

  const hop = () => {
    if (state.disabled || state.hopping || isEditMode() || !lion.isConnected) return;
    const target = pickTarget();
    if (!target) return;

    const start = { x: state.baseX, y: state.baseY };
    const dx = target.x - start.x;
    const dy = target.y - start.y;
    const segments = 2 + (Math.random() < 0.5 ? 1 : 0);
    const segmentMs = 360;
    const duration = segments * segmentMs;
    const arc = 16 + Math.min(26, Math.hypot(dx, dy) * 0.12);
    const hopStart = performance.now();

    state.hopping = true;
    resetPeek();

    const frame = (now: number) => {
      state.hopRaf = null;
      if (!lion.isConnected || state.disabled) {
        state.hopping = false;
        return;
      }
      const elapsed = now - hopStart;
      const overall = clamp(elapsed / duration, 0, 1);
      // x 匀速推进，y 叠加每段抛物线（落地时正好回到线段上）
      const local = elapsed >= duration ? 1 : (elapsed % segmentMs) / segmentMs;
      const arcLift = Math.sin(local * Math.PI) * arc;
      const x = start.x + dx * overall;
      const y = start.y + dy * overall - arcLift;
      const rot = Math.sin(local * Math.PI) * (Math.floor(elapsed / segmentMs) % 2 ? -1 : 1) * 9;

      lion.style.setProperty('--lion-x', `${x.toFixed(2)}px`);
      lion.style.setProperty('--lion-y', `${y.toFixed(2)}px`);
      lion.style.setProperty('--lion-rot', `${rot.toFixed(2)}deg`);

      if (elapsed >= duration) {
        state.baseX = target.x;
        state.baseY = target.y;
        applyBase();
        lion.style.setProperty('--lion-rot', '0deg');
        state.hopping = false;
        return;
      }
      state.hopRaf = requestAnimationFrame(frame);
    };

    state.hopRaf = requestAnimationFrame(frame);
  };

  root.addEventListener('pointermove', onPointerMove, { signal });
  root.addEventListener('pointerleave', onPointerLeave, { signal });
  lion.addEventListener('click', hop, { signal });

  const unwatchEdit = watchEditMode((on) => {
    if (!on) return;
    stopHop();
    resetPeek();
    state.peekX = 0;
    state.peekY = 0;
    state.peekRot = 0;
    applyPeek();
    applyBase();
    lion.style.setProperty('--lion-rot', '0deg');
  });

  const unwatchReduced = watchReducedMotion((reduced) => {
    state.disabled = reduced;
    if (reduced) {
      stopHop();
      stopPeek();
      resetPeek();
      state.peekX = 0;
      state.peekY = 0;
      state.peekRot = 0;
      applyPeek();
      applyBase();
      lion.style.setProperty('--lion-rot', '0deg');
      lion.classList.remove('is-hoppable');
    } else {
      lion.classList.add('is-hoppable');
    }
  });

  lion.classList.add('is-hoppable');
  applyBase();

  cleanup = () => {
    abort.abort();
    unwatchEdit();
    unwatchReduced();
    stopPeek();
    stopHop();
  };
};
