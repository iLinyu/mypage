// 把上首墩墩体 TTF 转成网页用的 woff2（一次性脚本，产物已提交进 public/fonts）
// 用法: node scripts/convert-dundun-font.mjs
// 依赖 fonteditor-core（npm i --no-save fonteditor-core 即可，不进 package.json）
// 源 TTF 在 scripts/font-src/shangshou-dundun.ttf（来自本机字体目录，未随站点发布）
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { Font } = require('fonteditor-core');
// 包的 exports 未暴露 woff2 子路径，从主入口所在目录推导绝对路径加载
const woff2 = require(
  require.resolve('fonteditor-core').replace(/\\/g, '/').replace('lib/main.js', 'woff2/index.js')
);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'scripts', 'font-src', 'shangshou-dundun.ttf');
const dst = path.join(root, 'public', 'fonts', 'shangshou-dundun.woff2');

async function convert(buffer) {
  await woff2.init();
  const font = Font.create(buffer, { type: 'ttf' });
  const out = font.write({ type: 'woff2' });
  return Buffer.from(out);
}

async function main() {
  let buffer = fs.readFileSync(src);
  try {
    const out = await convert(buffer);
    fs.writeFileSync(dst, out);
  } catch (err) {
    // 直接转 woff2 失败时，先用 fonteditor 重新打包 TTF 规范化表结构再试
    console.warn('直接转换失败，尝试规范化 TTF 后重试:', err.message);
    const font = Font.create(buffer, { type: 'ttf' });
    buffer = Buffer.from(font.write({ type: 'ttf' }));
    const out = await convert(buffer);
    fs.writeFileSync(dst, out);
  }
  console.log(`OK: ${dst} (${fs.statSync(dst).size} bytes)`);
}

main().catch((err) => {
  console.error('转换失败:', err);
  process.exit(1);
});
