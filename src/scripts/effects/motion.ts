// 特效共用的小工具：媒体查询、数学与弹簧。
// 不依赖 DOM 结构，可在任何 effect 模块里复用。

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

export const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const finePointer = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** 监听「减少动态效果」变化，返回取消函数 */
export const watchReducedMotion = (onChange: (reduced: boolean) => void): (() => void) => {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const handler = () => onChange(query.matches);
  query.addEventListener('change', handler);
  return () => query.removeEventListener('change', handler);
};

export interface SpringState {
  value: number;
  velocity: number;
}

export interface SpringOptions {
  stiffness?: number;
  damping?: number;
  mass?: number;
}

/** 半隐式欧拉积分一步阻尼弹簧，直接修改并返回 state */
export const springStep = (
  state: SpringState,
  target: number,
  dt: number,
  { stiffness = 170, damping = 16, mass = 1 }: SpringOptions = {},
): SpringState => {
  const force = -stiffness * (state.value - target);
  const drag = -damping * state.velocity;
  state.velocity += ((force + drag) / mass) * dt;
  state.value += state.velocity * dt;
  return state;
};
