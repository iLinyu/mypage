// ⌘K 命令面板：页面/文章/标签跳转、主题与音乐操作、Pagefind 全文搜索。
// 原生 <dialog> 负责焦点陷阱与 Esc；模块顶层的全局监听只装一次，SPA 换页后只重绑 DOM。

import { navigate } from 'astro:transitions/client';
import { isEditMode, isEditableTarget } from './env';
import { sendMusicCommand, type MusicCommand } from './music-bus';
import { getTheme } from './theme';

// ---------------------------------------------------------------------------
// 数据类型
// ---------------------------------------------------------------------------
interface PageEntry {
  label: string;
  href: string;
  hint?: string;
}

interface PostEntry {
  title: string;
  description: string;
  tags: string[];
  url: string;
  meta: string;
}

interface TagEntry {
  name: string;
  count: number;
  url: string;
}

interface CommandIndex {
  pages: PageEntry[];
  posts: PostEntry[];
  tags: TagEntry[];
}

type RowGroup = 'action' | 'page' | 'post' | 'tag' | 'fulltext';
type ActionId = 'theme' | 'music-toggle' | 'music-next' | 'music-prev';

interface Row {
  key: string;
  group: RowGroup;
  label: string;
  hint?: string;
  meta?: string;
  href?: string;
  action?: ActionId;
  keywords: string;
  glyph: string;
}

interface PagefindData {
  url: string;
  excerpt?: string;
  meta?: { title?: string };
}

interface PagefindModule {
  init?: () => Promise<void> | void;
  search: (query: string) => Promise<{
    results: { data: () => Promise<PagefindData> }[];
  }>;
}

const GROUP_ORDER: { id: RowGroup; label: string }[] = [
  { id: 'action', label: '操作' },
  { id: 'page', label: '页面' },
  { id: 'post', label: '文章' },
  { id: 'tag', label: '标签' },
  { id: 'fulltext', label: '全文搜索' },
];

const FALLBACK_PAGES: PageEntry[] = [
  { label: '首页', href: '/', hint: '回到首页' },
  { label: '文章', href: '/archive/', hint: '按时间浏览全部文章' },
  { label: '相册', href: '/photos/', hint: '照片与灯箱' },
  { label: '项目', href: '/projects/', hint: '做过的东西' },
  { label: '友链', href: '/friends/', hint: '朋友们的站点' },
  { label: '关于', href: '/about/', hint: '关于这个站点' },
  { label: '标签', href: '/tags/', hint: '按标签浏览全部文章' },
  { label: '搜索', href: '/search/', hint: '打开完整搜索页' },
];

const MUSIC_ACTIONS: Record<Exclude<ActionId, 'theme'>, MusicCommand> = {
  'music-toggle': 'toggle',
  'music-next': 'next',
  'music-prev': 'prev',
};

// ---------------------------------------------------------------------------
// 索引与 Pagefind（模块级缓存，跨 SPA 换页保留）
// ---------------------------------------------------------------------------
let indexCache: CommandIndex | null = null;
let indexPromise: Promise<CommandIndex | null> | null = null;

const loadIndex = (): Promise<CommandIndex | null> => {
  if (indexCache) return Promise.resolve(indexCache);
  if (!indexPromise) {
    const url = new URL(`${import.meta.env.BASE_URL}command-index.json`, location.origin).href;
    indexPromise = fetch(url, { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? (res.json() as Promise<CommandIndex>) : null))
      .then((data) => {
        if (data && Array.isArray(data.pages)) indexCache = data;
        return indexCache;
      })
      .catch(() => null)
      .finally(() => {
        indexPromise = null;
      });
  }
  return indexPromise;
};

let pagefindModule: PagefindModule | null = null;
let pagefindUnavailable = false;
let pagefindPromise: Promise<PagefindModule | null> | null = null;

const loadPagefind = (): Promise<PagefindModule | null> => {
  if (pagefindModule) return Promise.resolve(pagefindModule);
  if (pagefindUnavailable) return Promise.resolve(null);
  if (!pagefindPromise) {
    pagefindPromise = (async () => {
      try {
        // dev 下没有 /pagefind/pagefind.js：导入失败只记一次不可用，不影响静态命令
        const url = new URL(`${import.meta.env.BASE_URL}pagefind/pagefind.js`, location.origin)
          .href;
        const mod = (await import(/* @vite-ignore */ url)) as PagefindModule;
        await mod.init?.();
        pagefindModule = mod;
        return mod;
      } catch {
        pagefindUnavailable = true;
        return null;
      } finally {
        pagefindPromise = null;
      }
    })();
  }
  return pagefindPromise;
};

// ---------------------------------------------------------------------------
// 文本工具
// ---------------------------------------------------------------------------
const stripHtml = (html: string): string => {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  } catch {
    return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
};

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

const normalizeUrl = (url: string): string => {
  try {
    const parsed = new URL(url, location.href);
    return parsed.pathname.replace(/\/+$/, '') || '/';
  } catch {
    return url;
  }
};

const scoreRow = (tokens: string[], row: Row): number | null => {
  const label = row.label.toLowerCase();
  const hint = (row.hint ?? '').toLowerCase();
  const keywords = row.keywords.toLowerCase();
  let total = 0;
  for (const token of tokens) {
    let best = 0;
    if (label.startsWith(token)) best = 12;
    else if (label.includes(token)) best = 8;
    if (keywords.includes(token)) best = Math.max(best, 4);
    if (hint.includes(token)) best = Math.max(best, 2);
    if (best === 0) return null;
    total += best;
  }
  return total;
};

const isMacPlatform = (): boolean => {
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  const platform = uaData?.platform || navigator.platform || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
};

// ---------------------------------------------------------------------------
// 面板控制器（每个页面 DOM 一个）
// ---------------------------------------------------------------------------
class PaletteController {
  readonly dialog: HTMLDialogElement;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;
  private readonly abort = new AbortController();

  private rows: Row[] = [];
  private activeIndex = -1;
  private query = '';
  private composing = false;
  private lastFocused: HTMLElement | null = null;

  private data: CommandIndex | null = null;
  private loadingIndex = false;

  private pfRows: Row[] = [];
  private pfStatus: 'idle' | 'searching' | 'ready' | 'unavailable' | 'error' = 'idle';
  private pfToken = 0;
  private pfTimer = 0;

  constructor(dialog: HTMLDialogElement) {
    this.dialog = dialog;
    const input = dialog.querySelector<HTMLInputElement>('#cmdk-input');
    const results = dialog.querySelector<HTMLElement>('#cmdk-results');
    if (!input || !results) {
      throw new Error('Command palette markup is incomplete');
    }
    this.input = input;
    this.results = results;

    const shortcut = dialog.querySelector<HTMLElement>('.cmdk-shortcut kbd');
    if (shortcut) shortcut.textContent = isMacPlatform() ? '⌘K' : 'Ctrl K';

    const { signal } = this.abort;

    input.addEventListener(
      'input',
      (event) => {
        const composing =
          this.composing || (event as InputEvent).isComposing === true;
        if (composing) return;
        this.handleQuery(input.value);
      },
      { signal },
    );
    input.addEventListener(
      'compositionstart',
      () => {
        this.composing = true;
      },
      { signal },
    );
    input.addEventListener(
      'compositionend',
      () => {
        this.composing = false;
        this.handleQuery(input.value);
      },
      { signal },
    );
    input.addEventListener('keydown', (event) => this.handleKeydown(event), { signal });

    this.results.addEventListener(
      'click',
      (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const option = target.closest<HTMLElement>('.cmdk-option');
        if (!option || !this.results.contains(option)) return;
        event.preventDefault();
        const index = Number(option.dataset.cmdkIndex);
        const row = this.rows[index];
        if (row) this.activate(row);
      },
      { signal },
    );

    this.results.addEventListener(
      'pointermove',
      (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const option = target.closest<HTMLElement>('.cmdk-option');
        if (!option) return;
        const index = Number(option.dataset.cmdkIndex);
        if (Number.isInteger(index) && index !== this.activeIndex && this.rows[index]) {
          this.setActive(index, false);
        }
      },
      { signal },
    );

    dialog.addEventListener(
      'close',
      () => {
        input.setAttribute('aria-expanded', 'false');
        this.pfToken++;
        window.clearTimeout(this.pfTimer);
        this.pfStatus = 'idle';
        this.pfRows = [];
        const target = this.lastFocused;
        this.lastFocused = null;
        if (target?.isConnected) target.focus({ preventScroll: true });
      },
      { signal },
    );

    dialog.addEventListener(
      'click',
      (event) => {
        if (event.target === dialog) dialog.close();
      },
      { signal },
    );
  }

  isOpen(): boolean {
    return this.dialog.open;
  }

  open(): void {
    if (this.dialog.open) return;
    const active = document.activeElement;
    this.lastFocused = active instanceof HTMLElement && active !== document.body ? active : null;

    this.query = '';
    this.input.value = '';
    this.composing = false;
    this.pfRows = [];
    this.pfStatus = 'idle';
    this.pfToken++;
    window.clearTimeout(this.pfTimer);
    this.rows = [];
    this.activeIndex = -1;

    this.dialog.showModal();
    this.input.setAttribute('aria-expanded', 'true');
    this.render();
    this.input.focus();

    if (!this.data && !this.loadingIndex) {
      this.loadingIndex = true;
      this.render();
      void loadIndex().then((data) => {
        this.loadingIndex = false;
        if (data) this.data = data;
        if (this.dialog.open) this.render();
      });
    }
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  destroy(): void {
    this.abort.abort();
    window.clearTimeout(this.pfTimer);
    this.pfToken++;
    if (this.dialog.open) this.dialog.close();
  }

  // ---- 查询与 Pagefind ----
  private handleQuery(raw: string): void {
    const query = raw.trim();
    this.query = query;
    this.pfToken++;
    window.clearTimeout(this.pfTimer);
    this.pfRows = [];
    this.pfStatus = 'idle';
    this.render();
    if (query) this.schedulePagefind(query);
  }

  private schedulePagefind(query: string): void {
    const token = ++this.pfToken;
    window.clearTimeout(this.pfTimer);
    this.pfTimer = window.setTimeout(async () => {
      if (!this.dialog.open || this.query !== query) return;
      this.pfStatus = 'searching';
      this.render();

      const mod = await loadPagefind();
      if (token !== this.pfToken || this.query !== query || !this.dialog.open) return;

      if (!mod) {
        this.pfStatus = 'unavailable';
        this.render();
        return;
      }

      try {
        const search = await mod.search(query);
        const data = await Promise.all(search.results.slice(0, 6).map((result) => result.data()));
        if (token !== this.pfToken || this.query !== query || !this.dialog.open) return;

        const staticPostUrls = new Set(
          this.rows
            .filter((row) => row.group === 'post' && row.href)
            .map((row) => normalizeUrl(row.href as string)),
        );
        const seen = new Set<string>();
        const rows: Row[] = [];

        for (const item of data) {
          if (!item.url) continue;
          const normalized = normalizeUrl(item.url);
          if (staticPostUrls.has(normalized) || seen.has(normalized)) continue;
          seen.add(normalized);
          const plain = stripHtml(item.excerpt ?? '');
          const title = (item.meta?.title || clip(plain, 28) || '文章').trim();
          const hint = clip(plain, 92);
          rows.push({
            key: `fulltext:${item.url}`,
            group: 'fulltext',
            label: title,
            hint: hint || undefined,
            meta: '全文',
            href: item.url,
            keywords: `${title} ${hint}`.toLowerCase(),
            glyph: '⌕',
          });
        }

        this.pfRows = rows;
        this.pfStatus = 'ready';
        this.render();
      } catch {
        if (token !== this.pfToken || this.query !== query) return;
        this.pfStatus = 'error';
        this.render();
      }
    }, 150);
  }

  // ---- 生成行 ----
  private buildActions(): Row[] {
    const rows: Row[] = [];
    const dark = getTheme() === 'dark';
    rows.push({
      key: 'action:theme',
      group: 'action',
      label: dark ? '切换到浅色模式' : '切换到深色模式',
      hint: '主题切换，从按钮处晕开',
      meta: '主题',
      action: 'theme',
      keywords: '主题 深浅色 深色 浅色 暗色 亮色 模式 切换 theme dark light toggle',
      glyph: '◐',
    });

    const widget = document.getElementById('music-widget');
    if (widget) {
      const playing = widget.classList.contains('is-playing');
      const track = document.getElementById('mw-title')?.textContent?.trim() ?? '';
      rows.push({
        key: 'action:music-toggle',
        group: 'action',
        label: playing ? '暂停音乐' : '播放音乐',
        hint: track ? `当前：${track}` : '左下角悬浮播放器',
        meta: '音乐',
        action: 'music-toggle',
        keywords: '音乐 播放 暂停 歌 播放器 music play pause toggle',
        glyph: '♪',
      });
      rows.push({
        key: 'action:music-next',
        group: 'action',
        label: '下一首',
        hint: track || undefined,
        meta: '音乐',
        action: 'music-next',
        keywords: '音乐 下一首 切歌 next music',
        glyph: '♪',
      });
      rows.push({
        key: 'action:music-prev',
        group: 'action',
        label: '上一首',
        hint: track || undefined,
        meta: '音乐',
        action: 'music-prev',
        keywords: '音乐 上一首 上一曲 切歌 prev music',
        glyph: '♪',
      });
    }
    return rows;
  }

  private buildRows(): Row[] {
    const query = this.query;
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);

    const actions = this.buildActions();
    const pages: Row[] = (this.data?.pages ?? FALLBACK_PAGES).map((page) => ({
      key: `page:${page.href}`,
      group: 'page',
      label: page.label,
      hint: page.hint && page.hint !== '页面' ? page.hint : undefined,
      meta: '页面',
      href: page.href,
      keywords: `${page.label} ${page.hint ?? ''} ${page.href}`.toLowerCase(),
      glyph: '↗',
    }));
    const posts: Row[] = (this.data?.posts ?? []).map((post) => ({
      key: `post:${post.url}`,
      group: 'post',
      label: post.title,
      hint: post.description || undefined,
      meta: post.meta || '文章',
      href: post.url,
      keywords: `${post.title} ${post.description} ${post.tags.join(' ')} ${post.url}`.toLowerCase(),
      glyph: '¶',
    }));
    const tags: Row[] = (this.data?.tags ?? []).map((tag) => ({
      key: `tag:${tag.url}`,
      group: 'tag',
      label: `#${tag.name}`,
      hint: `${tag.count} 篇文章`,
      meta: '标签',
      href: tag.url,
      keywords: `${tag.name} 标签`.toLowerCase(),
      glyph: '#',
    }));

    if (!query) {
      return [...actions, ...pages, ...posts.slice(0, 4)];
    }

    const pick = (list: Row[], limit: number): Row[] => {
      const scored: { row: Row; score: number; order: number }[] = [];
      list.forEach((row, order) => {
        const score = scoreRow(tokens, row);
        if (score !== null) scored.push({ row, score, order });
      });
      scored.sort((a, b) => b.score - a.score || a.order - b.order);
      return scored.slice(0, limit).map((entry) => entry.row);
    };

    const picked = [
      ...pick(actions, actions.length),
      ...pick(pages, 5),
      ...pick(posts, 8),
      ...pick(tags, 5),
      ...(this.pfStatus === 'ready' ? this.pfRows.slice(0, 6) : []),
    ];

    // 防御性去重（同名 key 只留第一条）
    const seen = new Set<string>();
    return picked.filter((row) => {
      if (seen.has(row.key)) return false;
      seen.add(row.key);
      return true;
    });
  }

  // ---- 渲染 ----
  private render(): void {
    const previousActiveKey = this.rows[this.activeIndex]?.key ?? null;
    const previousScroll = this.results.scrollTop;
    const rows = this.buildRows();
    this.rows = rows;

    const frag = document.createDocumentFragment();
    let optionIndex = 0;
    let groupSeq = 0;
    let lastGroup: RowGroup | null = null;

    const appendGroupLabel = (group: RowGroup, label: string): HTMLElement => {
      const section = document.createElement('div');
      section.className = 'cmdk-group';
      section.setAttribute('role', 'group');
      const headingId = `cmdk-group-${groupSeq++}`;
      section.setAttribute('aria-labelledby', headingId);
      const heading = document.createElement('div');
      heading.className = 'cmdk-group-label';
      heading.id = headingId;
      heading.textContent = label;
      section.appendChild(heading);
      frag.appendChild(section);
      return section;
    };

    let currentSection: HTMLElement | null = null;
    for (const row of rows) {
      if (row.group !== lastGroup) {
        const group = GROUP_ORDER.find((item) => item.id === row.group);
        currentSection = appendGroupLabel(row.group, group?.label ?? '');
        lastGroup = row.group;
      }
      if (!currentSection) continue;

      const option = document.createElement(row.href ? 'a' : 'button');
      option.className = 'cmdk-option';
      option.id = `cmdk-opt-${optionIndex}`;
      option.dataset.cmdkIndex = String(optionIndex);
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.tabIndex = -1;
      if (row.href) {
        option.setAttribute('href', row.href);
      } else {
        (option as HTMLButtonElement).type = 'button';
      }

      const glyph = document.createElement('span');
      glyph.className = 'cmdk-glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = row.glyph;

      const main = document.createElement('span');
      main.className = 'cmdk-main';
      const label = document.createElement('span');
      label.className = 'cmdk-label';
      label.textContent = row.label;
      main.appendChild(label);
      if (row.hint) {
        const hint = document.createElement('span');
        hint.className = 'cmdk-option-hint';
        hint.textContent = row.hint;
        main.appendChild(hint);
      }

      const meta = document.createElement('span');
      meta.className = 'cmdk-meta';
      meta.textContent = row.meta ?? '';

      option.append(glyph, main, meta);
      currentSection.appendChild(option);
      optionIndex++;
    }

    // 空状态与提示
    const hasRows = rows.length > 0;
    if (!hasRows) {
      const empty = document.createElement('div');
      empty.className = 'cmdk-empty';
      const title = document.createElement('p');
      title.textContent = this.query ? '没有找到相关内容。' : '暂时没有可用的条目。';
      empty.appendChild(title);
      const sub = document.createElement('p');
      sub.className = 'cmdk-empty-sub';
      if (this.pfStatus === 'searching') sub.textContent = '正在搜索全文…';
      else if (this.pfStatus === 'unavailable')
        sub.textContent = '全文搜索索引尚未生成（本地开发需先构建站点）。';
      else if (this.pfStatus === 'error') sub.textContent = '全文搜索暂时不可用。';
      else if (this.loadingIndex) sub.textContent = '正在载入页面与文章…';
      if (sub.textContent) empty.appendChild(sub);
      frag.appendChild(empty);
    } else {
      if (this.query && this.pfStatus === 'searching') {
        const note = document.createElement('div');
        note.className = 'cmdk-note';
        note.textContent = '正在搜索全文…';
        frag.appendChild(note);
      }
      if (!this.data && this.loadingIndex) {
        const note = document.createElement('div');
        note.className = 'cmdk-note';
        note.textContent = '正在载入页面与文章…';
        frag.appendChild(note);
      }
    }

    this.results.replaceChildren(frag);
    this.results.scrollTop = previousScroll;

    if (!hasRows) {
      this.activeIndex = -1;
      this.input.removeAttribute('aria-activedescendant');
      return;
    }

    let nextActive = previousActiveKey
      ? rows.findIndex((row) => row.key === previousActiveKey)
      : 0;
    if (nextActive < 0) nextActive = 0;
    this.activeIndex = -1;
    this.setActive(nextActive, false);
  }

  private setActive(index: number, scroll: boolean): void {
    const count = this.rows.length;
    if (count === 0) {
      this.activeIndex = -1;
      this.input.removeAttribute('aria-activedescendant');
      return;
    }
    const next = ((index % count) + count) % count;
    this.activeIndex = next;

    const options = this.results.querySelectorAll<HTMLElement>('.cmdk-option');
    options.forEach((option) => {
      const isActive = Number(option.dataset.cmdkIndex) === next;
      option.classList.toggle('is-active', isActive);
      option.setAttribute('aria-selected', String(isActive));
    });

    const active = this.results.querySelector<HTMLElement>(
      `.cmdk-option[data-cmdk-index="${next}"]`,
    );
    if (active) {
      this.input.setAttribute('aria-activedescendant', active.id);
      if (scroll) active.scrollIntoView({ block: 'nearest' });
    }
  }

  private move(delta: number): void {
    if (this.rows.length === 0) return;
    const base = this.activeIndex < 0 ? 0 : this.activeIndex;
    this.setActive(base + delta, true);
  }

  // ---- 键盘 ----
  private handleKeydown(event: KeyboardEvent): void {
    if (event.isComposing || this.composing || event.keyCode === 229) return;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.move(-1);
        break;
      case 'Home':
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          this.setActive(0, true);
        }
        break;
      case 'End':
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          this.setActive(this.rows.length - 1, true);
        }
        break;
      case 'Enter': {
        event.preventDefault();
        const row = this.rows[this.activeIndex];
        if (row) this.activate(row);
        break;
      }
      case 'Escape':
        event.preventDefault();
        this.close();
        break;
      default:
        break;
    }
  }

  // ---- 执行 ----
  private activate(row: Row): void {
    if (row.action) {
      const action = row.action;
      // 先同步关掉弹窗，再做主题墨滴 / 音乐命令，快照里不会残留 top-layer 弹窗
      this.close();
      if (action === 'theme') {
        document.querySelector<HTMLButtonElement>('.theme-toggle')?.click();
      } else {
        sendMusicCommand(MUSIC_ACTIONS[action]);
      }
      return;
    }

    if (!row.href) return;
    const href = row.href;
    let url: URL;
    try {
      url = new URL(href, location.href);
    } catch {
      return;
    }

    const sameOrigin = url.origin === location.origin;
    const samePage =
      sameOrigin &&
      url.pathname === location.pathname &&
      url.search === location.search &&
      url.hash === location.hash;

    this.close();
    if (samePage) return;

    if (!sameOrigin) {
      window.location.href = href;
      return;
    }
    // 用 ClientRouter 的 navigate 走 SPA 跳转，音乐播放器不中断
    void navigate(href).catch(() => {
      window.location.href = href;
    });
  }
}

// ---------------------------------------------------------------------------
// 全局安装（只装一次）与 SPA 绑定
// ---------------------------------------------------------------------------
let controller: PaletteController | null = null;
let installed = false;

const bindPalette = (): void => {
  const dialog = document.getElementById('cmdk') as HTMLDialogElement | null;
  if (controller && controller.dialog === dialog) return;
  controller?.destroy();
  if (!dialog) {
    controller = null;
    return;
  }
  try {
    controller = new PaletteController(dialog);
  } catch {
    controller = null;
  }
};

const onGlobalKeydown = (event: KeyboardEvent): void => {
  if (event.defaultPrevented) return;
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() !== 'k') return;
  if (!controller || isEditMode()) return;

  if (controller.isOpen()) {
    event.preventDefault();
    controller.close();
    return;
  }
  if (isEditableTarget(event.target)) return;
  if (document.querySelector('dialog[open]')) return;

  event.preventDefault();
  controller.open();
};

const onGlobalClick = (event: MouseEvent): void => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const trigger = target.closest<HTMLElement>('[data-command-open]');
  if (!trigger || !controller) return;
  event.preventDefault();
  event.stopPropagation();
  controller.open();
};

export const setupCommandPalette = (): void => {
  if (!installed) {
    installed = true;
    window.addEventListener('keydown', onGlobalKeydown, { capture: true });
    document.addEventListener('click', onGlobalClick, { capture: true });
    document.addEventListener('astro:page-load', bindPalette);
    document.addEventListener('astro:before-preparation', () => {
      controller?.destroy();
      controller = null;
    });
  }
  bindPalette();
};
