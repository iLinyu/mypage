// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

import { SITE } from './src/config';

// https://astro.build/config
export default defineConfig({
  site: SITE.url,
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/search/') && !page.includes('/login/'),
    }),
  ],
  markdown: {
    shikiConfig: {
      // 代码块在明暗两种主题下都保持深色，像纸面上的墨迹窗格
      theme: 'vitesse-dark',
      wrap: true,
    },
  },
});
