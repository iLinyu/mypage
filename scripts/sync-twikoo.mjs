// 把 Twikoo 的「含腾讯云 SDK」构建复制到 public/vendor，
// 让评论脚本走本站域名，不依赖海外 CDN。
// 使用：npm run vendor:twikoo
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(
  new URL('../node_modules/twikoo/dist/twikoo.all.min.js', import.meta.url),
);
const target = fileURLToPath(
  new URL('../public/vendor/twikoo.all.min.js', import.meta.url),
);

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log('Synced twikoo.all.min.js → public/vendor/');
