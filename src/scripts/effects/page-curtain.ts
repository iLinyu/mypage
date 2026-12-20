// 切页「章节扉页」过渡：点击站内链接后，一张扉页滑进来盖住旧页，上面印着目标
// 页面的章节名与标题（荧光笔划过），停留片刻后整层滑出，露出已经在幕后就绪的新页。
//
// 两档模式（data-mode）：
//   full —— 主栏目之间切换：完整扉页。六个栏目各有自己的色调 / 纸纹 / 水印版式与
//           滑入滑出方向（由 data-chapter 驱动，样式见 global.css）。
//   lite —— 同一栏目内部跳转（文章列表→文章、上一篇/下一篇、标签→文章…）：
//           纸色 + 左侧青柠书脊的紧凑版，节奏更快，不打断阅读。
//
// 内容预告：新页文档解析完成后，从 newDocument 里读出目标页的真实信息
// （文章日期 / 阅读时长 / 标签、归档总数与最新日期、标签数量、相册缩略图 / 张数 /
// 主色、友链与项目数量）填进扉页，跟着入场节奏浮现。
//
// 接入点：包装 ClientRouter 在 astro:before-preparation 暴露的 loader，
// 让「盖幕 + 拉取新页」并行；新页就绪且停满最短时长后才放行 DOM 替换，
// astro:before-swap 时切到静态的 hold 态（没有进行中的动画，换页搬运节点不会重播），
// astro:page-load（新页脚本已执行）后再开始退场。
// 跨页切换一律跳过浏览器的 View Transition：照片、文章标题这些 transition:name
// 共享元素原本会在浏览器顶层的转场层里形变，越过扉页提前露出来；跳过之后
// 页面切换只剩扉页这一种动效（前进/后退则直接即时换页）。
// 前进/后退（traverse）、减少动效、非站内页面不播扉页。
//
// 元素由 BaseLayout.astro 渲染，带 transition:persist 跨 SPA 换页存活；
// 本模块只执行一次，监听都挂在 document 上。

import { dominantColor } from './dominant-color';
import { prefersReducedMotion } from './motion';

const FULL_MIN_HOLD_MS = 760; // 完整扉页：从点击到开始退场的最短时间（含滑入与荧光笔动画）
const LITE_MIN_HOLD_MS = 320; // 轻量过渡：更短的保底停留
const FULL_EXIT_MS = 540; // 与 CSS 的 full 退场 0.5s 对齐，留一点余量
const LITE_EXIT_MS = 330; // 与 CSS 的 lite 退场 0.28s 对齐
const REVEAL_WATCHDOG_MS = 4000; // loader 放行后迟迟等不到 swap 的兜底
const REVEAL_GRACE_MS = 90; // swap 后最多再等这么久就退场：文章页的统计 / 评论等外部脚本会拖住 page-load
const CHAPTER_TOTAL = 6; // 与 SITE.nav 的六个主栏目一一对应

type CurtainState = 'idle' | 'enter' | 'hold' | 'out';
type CurtainMode = 'full' | 'lite';

interface PrepEvent extends Event {
  from: URL;
  to: URL;
  navigationType: 'push' | 'replace' | 'traverse';
  sourceElement: Element | undefined;
  signal: AbortSignal;
  newDocument: Document;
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

type PreviewItem =
  | { kind: 'text'; text: string }
  | { kind: 'chip'; text: string }
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'swatch'; src: string };

const getCurtain = (): HTMLElement | null => document.getElementById('page-curtain');

let listening = false;
let state: CurtainState = 'idle';
let session = 0;
let awaitingReveal = false;
let revealWatchdog = 0;
let settleTimer = 0;
let exitMs = FULL_EXIT_MS;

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

const chapterOf = (pathname: string): number | null =>
  SECTIONS.find((item) => item.re.test(pathname))?.chapter ?? null;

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

// ---------------------------------------------------------------------------
// 内容预告：从新页文档里读出真实信息
// ---------------------------------------------------------------------------

const cleanText = (el: Element | null | undefined): string =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** ISO 日期 → 2026.12.19（扉页里用点分隔的紧凑写法） */
const formatYmd = (iso: string | null | undefined): string => {
  const match = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : '';
};

const extractPreview = (doc: Document, pathname: string): PreviewItem[] => {
  const items: PreviewItem[] = [];
  try {
    if (POST_RE.test(pathname)) {
      const header = doc.querySelector('.post-header');
      const meta = header?.querySelector('.post-meta') ?? doc.querySelector('.post-meta');
      const date = formatYmd(meta?.querySelector('time')?.getAttribute('datetime'));
      if (date) items.push({ kind: 'text', text: date });
      const minutes = cleanText(meta).match(/约\s*\d+\s*分钟/);
      if (minutes) items.push({ kind: 'text', text: minutes[0] });
      if (header) {
        const tags = Array.from(header.querySelectorAll('.post-tags a'));
        for (const tag of tags.slice(0, 3)) {
          const text = cleanText(tag);
          if (text) items.push({ kind: 'chip', text });
        }
      }
    } else if (/^\/archive\/?$/.test(pathname)) {
      const count = doc.querySelectorAll('.post-list .post-item').length;
      if (count > 0) {
        items.push({ kind: 'text', text: `共 ${count} 篇文章` });
        const latest = formatYmd(doc.querySelector('.post-list time[datetime]')?.getAttribute('datetime'));
        if (latest) items.push({ kind: 'text', text: `最新 ${latest}` });
      }
    } else if (/^\/tags\/?$/.test(pathname)) {
      const lede = cleanText(doc.querySelector('.page-head .lede'));
      const match = lede.match(/共\s*(\d+)\s*个标签[，,]\s*(\d+)\s*篇文章/);
      if (match) {
        items.push({ kind: 'text', text: `共 ${match[1]} 个标签` });
        items.push({ kind: 'text', text: `共 ${match[2]} 篇文章` });
      } else {
        const count = doc.querySelectorAll('.tag-cloud a').length;
        if (count > 0) items.push({ kind: 'text', text: `共 ${count} 个标签` });
      }
    } else if (TAG_RE.test(pathname)) {
      const count = doc.querySelectorAll('.post-list .post-item').length;
      if (count > 0) items.push({ kind: 'text', text: `共 ${count} 篇文章` });
    } else if (/^\/photos\/?$/.test(pathname)) {
      const tiles = Array.from(doc.querySelectorAll('.photo-grid .photo-tile')).slice(0, 3);
      let firstSrc = '';
      for (const tile of tiles) {
        const img = tile.querySelector('img');
        const src = img?.getAttribute('src');
        if (!src) continue;
        if (!firstSrc) firstSrc = src;
        items.push({ kind: 'image', src, alt: img?.getAttribute('alt') ?? '' });
      }
      const count = doc.querySelectorAll('.photo-grid .photo-tile').length;
      if (count > 0) items.push({ kind: 'text', text: `共 ${count} 张照片` });
      if (firstSrc) items.push({ kind: 'swatch', src: firstSrc });
    } else if (/^\/friends\/?$/.test(pathname)) {
      const count = doc.querySelectorAll('.friend-grid .friend-card').length;
      if (count > 0) items.push({ kind: 'text', text: `共 ${count} 个友链` });
    } else if (/^\/projects\/?$/.test(pathname)) {
      const count = doc.querySelectorAll('.project-tile').length;
      if (count > 0) items.push({ kind: 'text', text: `共 ${count} 个项目` });
    }
  } catch {
    return [];
  }
  return items;
};

const renderPreview = (curtain: HTMLElement, items: PreviewItem[], my: number): HTMLElement | null => {
  const box = curtain.querySelector<HTMLElement>('[data-curtain-preview]');
  if (!box) return null;
  box.replaceChildren();
  box.hidden = items.length === 0;
  if (items.length === 0) return null;

  for (const item of items) {
    if (item.kind === 'image') {
      const img = document.createElement('img');
      img.className = 'curtain-pv-thumb';
      img.src = item.src;
      img.alt = item.alt;
      img.decoding = 'async';
      box.append(img);
      continue;
    }
    if (item.kind === 'swatch') {
      const swatch = document.createElement('span');
      swatch.className = 'curtain-pv-swatch';
      box.append(swatch);
      void dominantColor(item.src).then(({ r, g, b }) => {
        if (my === session) swatch.style.background = `rgb(${r} ${g} ${b})`;
      });
      continue;
    }
    const span = document.createElement('span');
    span.className = item.kind === 'chip' ? 'curtain-pv-chip' : 'curtain-pv-text';
    span.textContent = item.text;
    box.append(span);
  }

  return box;
};

/** 预告跟着扉页入场的节奏浮现；新页到得晚就直接尽快淡入 */
const playPreviewIn = (box: HTMLElement, mode: CurtainMode, startedAt: number): void => {
  const delayBase = mode === 'lite' ? 150 : 420;
  const duration = mode === 'lite' ? 220 : 360;
  const delay = Math.max(0, delayBase - (performance.now() - startedAt));
  box.animate(
    [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration, delay, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)', fill: 'backwards' },
  );
};

// ---------------------------------------------------------------------------
// 扉页内容与状态机
// ---------------------------------------------------------------------------

const fillCurtain = (curtain: HTMLElement, info: CurtainInfo, mode: CurtainMode): void => {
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
  curtain.dataset.mode = mode;
  curtain.dataset.chapter = info.chapter ? String(info.chapter) : '0';
  curtain.dataset.size = info.size;

  const preview = curtain.querySelector<HTMLElement>('[data-curtain-preview]');
  if (preview) {
    preview.getAnimations().forEach((animation) => animation.cancel());
    preview.replaceChildren();
    preview.hidden = true;
  }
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
  }, exitMs);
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
  const toPath = event.to.pathname || '/';
  const fromChapter = chapterOf(event.from?.pathname ?? '');
  const toChapter = chapterOf(toPath);
  // 同一个主栏目内部跳转走轻量版，主栏目之间切换才用完整扉页
  const mode: CurtainMode = fromChapter !== null && fromChapter === toChapter ? 'lite' : 'full';
  const minHold = mode === 'lite' ? LITE_MIN_HOLD_MS : FULL_MIN_HOLD_MS;
  exitMs = mode === 'lite' ? LITE_EXIT_MS : FULL_EXIT_MS;

  const info = resolveInfo(event.to, event.sourceElement);
  clearTimers();
  awaitingReveal = false;
  fillCurtain(curtain, info, mode);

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

    // 新页文档已经解析好：填内容预告，按当前模式跟着入场节奏浮现
    const items = extractPreview(event.newDocument, toPath);
    if (items.length > 0) {
      const box = renderPreview(curtain, items, my);
      if (box) playPreviewIn(box, mode, startedAt);
    }

    const remaining = minHold - (performance.now() - startedAt);
    if (remaining > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
    }
    if (my !== session) return;

    awaitingReveal = true;
    // 放行后 swap 在幕后完成，正常紧接着就会触发 astro:after-swap；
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

const onAfterSwap = (): void => {
  if (state !== 'hold' || !awaitingReveal) return;
  // 新页 DOM 已经就位。通常 astro:page-load 很快会到（onPageLoad 立即退场）；
  // 但文章页会等第三方 <script src>（统计、评论等）加载完才触发 page-load，
  // 不能让它拖住退场，所以最多再等一小段宽限时间就自行收尾。
  if (revealWatchdog) {
    clearTimeout(revealWatchdog);
    revealWatchdog = 0;
  }
  revealWatchdog = window.setTimeout(() => {
    revealWatchdog = 0;
    if (state === 'hold' && awaitingReveal) {
      awaitingReveal = false;
      exitCurtain();
    }
  }, REVEAL_GRACE_MS);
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
  document.addEventListener('astro:after-swap', onAfterSwap);
  document.addEventListener('astro:page-load', onPageLoad);
  finish();
};
