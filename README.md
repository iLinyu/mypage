# lin 的笔记本

一个白底、青柠、墨黑的个人技术空间：首页是 Bento 卡片组成的「个人主页」，文章页保持安静的阅读排版。Astro 静态生成、Markdown 写作、站内搜索、评论、相册与音乐播放器，并针对中国大陆访问做了取舍。

- **首页 Bento**：个人介绍、特色照片（多图自动轮换）、本地时间、最新文章、项目、可翻面的日历手记、统计、相册预览
- **本地时间与天气**：时间卡与日历按访客浏览器时区显示；天气由 `/api/weather` 边缘函数按访客 IP（Cloudflare `request.cf`）定位并调用 Open-Meteo（免费无 Key）获取，取不到时自动隐藏，不依赖配置的「上海」
- **文章体验**：代码高亮与复制、自动目录与滚动高亮、阅读时间、上下篇、标签、归档
- **相册**：独立 `/photos/` 页，网格布局 + 原生灯箱预览
- **项目 / 友链**：`/projects/`、`/friends/` 页，均由数据驱动
- **贴纸点缀**：首页与关于 / 文章 / 相册 / 项目 / 友链 / 404 页各放了 1–3 张透明底贴纸，鼠标悬停会放大并轻轻摇摆；贴纸图在 `profile.json` 里可换可关
- **网页配置**：接 Pages CMS 后，可在网页表单里改资料、相册、项目、友链、音乐和文章
- **管理员模式**：GitHub 登录后可直接在页面上点击文字/图片就地编辑，见下文「管理员模式」
- **明暗双主题**：跟随系统 + 手动切换，记忆偏好
- **站内搜索**：Pagefind 构建时生成，零外部服务
- **评论**：Twikoo（腾讯云开发环境）；未配置时优雅降级
- **订阅与 SEO**：RSS、sitemap、robots.txt、Open Graph、JSON-LD
- **音乐**：左下角悬浮 mini player，全站常驻；站点启用了客户端路由（ClientRouter），切换页面不中断播放
- **大陆友好**：字体、搜索、播放器、评论前端全部本地打包，不依赖 Google Fonts / jsDelivr / unpkg

## 本地开发

需要 Node.js **>= 22.12.0**（`.node-version` 已标注 22）。

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # Astro 构建 + Pagefind 索引
npm run preview  # 预览构建产物
```

> 开发模式下搜索索引不存在，`/search/` 会显示提示；运行一次 `npm run build` 后用 `npm run preview` 即可体验完整搜索。

## 管理员模式（GitHub 登录 + 页面就地编辑）

站点内置了一个轻量管理员模式：用 GitHub 账号登录后，页面上会出现一个编辑工具坞，打开「编辑模式」即可**直接点击页面上的文字、图片进行修改**；文章可新建/编辑/删除，相册、项目、友链、音乐歌单用表格编辑器维护，图片直接上传。工具坞的「管理」菜单聚合了所有内容模块的添加/修改入口，在任何页面都能打开；保存的内容提交到 main 分支后自动同步到全站（含首页）。

架构要点：

- 登录走 GitHub OAuth App（`/auth/login` → `/auth/callback`），会话是签名 cookie（HS256 JWT 内含 access token，httpOnly，7 天有效），无需数据库。
- 保存通过 Cloudflare Pages Functions（`functions/` 目录）调用 GitHub Contents API 直接提交到仓库 `main` 分支 → Cloudflare Pages 自动重建，约 1–2 分钟生效。页面上会乐观更新 + 提示「正在重建」。
- 未登录访客完全无感知：不下载任何编辑代码与样式。
- 编辑入口 `/login/`（不进 sitemap，noindex）。

### 启用步骤（一次性）

1. **推送仓库并在 Cloudflare Pages 连接**（见「部署到 Cloudflare Pages」）。
2. 创建 GitHub OAuth App：GitHub → Settings → Developer settings → OAuth Apps → New OAuth App。
   - Homepage URL：你的站点地址（如 `https://lin-notes.pages.dev`）
   - **Authorization callback URL：`https://你的域名/auth/callback`**
   - 生成 Client ID 与 Client Secret（secret 只显示一次）
3. 在 Cloudflare Pages → 项目 → Settings → Environment variables → Production 配置：

   | 变量 | 说明 |
   | --- | --- |
   | `GITHUB_CLIENT_ID` | OAuth App Client ID |
   | `GITHUB_CLIENT_SECRET` | OAuth App secret（勾选 Encrypt） |
   | `GITHUB_OWNER` | 仓库 owner（GitHub 用户名） |
   | `GITHUB_REPO` | 仓库名 |
   | `GITHUB_BRANCH` | `main` |
   | `SESSION_SECRET` | ≥32 字节随机串（`openssl rand -hex 32` 生成） |
   | `SITE_URL` | 站点地址（如 `https://lin-notes.pages.dev`） |
   | `GITHUB_ALLOWED_LOGINS` | **强烈建议**：逗号分隔的允许登录的 GitHub 用户名，其他人直接拒绝 |

4. 重新部署一次，打开 `/login/` 用 GitHub 登录即可。

### 本地调试

`astro dev` 下没有 Functions，编辑 UI 会进入 **mock 模式**（保存只打印到控制台，不真正写入），适合开发界面。要走通「保存 → GitHub 提交」全链路：

```bash
npm run build
# 把 .dev.vars 里的占位值换成真实值（含 ALLOW_LOCAL_PAT=1），然后：
npx wrangler pages dev dist --ip 127.0.0.1 --port 8788
```

打开 `http://127.0.0.1:8788/login/`，展开「本地调试登录」，输入一个有仓库权限的 GitHub PAT（classic token，勾 repo scope）即可完整测试。`.dev.vars` 已加入 `.gitignore`，不会提交。

### 安全说明

- 保存接口有路径白名单：只允许写 `src/data/*.json`、`src/content/posts/*.md`（slug 规则校验）、`public/{images,photos,projects,music}/`（MIME 白名单，单文件 ≤8MB）。
- CSRF 三重防线：SameSite=Lax cookie + Origin 校验 + 自定义请求头；cookie httpOnly + Secure。
- 每次保存都是一次可回滚的 Git 提交；若保存导致构建失败，Cloudflare 会自动回滚到上次成功部署。
- 与 Pages CMS 不冲突、互为备份：两者都往仓库提交，并发冲突由保存接口自动重试解决。稳定使用一段时间后，可考虑删除 `.pages.yml` 与「在网页上配置（Pages CMS）」一节。

## 在网页上配置（Pages CMS，备用）

项目已经写好了 `.pages.yml`，接入 [Pages CMS](https://pagescms.org/docs/) 后，可以在浏览器里用表单编辑（内置管理员模式之外的备用方案）：

| 后台栏目 | 修改内容 | 数据文件 |
| --- | --- | --- |
| 文章 | 新建/编辑/草稿/标签/正文 | `src/content/posts/*.md` |
| 站点设置 | 站点名、字标、标语、网址、Twikoo、导航、社交链接、图标、分享图 | `src/data/site.json` |
| 个人资料 | 头像、角色、状态、所在地、时区、首页标题、简介、插画 | `src/data/profile.json` |
| 相册 | 上传照片、标题、日期、说明 | `src/data/photos.json` |
| 项目 | 名称、描述、链接、封面、标签 | `src/data/projects.json` |
| 友链 | 名称、链接、一句介绍 | `src/data/friends.json` |
| 音乐 | 卡片说明、音频上传、封面、歌名 | `src/data/music.json` |
| 日历手记 | 每天记录的一件事（日期 + 内容） | `src/data/calendar.json` |

启用步骤（一次性）：

1. **先把项目推到 GitHub，并在 Cloudflare Pages 连接这个仓库**（见下文「部署到 Cloudflare Pages」）。
2. 打开 <https://app.pagescms.org>，用 GitHub 登录。
3. 安装 Pages CMS 的 GitHub App，并授权它访问这个仓库。
4. 在 Pages CMS 里选择仓库；它会读取根目录的 `.pages.yml`，出现上表中的栏目。
5. 修改内容 → 保存。Pages CMS 会把改动提交到 GitHub，Cloudflare Pages 自动重新构建，约 1–2 分钟后上线。

说明：

- Pages CMS 是第三方托管服务，需要 GitHub 写权限；内容仍然保存在你的仓库里，没有独立数据库。
- 每次保存都会产生一次 Git 提交，并触发一次构建。
- 图片上传会进入 `public/images`、`public/photos`、`public/projects` 或 `public/music`，保存的是站内路径。
- **布局、配色和动效仍然属于代码层**，后台只管理内容与数据。
- 文章的**文件名决定 URL**；新建时建议用英文小写和连字符，例如 `my-first-post.md`。

> Pages CMS 需要你的 GitHub 授权，在推送仓库之前无法完成连接；配置本身已经准备好，并在本地通过了语法校验。

## 上线前清单

可编辑内容都在 `src/data/*.json`，你也可以直接编辑 JSON，不必使用网页后台。

1. **站点设置 `src/data/site.json`**
   - `title` / `wordmark` / `tagline` / `description` / `author`
   - `url`：部署后的正式地址（影响 canonical、RSS、sitemap）
   - `twikooEnvId`：评论环境（见下文）
   - `favicon` / `ogImage`：站点图标和分享图
   - `nav` / `social` / `analytics`
2. **个人资料 `src/data/profile.json`**
   - `avatar`：替换 `public/images/avatar.jpg`（当前使用的是你提供的柴犬头像）
   - `heroImage`：首页插画，替换 `public/images/hero.svg`
   - `stickerImage` / `lionSticker` / `courierSticker` / `sparkSticker`：首页标题小龙与三张装饰贴纸（透明 PNG），留空即隐藏
   - 名字、角色、状态、所在地、时区、起始日期、首页标题与简介
3. **相册 `src/data/photos.json`**
   - 把照片放进 `public/photos/`，或通过 Pages CMS 上传
4. **项目 `src/data/projects.json`**、**友链 `src/data/friends.json`**
5. **音乐 `src/data/music.json`**
   - 音频放进 `public/music/`；示例音频可删除
6. **日历手记 `src/data/calendar.json`**：`{ "notes": [{ "date": "YYYY-MM-DD", "text": "..." }] }`；推荐直接在编辑模式下点日历里的日期写，也可以在 Pages CMS「日历手记」或直接改 JSON
7. **`src/pages/about.astro`**：关于页正文与自我介绍
8. **`src/content/posts/*.md`**：示例文章，可删除或替换
9. **`public/og.png`**：当前是占位分享图，换成你的品牌图
10. 部署平台如需要，设置 `NODE_VERSION=22`

## 首页模块

| 卡片 | 数据来源 | 说明 |
| --- | --- | --- |
| 个人介绍 | `src/data/profile.json` | 头像、名字、角色、状态、标题、简介、按钮 |
| 特色照片 | `photos[0]` | 点击进入相册 |
| 本地时间 | `profile.timezone` | 客户端时钟，自动跟随配置时区 |
| 最新文章 | 内容集合 | 自动取最新 3 篇 |
| 项目 | `projects[0]` | 点击进入 `/projects/` |
| 日历 | 浏览器当前日期 + `src/data/calendar.json` | 可切换月份；有手记的日期带小圆点，点一下翻面看内容，返回按钮翻回月历；编辑模式下点任意日期即可写 / 改 / 删当天的事 |
| 音乐 | `src/data/music.json` | 自绘播放器，上一首/下一首/进度 |
| 统计 | 文章数、照片数、`profile.since` | 运行天数自动计算 |
| 相册预览 | `photos[1..4]` | 点击进入 `/photos/` |

## 写文章

在 `src/content/posts/` 下新建 Markdown 文件（或通过 Pages CMS 新建），**文件名就是 URL**：

```text
src/content/posts/my-first-post.md  →  /posts/my-first-post/
```

Frontmatter 字段：

```yaml
---
title: 文章标题
description: 一句话摘要（用于 SEO、RSS 和分享）
pubDate: 2026-12-10
updatedDate: 2026-12-12 # 可选
tags: [JavaScript, 浏览器]
draft: false # true 时不会出现在任何列表中
---
```

正文支持常规 Markdown：代码块、表格、引用、图片等。目录自动取二级/三级标题；草稿不会出现在首页、归档、标签、RSS 和 sitemap 中。

## 相册、项目与友链

- **相册**：编辑 `src/data/photos.json` 或在 Pages CMS 的「相册」中操作；图片放在 `public/photos/`，也可以填外部图片地址。点击缩略图会在灯箱中打开。
- **项目**：编辑 `src/data/projects.json`；`cover` 是项目封面，`href` 是项目链接，`label` 是状态徽章（如「持续更新」）。
- **友链**：编辑 `src/data/friends.json`，格式为：

  ```json
  [
    { "name": "朋友的名字", "href": "https://example.com", "description": "一句话介绍" }
  ]
  ```

  为空时，`/friends/` 会展示交换友链的邀请卡片。

## 评论（Twikoo）

默认关闭：`src/data/site.json` 的 `twikooEnvId` 为空时，文章页只显示占位文案。

启用步骤：

1. 按 <https://twikoo.js.org/backend.html> 部署 Twikoo 服务端（推荐腾讯云开发 CloudBase，有免费额度）。
2. 取得环境 ID（腾讯云开发）或完整服务地址，填入 `src/data/site.json` 的 `twikooEnvId`（或通过 Pages CMS「站点设置」填写）。
3. 重新构建并部署。

评论前端使用仓库内的 `public/vendor/twikoo.all.min.js`（含腾讯云 SDK），不依赖海外 CDN。升级 Twikoo 时：

```bash
npm update twikoo
npm run vendor:twikoo
```

## 搜索

Pagefind 在构建时扫描带 `data-pagefind-body` 的文章页，生成纯静态索引。构建命令已包含：

```bash
astro build && pagefind --site dist
```

搜索入口是 `/search/`，无需服务器。本地 `npm run dev` 下看不到索引属于正常现象。

## 音乐播放器

左下角悬浮的自绘 mini player（`src/components/MusicPlayer.astro`，挂在 `BaseLayout`，全站常驻），歌单配置在 `src/data/music.json`（或 Pages CMS「音乐」）：

- 把音频放进 `public/music/`，更新每首歌的 `url` 与 `cover`
- 默认不自动播放；支持播放/暂停、上一首、下一首、点击进度条跳转、方向键 ±5 秒
- 播放器带 `transition:persist`，配合站点启用的 ClientRouter 客户端路由，切换页面时音频不中断
- `functions/music/_middleware.ts` 为 `/music/*` 补上 HTTP Range（206）支持：Cloudflare Pages 的静态资源本身会忽略 Range 请求，而 iOS Safari / WKWebView 播放音频要求 206，否则手机端点了没反应
- `public/music/demo-*.wav` 只是示例，可以删除
- 建议使用原创、已获授权或采用开放许可的音频

## 阅读量与外部依赖

文章底部默认显示不蒜子阅读量（`busuanzi.ibruce.info` 是外部服务，偶尔不可用；加载失败时该行会自动隐藏）。不需要就在站点设置里把 `analytics.busuanzi` 设为 `false`。

其余资源——字体、搜索、播放器、评论前端——全部本地打包，国内访问不依赖 Google Fonts / jsDelivr / unpkg。

## 部署到 Cloudflare Pages

1. 建一个 GitHub 仓库并推送本项目（本目录已执行 `git init`）：

   ```bash
   git add -A
   git commit -m "init blog"
   git remote add origin <你的仓库地址>
   git push -u origin main
   ```

2. Cloudflare Dashboard → Workers & Pages → 创建 → Pages → 连接到 Git，选择仓库。
3. 构建配置：
   - Framework preset: **Astro**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Node 版本：环境变量 `NODE_VERSION=22`（或使用项目内 `.node-version`）
4. 首次部署后，把 `src/data/site.json` 的 `url` 改成正式地址（或通过 Pages CMS 修改），再发布一次。
5. 在项目设置里绑定自定义域名。
6. 想使用内置管理员模式，按上文「管理员模式」配置 OAuth App 与环境变量；Pages CMS 作为备用方案按「在网页上配置」接入。

**中国大陆访问提示**：Cloudflare Pages（包括自定义域名）在大陆通常可以访问，但免费方案走境外节点，速度与稳定性会有波动。若要求国内稳定速度，合规路径是完成 ICP 备案后，把 `dist/` 部署到国内对象存储/CDN 或 EdgeOne 等国内节点；站点是纯静态的，迁移不需要改代码。

## 目录结构

```text
.pages.yml               # Pages CMS 的表单配置（备用方案）
functions/               # Cloudflare Pages Functions（管理员模式后端）
├── _shared/             # 环境变量、cookie、JWT、GitHub API、校验、序列化
├── auth/                # OAuth 登录/回调/登出/本地 PAT 登录
└── api/                 # /api/me 会话探测、/api/post 正文、/api/save 保存
src/
├── config.ts            # 类型定义 + 组装 SITE
├── data/                # 可编辑内容（site/profile/photos/projects/friends/music）
├── content.config.ts    # 文章集合的 schema
├── content/posts/       # Markdown 文章
├── layouts/             # BaseLayout / PostLayout
├── components/          # 页头页脚、Bento 卡片、时间/日历/播放器、目录、评论…
│   └── edit/            # EditMode 挂载点（编辑模式入口）
├── pages/               # 首页、文章、相册、项目、友链、关于、搜索、登录、RSS…
├── scripts/edit/        # 编辑模式前端：dock、popover、表格/文章编辑器
├── styles/global.css    # 设计令牌与全站样式
│   └── edit.css         # 编辑 UI 样式（登录后动态加载）
└── utils/               # 日期、阅读时间、文章查询
public/
├── images/              # 头像、首页插画与通用图片
├── photos/              # 相册图片
├── music/               # 音频与封面
├── projects/            # 项目封面
├── vendor/              # 本地 Twikoo 前端
├── favicon.svg / og.png
scripts/
├── sync-twikoo.mjs      # 同步 Twikoo 构建到 public/vendor
└── convert-dundun-font.mjs  # 上首墩墩体 TTF → woff2（源文件在 scripts/font-src/）
```

## 常见问题

- **构建报 Node 版本不支持**：升级到 Node >= 22.12。
- **部署后 canonical / sitemap 还是 `pages.dev`**：修改 `src/data/site.json` 的 `url` 后重新构建。
- **Pages CMS 后台改完没生效**：等 Cloudflare Pages 构建完成；在 Pages CMS 里确认已经 commits，Cloudflare 项目里确认有对应的新部署。
- **管理员模式登录不了**：确认 OAuth App 的 callback 填的是 `https://你的域名/auth/callback`；确认环境变量已配置并重新部署；可在 GitHub 的 OAuth App 页查看失败原因。
- **页面点不动编辑**：确认右下角工具坞出现且「编辑模式」已开启；登录状态最长 7 天，过期需重新登录。
- **保存报 403/401**：会话过期或环境变量 `SESSION_SECRET` 变更过，重新登录即可。
- **评论不显示**：检查站点设置里的 `twikooEnvId` 是否填写、Twikoo 服务端是否正常。
- **搜索无结果**：确认用 `npm run build` 构建过，并访问的是构建后的 `/search/`。
- **时间显示不对**：修改 `profile.json` 的 `timezone`（默认 `Asia/Shanghai`）。
- **想改布局或配色**：那属于代码层（`src/pages`、`src/styles`），Pages CMS 只管理内容与数据。
