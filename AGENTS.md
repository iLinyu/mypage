# Agent notes

- Astro 6 static blog. Node.js >= 22.12.0 required.
- Commands: `npm run dev`, `npm run build` (Astro + Pagefind), `npm run preview`.
- Editable site content lives in `src/data/*.json`; `.pages.yml` maps it to Pages CMS forms. Keep JSON structure and `.pages.yml` fields in sync.
- Site code reads data through `src/config.ts`. Layout and styling stay in `src/pages`, `src/components`, `src/layouts`, and `src/styles/global.css`.
- Posts: `src/content/posts/`. Search only works after a build (Pagefind writes `dist/pagefind/`).
- Twikoo front-end is copied into `public/vendor/`; refresh it with `npm run vendor:twikoo`.
- Consult <https://docs.astro.build> before using APIs that may differ between major versions.
