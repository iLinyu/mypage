// 主题状态读写与按钮 label 同步。
// 预绘制阶段决定初始主题的内联脚本仍在 BaseLayout.astro，这里只处理运行时切换。

export type Theme = 'light' | 'dark';

const THEME_EVENT = 'theme:change';

export const getTheme = (): Theme =>
  document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

export const nextTheme = (): Theme => (getTheme() === 'dark' ? 'light' : 'dark');

export const syncThemeToggleLabel = (): void => {
  const button = document.querySelector<HTMLButtonElement>('.theme-toggle');
  if (!button) return;
  const dark = getTheme() === 'dark';
  const label = dark ? '切换到浅色模式' : '切换到深色模式';
  button.setAttribute('aria-label', label);
  button.title = label;
};

export const applyTheme = (theme: Theme): void => {
  const root = document.documentElement;
  root.dataset.theme = theme;
  try {
    localStorage.setItem('theme', theme);
  } catch {
    /* 隐私模式下无法写入时忽略 */
  }
  document
    .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0c0c0a' : '#f3f3ef');
  syncThemeToggleLabel();
  document.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { theme } }));
};
