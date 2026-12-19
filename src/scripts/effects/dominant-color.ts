// 从照片里取一个「有代表性的主色」给灯箱做氛围光晕。
// 同源图片用 24×24 小画布采样；跨域污染 / 加载失败一律回退青柠。

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const FALLBACK: Rgb = { r: 216, g: 244, b: 95 };
const cache = new Map<string, Rgb>();

const extract = (img: HTMLImageElement): Rgb => {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return FALLBACK;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    interface Bucket {
      count: number;
      score: number;
      r: number;
      g: number;
      b: number;
    }
    const buckets = new Map<number, Bucket>();

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const lum = (r + g + b) / 3;
      // 丢掉死黑、死白和灰扑扑的像素，剩下的才适合当氛围色
      if (lum < 26 || lum > 232) continue;
      const sat = max === 0 ? 0 : (max - min) / max;
      const weight = (0.25 + sat * 1.6) * (1 - Math.abs(lum - 132) / 210);
      if (weight <= 0.05) continue;

      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key) ?? { count: 0, score: 0, r: 0, g: 0, b: 0 };
      bucket.count++;
      bucket.score += weight;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      buckets.set(key, bucket);
    }

    if (buckets.size === 0) return FALLBACK;

    let best: Bucket | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.score > best.score) best = bucket;
    }
    if (!best || best.count === 0) return FALLBACK;

    let r = best.r / best.count;
    let g = best.g / best.count;
    let b = best.b / best.count;
    // 稍微推一点饱和度，让光晕在深色遮罩上更有存在感
    const mean = (r + g + b) / 3;
    const boost = 1.28;
    r = Math.max(0, Math.min(255, mean + (r - mean) * boost));
    g = Math.max(0, Math.min(255, mean + (g - mean) * boost));
    b = Math.max(0, Math.min(255, mean + (b - mean) * boost));

    return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
  } catch {
    // 跨域图片会污染画布，读取时抛错
    return FALLBACK;
  }
};

export const dominantColor = (src: string): Promise<Rgb> => {
  const cached = cache.get(src);
  if (cached) return Promise.resolve(cached);

  return new Promise<Rgb>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const color = extract(img);
      cache.set(src, color);
      resolve(color);
    };
    img.onerror = () => {
      cache.set(src, FALLBACK);
      resolve(FALLBACK);
    };
    img.src = src;
  });
};
