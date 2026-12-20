// 切页「章节扉页」过渡：点击站内链接后，一张纸色扉页从底部滑上来盖住旧页，
// 上面印着目标页面的章节名与标题（青柠荧光笔划过），停留片刻后整层上滑退场，
// 露出已经在幕后就绪的新页。
//
// 接入点：包装 ClientRouter 在 astro:before-preparation 暴露的 loader，
// 让「盖幕 + 拉取新页」并行；新页就绪且停满 MIN_HOLD 后才放行 DOM 替换，
// astro:before-swap 时切到静态的 hold 态（没有进行中的动画，换页搬运节点不会重播），
// astro:page-load（新页脚本已执行）后再开始退场。
// 跨页切换一律跳过浏览器的 View Transition：照片、文章标题这些 transition:name
// 共享元素原本会在浏览器顶层的转场层里形变，越过扉页提前露出来；跳过之后
// 页面切换只剩扉页这一种动效（前进/后退则直接即时换页）。
// 前进/后退（traverse）、减少动效、非站内页面不播扉页。
//
// 元素由 BaseLayout.astro 渲染，带 transition:persist 跨 SPA 换页存活；
// 本模块只执行一次，监听都挂在 document 上。

import { prefersReducedMotion } from './motion';

const MIN_HOLD_MS = 760; // 从点击到开始退场的最短时间（含滑入与荧光笔动画）
const EXIT_MS = 540; // 与 CSS 的 curtain-out 0.5s 对齐，留一点余量
const REVEAL_WATCHDOG_MS = 4000; // loader 放行后迟迟等不到 page-load 的兜底
const CHAPTER_TOTAL = 6; // 与 SITE.nav 的六个主栏目一一对应

type CurtainState = 'idle' | 'enter' | 'hold' | 'out';

interface PrepEvent extends Event {
  to: URL;
  navigationType: 'push' | 'replace' | 'traverse';
  sourceElement: Element | undefined;
  signal: AbortSignal;
  loader: () => Promise<void>;
}

interface SwapEvent extends Event {
  viewTransition?: ViewTransition;
}

interface CurtainInfo {
  kicker: string;
  title: string;
  path: string;
  chapter: number | null;
  size: 'short' | 'medium' | 'long';
}

const getCurtain = (): HTMLElement | null => document.getElementById('page-curtain');

let listening = false;
let state: CurtainState = 'idle';
let session = 0;
let awaitingReveal = false;
let revealWatchdog = 0;
let settleTimer = 0;

// 站点栏目表：顺序对应 SITE.nav（首页 / 文章 / 相册 / 项目 / 友链 / 关于），
// kicker 沿用各页页头里已有的英文栏目名。
const SECTIONS: { re: RegExp; chapter?: number; kicker: string; title: string }[] = [
  { re: /^\/$/, chapter: 1, kicker: 'Home', title: '首页' },
  { re: /^\/archive\/?$/, chapter: 2, kicker: 'Writing', title: '文章' },
  { re: /^\/posts\/[^/]+\/?$/, chapter: 2, kicker: 'Writing', title: '文章' },
  { re: /^\/tags\/?$/, chapter: 2, kicker: 'Index', title: '标签' },
  { re: /^\/tags\/[^/]+\/?$/, chapter: 2, kicker: 'Tag', title: '标签' },
  { re: /^\/photos\/?$/, chapter: 3, kicker: 'Gallery', title: '相册' },
  { re: /^\/projects\/?$/, chapter: 4, kicker: 'Projects', title: '项目' },
  { re: /^\/friends\/?$/, chapter: 5, kicker: 'Friends', title: '友链' },
  { re: /^\/about\/?$/, chapter: 6, kicker: 'About', title: '关于' },
  { re: /^\/search\/?$/, kicker: 'Search', title: '搜索' },
  { re: /^\/login\/?$/, kicker: 'Admin', title: '管理' },
];

const POST_RE = /^\/posts\/[^/]+\/?$/;
const TAG_RE = /^\/tags\/[^/]+\/?$/;

const extractLinkTitle = (source: Element | undefined): string => {
  if (!source) return '';
  const anchor = source.closest('a');
  if (!anchor) return '';
  // 首页 mini 列表、文章列表、上下篇导航的链接都带了专门的标题节点，
  // 优先取它们，避免把日期 / 标签 / 「上一篇」混进标题
  const preferred = anchor.querySelector('.mini-title, .post-title, .title, h1, h2, h3, h4');
  const raw = (preferred ?? anchor).textContent ?? '';
  return raw.replace(/\s+/g, ' ').trim();
};

const titleSize = (title: string): CurtainInfo['size'] => {
  const length = [...title].length;
  if (length <= 4) return 'short';
  if (length <= 11) return 'medium';
  return 'long';
};

const resolveInfo = (to: URL, source: Element | undefined): CurtainInfo => {
  const path = to.pathname || '/';
  const section = SECTIONS.find((item) => item.re.test(path));
  const linkTitle = extractLinkTitle(source);
  let title = section?.title ?? '';
  let kicker = section?.kicker ?? 'Notes';

  if (POST_RE.test(path)) {
    // 文章页优先用被点击链接里的文章标题；从命令面板等入口进来时回落到「文章」
    title = linkTitle || '文章';
  } else if (TAG_RE.test(path)) {
    const segment = path.split('/').filter(Boolean)[1];
    if (segment) {
      try {
        title = `#${decodeURIComponent(segment)}`;
      } catch {
        title = '标签';
      }
    }
  } else if (!section) {
    title = linkTitle || '笔记';
  }

  let displayPath = path;
  try {
    displayPath = decodeURI(path + to.search);
  } catch {
    /* 保留原始路径 */
  }

  return {
    kicker,
    title,
    path: displayPath,
    chapter: section?.chapter ?? null,
    size: titleSize(title),
  };
};

const fillCurtain = (curtain: HTMLElement, info: CurtainInfo): void => {
  const setText = (selector: string, text: string) => {
    const el = curtain.querySelector<HTMLElement>(selector);
    if (el) el.textContent = text;
  };
  const pad = (value: number) => String(value).padStart(2, '0');

  setText('[data-curtain-kicker]', info.kicker);
  setText('[data-curtain-title]', info.title);
  setText('[data-curtain-path]', info.path);
  setText('[data-curtain-chapter]', info.chapter ? `CH. ${pad(info.chapter)} / ${pad(CHAPTER_TOTAL)}` : '');
  setText('[data-curtain-watermark]', info.chapter ? pad(info.chapter) : '');
  curtain.dataset.size = info.size;
};

const clearTimers = (): void => {
  if (revealWatchdog) {
    clearTimeout(revealWatchdog);
    revealWatchdog = 0;
  }
  if (settleTimer) {
    clearTimeout(settleTimer);
    settleTimer = 0;
  }
};

const setIdle = (): void => {
  const curtain = getCurtain();
  if (curtain && state !== 'idle') curtain.dataset.state = 'idle';
  state = 'idle';
  awaitingReveal = false;
};

const finish = (): void => {
  clearTimers();
  setIdle();
};

const exitCurtain = (): void => {
  const curtain = getCurtain();
  if (!curtain) {
    finish();
    return;
  }
  clearTimers();
  state = 'out';
  curtain.dataset.state = 'out';
  settleTimer = window.setTimeout(() => {
    settleTimer = 0;
    setIdle();
  }, EXIT_MS);
};

/** 进行中的过渡被打断（前进/后退接管、导航取消等）：让扉页滑走并复位 */
const cancelActive = (): void => {
  if (state === 'idle') return;
  session++;
  awaitingReveal = false;
  exitCurtain();
};

const onBeforePreparation = (raw: Event): void => {
  const event = raw as PrepEvent;

  // 前进/后退保持即时；如果恰好有扉页在进行，让它退场
  if (event.navigationType === 'traverse') {
    cancelActive();
    return;
  }
  if (prefersReducedMotion()) {
    cancelActive();
    return;
  }

  const curtain = getCurtain();
  if (!curtain) return;

  const my = ++session;
  const info = resolveInfo(event.to, event.sourceElement);
  clearTimers();
  awaitingReveal = false;
  fillCurtain(curtain, info);

  // 先回到 idle 再强制一次重排，让滑入 / 荧光笔 / 进度线动画每次都从头播
  curtain.dataset.state = 'idle';
  void curtain.offsetWidth;
  curtain.dataset.state = 'enter';
  state = 'enter';

  const originalLoader = event.loader;
  const startedAt = performance.now();

  // 与滑入动画并行拉取新页；新页就绪且停满最短时长后再放行后续的 DOM 替换
  event.loader = async () => {
    let failed = false;
    try {
      await originalLoader();
    } catch {
      failed = true;
    }
    if (my !== session) return; // 被更新的导航接管

    if (failed || event.defaultPrevented || event.signal.aborted) {
      // 导航取消（例如目标跳到站外）：扉页滑回去，旧页还在原地
      awaitingReveal = false;
      exitCurtain();
      return;
    }

    const remaining = MIN_HOLD_MS - (performance.now() - startedAt);
    if (remaining > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
    }
    if (my !== session) return;

    awaitingReveal = true;
    // 放行后 swap 在幕后完成，正常紧接着就会触发 astro:page-load；
    // 万一被脚本异常等意外卡住，看门狗兜底把扉页收走
    revealWatchdog = window.setTimeout(() => {
      revealWatchdog = 0;
      if (my === session && awaitingReveal) {
        awaitingReveal = false;
        exitCurtain();
      }
    }, REVEAL_WATCHDOG_MS);
  };
};

const onBeforeSwap = (raw: Event): void => {
  const event = raw as SwapEvent;

  // 跨页切换一律跳过浏览器 View Transition：带 transition:name 的共享元素
  // （照片、文章标题）会在顶层的转场层里做形变，越过扉页提前露出来。
  // skipTransition 只跳过动画，不影响 DOM 替换、脚本执行和滚动恢复。
  const vt = event.viewTransition;
  if (vt) {
    try {
      // skipTransition 会让 ready / finished 以 AbortError 拒绝，而 Astro 只挂了
      // finished.finally(...) 没接拒绝，会在控制台冒未处理错误；
      // 先接住 ready，再给 finished 套一层吞掉拒绝的版本，之后才跳过
      vt.ready.catch(() => {});
      const quiet = vt.finished.catch(() => {});
      Object.defineProperty(vt, 'finished', { value: quiet, configurable: true });
      vt.skipTransition();
    } catch {
      /* 已经结束的转场忽略 */
    }
  }

  if (state !== 'enter' || !awaitingReveal) return;
  // 进入静态 hold 态：去掉进行中的入场动画，之后即便换页搬运节点也不会重播
  state = 'hold';
  const curtain = getCurtain();
  if (curtain) curtain.dataset.state = 'hold';
};

const onPageLoad = (): void => {
  if (state !== 'hold' || !awaitingReveal) return;
  awaitingReveal = false;
  if (revealWatchdog) {
    clearTimeout(revealWatchdog);
    revealWatchdog = 0;
  }
  exitCurtain();
};

export const initPageCurtain = (): void => {
  if (listening) return;
  listening = true;
  document.addEventListener('astro:before-preparation', onBeforePreparation);
  document.addEventListener('astro:before-swap', onBeforeSwap);
  document.addEventListener('astro:page-load', onPageLoad);
  finish();
};
