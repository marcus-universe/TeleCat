# TeleCat website

Landing page, download page and docs for [TeleCat](https://github.com/marcus-universe/TeleCat), in the nine languages of the app.
Published at https://telecat.marcus-universe.com/ (GitHub Pages with its own domain, see `public/CNAME`). The app itself lives on the `main` and `dev` branches.

## Work on it

```bash
pnpm install
pnpm dev        # http://localhost:4321/
```

Before you push:

```bash
pnpm check          # types
pnpm build          # website and search index in dist/
pnpm check:links    # dead links, missing translations, doubled ids
pnpm preview        # http://localhost:4173/, behaves like GitHub Pages
```

The search and the 404 page only work in `pnpm preview`, not in `pnpm dev`.

To preview the demo too, run `node scripts/app-links.mjs <folder>` once on a generated web app and start the preview with `APP_DIR=<folder>`.

The pictures of all themes come from the same preview: `node scripts/theme-shots.mjs`.

## Where things are

| What | Where |
| --- | --- |
| All texts outside the docs | `src/i18n/locales/<language>.json` |
| Docs chapters | `src/content/docs/<language>` |
| List of languages | `src/lib/site.ts` (and `i18n.locales` in `astro.config.mjs`) |
| Order of the chapters | `src/lib/docs.ts` |
| Drawings | `src/components/diagrams` |
| Linux install scripts | `src/install`, put together by `src/pages/install/[file].sh.ts` |
| Docker commands | `src/lib/docker.ts` |
| Which release file belongs to which platform | `src/lib/releases.ts` |
| App screenshots | `src/assets/screenshots`, made by `scripts/screenshots.mjs` |

**Languages:** English is the model. A new language needs a line in `src/lib/site.ts` and `astro.config.mjs`, a file `src/i18n/locales/<language>.json` with the same keys as `en.json` (`pnpm check` reports missing ones), and the chapters in `src/content/docs/<language>`. Languages without their own screenshots show the English ones.

**Docs:** every chapter exists in every language with the same anchors (`pnpm check:links` compares them). `## Set a password [#password]` sets the anchor. Components such as `<Note>`, `<Shot>` and the drawings work without an import.

**Downloads:** the page reads the latest GitHub release in the browser. The build bakes in the state of that moment for visitors without script. `src/data/release.json` is the last resort when GitHub does not answer.

**Screenshots:** start a TeleCat server with an empty throwaway database, then run `pnpm screenshots`. It takes the English and German pictures. The top of the script explains the variables. It refuses to run against a server that already has projects.

## The old version

`public/old` is the site as it was published on 14 November 2025 (TeleCat 1.0.0, commit `d24f177` on `gh-pages`). It stays online at https://telecat.marcus-universe.com/old/. Only its paths were changed and search engines are asked to skip it. Do not edit it.

## Publishing

A push to `website` runs `.github/workflows/deploy.yml`. It builds this site, builds the web app from `main` into `/app/` and writes both to the `gh-pages` branch. Everything else in that branch is replaced, so the custom domain lives in `public/CNAME`. Old links to `marcus-universe.github.io/TeleCat/…` arrive as `/TeleCat/…` and the 404 page forwards them.
