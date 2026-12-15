// /api/save、/api/post 的 fetch 封装。保存请求走串行队列，防止并发提交撞 sha。

import type { PostBodyResult, SavePayload, SaveResult } from './types';

const headers = {
  'Content-Type': 'application/json',
  'X-Edit-Request': '1',
};

/** 本地 astro dev 无 Functions：mock 模式，保存只打印到控制台 */
let mockMode = false;

export function setMockMode(on: boolean): void {
  mockMode = on;
}

export function isMockMode(): boolean {
  return mockMode;
}

async function save(payload: SavePayload): Promise<SaveResult> {
  if (mockMode) {
    console.info('[edit mock] save', payload);
    return { ok: true, op: payload.op, mock: true };
  }
  try {
    const res = await fetch('/api/save', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as SaveResult;
    if (!res.ok) return data;
    return data;
  } catch {
    return { ok: false, error: 'network_error', detail: '网络错误，请重试' };
  }
}

/** 串行队列：同一时刻只发一个保存请求 */
let queue: Promise<unknown> = Promise.resolve();

export function enqueueSave(payload: SavePayload): Promise<SaveResult> {
  const task = queue.then(() => save(payload));
  queue = task.catch(() => undefined);
  return task;
}

export async function fetchPostBody(slug: string): Promise<PostBodyResult> {
  if (mockMode) {
    return { ok: false, error: 'mock', body: '' };
  }
  try {
    const res = await fetch(`/api/post?slug=${encodeURIComponent(slug)}`, {
      credentials: 'same-origin',
      headers: { 'X-Edit-Request': '1' },
    });
    const data = (await res.json()) as PostBodyResult;
    return res.ok ? data : { ok: false, error: data.error };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}
