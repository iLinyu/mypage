// 编辑模式引导：所有页面都会执行这个极小的脚本。
// 先探测 /api/me：未登录（401）直接返回——游客不下载任何编辑代码与样式。

import { mountEditor } from './core';

async function boot(): Promise<void> {
  try {
    const res = await fetch('/api/me', {
      credentials: 'same-origin',
      headers: { 'X-Edit-Request': '1' },
    });
    if (res.ok) {
      const data = (await res.json()) as { login: string };
      await mountEditor(data.login, false);
      return;
    }
    if (res.status === 401) return; // 未登录：零感知
  } catch {
    /* 本地 astro dev 无 Functions：走下方 mock 分支 */
  }
  if (import.meta.env.DEV) {
    // 本地 UI 开发：mock 模式，保存只打印到控制台
    await mountEditor('local-dev', true);
  }
}

void boot();
