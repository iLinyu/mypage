export interface ReadingStats {
  /** 中文字符数 + 拉丁词数 */
  chars: number;
  minutes: number;
}

const CJK = /[一-鿿㐀-䶿]/g;

/**
 * 中文友好的字数与阅读时间估算。
 * 中文按 350 字/分钟，英文按 200 词/分钟，并把代码块排除在字数之外。
 */
export function getReadingStats(body: string | undefined): ReadingStats {
  const text = (body ?? '').replace(/```[\s\S]*?```/g, ' ');
  const cjk = (text.match(CJK) ?? []).length;
  const latin = (text.replace(CJK, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length;
  const chars = cjk + latin;
  const minutes = Math.max(1, Math.round(cjk / 350 + latin / 200));
  return { chars, minutes };
}
