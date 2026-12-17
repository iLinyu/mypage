// /music/* 的 HTTP Range 支持。
//
// Cloudflare Pages 的静态资源不处理 Range 请求：不管请求头带不带 Range，
// 一律返回 200 和整个文件（没有 206 / Content-Range / Accept-Ranges）。
// 桌面 Chrome 会把整个文件下完再播，所以本地看着正常；但 iOS Safari / WKWebView
// 播放音视频要求服务器对 Range 返回 206，否则在 iPhone/iPad 上点击播放没反应、
// 进度条也拖不动。
//
// 这里在静态资源前加一层中间件：收到 Range 时把整份资源取回、按请求切片，
// 自己拼出 206 Partial Content。
import type { PagesFunction } from '@cloudflare/workers-types';

type RangeResult =
  | { kind: 'partial'; start: number; end: number }
  | { kind: 'unsatisfiable' }
  | { kind: 'ignore' };

/** 解析单个 bytes Range；多段或格式不认识时按 RFC 9110 忽略（返回整份文件） */
function parseRange(header: string, size: number): RangeResult {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return { kind: 'ignore' };
  const rawStart = match[1];
  const rawEnd = match[2];
  if (rawStart === '' && rawEnd === '') return { kind: 'ignore' };

  if (rawStart === '') {
    // bytes=-N：最后 N 个字节
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return { kind: 'ignore' };
    if (size === 0) return { kind: 'unsatisfiable' };
    return { kind: 'partial', start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isFinite(start)) return { kind: 'ignore' };
  if (rawEnd === '') {
    // bytes=N-：从 N 到文件末尾
    if (start >= size) return { kind: 'unsatisfiable' };
    return { kind: 'partial', start, end: size - 1 };
  }
  const end = Number(rawEnd);
  if (!Number.isFinite(end) || start > end) return { kind: 'ignore' };
  if (start >= size) return { kind: 'unsatisfiable' };
  return { kind: 'partial', start, end: Math.min(end, size - 1) };
}

export const onRequest: PagesFunction = async (context) => {
  const { request } = context;
  const rangeHeader = request.headers.get('range');
  const response = await context.next();

  // 只处理正常的 200 静态资源；带 content-encoding 的响应体是压缩后的，
  // 不能按字节切片，原样放行。
  const sliceable =
    response.status === 200 &&
    !response.headers.has('content-encoding') &&
    (request.method === 'GET' || request.method === 'HEAD');

  const withAcceptRanges = (body: BodyInit | null) => {
    const headers = new Headers(response.headers);
    headers.set('Accept-Ranges', 'bytes');
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };

  if (!sliceable || !rangeHeader) {
    if (!sliceable) return response;
    return withAcceptRanges(request.method === 'HEAD' ? null : response.body);
  }

  const isHead = request.method === 'HEAD';
  // HEAD 响应没有 body，文件大小只能取自 Content-Length；拿不到就原样放行。
  const contentLength = response.headers.get('content-length');
  if (isHead && contentLength === null) return withAcceptRanges(null);
  const full = isHead ? null : await response.arrayBuffer();
  const total = isHead ? Number(contentLength) : full!.byteLength;
  if (!Number.isFinite(total) || total < 0) {
    return isHead ? response : withAcceptRanges(full);
  }
  const parsed = parseRange(rangeHeader, total);

  if (parsed.kind === 'ignore') {
    return withAcceptRanges(isHead ? null : full);
  }

  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');

  if (parsed.kind === 'unsatisfiable') {
    // 原响应的 Content-Length 是整份文件的大小，这里要丢掉，让运行时按空 body 重新算
    headers.delete('content-length');
    headers.set('Content-Range', `bytes */${total}`);
    return new Response(null, { status: 416, headers });
  }

  const { start, end } = parsed;
  const body = isHead ? null : full!.slice(start, end + 1);
  headers.delete('content-length');
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  return new Response(body, { status: 206, headers });
};
