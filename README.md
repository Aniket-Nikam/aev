# Aev

A local-first learning workspace. Branding is provisional. Windows uses React, WebView2 and a Node 24 SQLite service. Android sources are uncompiled experiments.

Use Node 24.13 or later in the 24 series and npm 11. Run `npm ci`, `npm run typecheck`, `npm test`, `npm run validate:curriculum` and `npm run validate:schema`. Build the desktop web bundle with `npx vite build --config apps/desktop-poc/ui/vite.config.ts`. Run `npm run eval:groq` only in its default synthetic mode.

The public distribution contains selected source, tests, migrations and a curriculum with anonymized examples. Original research and development history remain private.