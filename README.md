# Aev

A local-first learning workspace. Branding is provisional. Windows uses React, WebView2 and a Node 24 SQLite service. Android sources are uncompiled experiments.

Use Node 24.13 or later in the 24 series and npm 11. Run `npm ci`, `npm run typecheck`, `npm test`, `npm run validate:curriculum` and `npm run validate:schema`. Build the desktop web bundle with `npx vite build --config apps/desktop-poc/ui/vite.config.ts`. Run `npm run eval:groq` only in its default synthetic mode.

The public distribution contains selected source, tests, migrations and a curriculum with anonymized examples. Original research and development history remain private.

## Desktop development

Run `npm run build` then `npm run preview` and open http://127.0.0.1:4186. This loopback preview uses a temporary in-memory database accessible to local processes. Use sample entries only. Stop with Ctrl+C. Production host mode requires a WebView2 handshake and uses its own database. On Windows run `powershell -File apps/desktop-poc/scripts/build-poc.ps1` for the host. The runtime probe remains available in verification mode.

Today supports one plan per IST day with a minimum of 30 free minutes per discipline (45 at low energy). Manual logs cover the minutes immediately before submission. Weekly charts separate observed device intervals from self reports. Collectors, live AI, phone sync and journal submission are unavailable here. Mobile widths show a web layout only.
