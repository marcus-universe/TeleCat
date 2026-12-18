# TeleCat website

Landing page, download page and docs for [TeleCat](https://github.com/marcus-universe/TeleCat), in English and German.
Published at https://marcus-universe.github.io/TeleCat/. The app itself lives on the `main` and `dev` branches.

## Work on it

```bash
pnpm install
pnpm dev        # http://localhost:4321/TeleCat/
```

Before you push:

```bash
pnpm check          # types
pnpm build          # website and search index in dist/
pnpm check:links    # dead links, missing translations, doubled ids
pnpm preview        # http://localhost:4173/TeleCat/, behaves like GitHub Pages
```

The search and the 404 page only work in `pnpm preview`, not in `pnpm dev`.

To preview the demo too, run `node scripts/app-links.mjs <folder>` once on a generated web app and start the preview with `APP_DIR=<folder>`.

The pictures of all themes come from the same preview: `node scripts/theme-shots.mjs`.

## Where things are

| What | Where |
| --- | --- |
| Texts of the landing and download page | `src/i18n/landing.ts`, `src/i18n/download.ts` |
| Docs chapters | `src/content/docs/en` and `src/content/docs/de` |
| Order of the chapters | `src/lib/docs.ts` |
| Drawings | `src/components/diagrams` |
| Linux install scripts | `src/install`, put together by `src/pages/install/[file].sh.ts` |
| Docker commands | `src/lib/docker.ts` |
| Which release file belongs to which platform | `src/lib/releases.ts` |
| App screenshots | `src/assets/screenshots`, made by `scripts/screenshots.mjs` |

**Docs:** every chapter exists in both languages with the same anchors. `## Set a password [#password]` sets the anchor. Components such as `<Note>`, `<Shot>` and the drawings work without an import.

**Downloads:** the page reads the latest GitHub release in the browser. The build bakes in the state of that moment for visitors without script. `src/data/release.json` is the last resort when GitHub does not answer.

**Screenshots:** start a TeleCat server with an empty throwaway database, then run `pnpm screenshots`. The top of the script explains the variables. It refuses to run against a server that already has projects.

## The old version

`public/old` is the site as it was published on 14 November 2025 (TeleCat 1.0.0, commit `d24f177` on `gh-pages`). It stays online at https://marcus-universe.github.io/TeleCat/old/. Only its paths were changed and search engines are asked to skip it. Do not edit it.

## Publishing

A push to `website` runs `.github/workflows/deploy.yml`. It builds this site, builds the web app from `main` into `/TeleCat/app/` and writes both to the `gh-pages` branch. Everything else in that branch is replaced.
