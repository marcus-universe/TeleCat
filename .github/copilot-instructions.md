# TeleCat Copilot Instructions

TeleCat is an open source teleprompter for desktop, mobile and the browser.

- **Frontend**: Nuxt 4 + Vue 3 + TypeScript as SPA (`ssr: false`), Pinia, TipTap 3, Sass, 9 UI languages
- **App**: Tauri 2 (Windows, macOS, Linux, Android)
- **Sync server**: Rust (axum, sqlx, yrs), embedded in the app and available as Docker image

## Project structure

```
app/
├── components/          # Design/ (icons), Layout/, Markdown/ (editor), Ui/ (dialog, tabs, slider)
├── composables/
│   ├── project/         # Yjs document, session, pages, bookmarks, remote protocol
│   ├── controls/        # Keyboard, MIDI and gamepad bindings
│   ├── export/          # DOCX, PDF, ODT, Markdown writers and saving
│   └── themes/          # Built-in themes
├── pages/               # index (dashboard), project/[id], projector, control (remote), about
├── sass/, assets/css/   # Prompter styles (Sass), UI tokens and controls (main.css)
└── stores/              # store.ts (prompter state), network.ts (servers, sessions)
shared/                  # Default project data
i18n/locales/            # All files need the same keys
crates/telecat-server/   # Sync server: REST (/api), Yjs sync (/sync), sessions and remote control (/ws)
src-tauri/               # Tauri app, embeds crates/telecat-server
companion-module-telecat/ # Bitfocus Companion module
```

## Commands

```bash
pnpm dev               # Nuxt dev server + sync server on port 4000
pnpm tauri:dev         # Desktop app (brings its own sync server)
pnpm generate          # Static web build in .output/public
pnpm tauri:build       # Installers
pnpm typecheck         # vue-tsc
pnpm lint              # ESLint with fixes
cargo test             # in crates/telecat-server
pnpm bump              # New version in package.json, tauri.conf.json and Cargo.toml
```

Use pnpm only (enforced by `preinstall`).

`nuxt.config.ts` picks the base URL: `/` for Tauri builds, `NUXT_APP_BASE_URL` if set (Docker), otherwise `/TeleCat/` (the website workflow builds the demo for `/app/` on telecat.marcus-universe.com).

## Data flow

- One project is one Yjs document (`composables/project/projectDoc.ts`): pages with their settings, page content, playback state and bookmarks.
- `useProjectSession.ts` opens it (through the sync server, or IndexedDB without one) and binds it to `stores/store.ts` in both directions. Change settings through the store.
- Every window has its own session. `useScrollEngine.ts` elects one window as driver, the others follow its scroll position.
- `useTelecatServer.ts` holds REST calls and the `/ws` session channel used by the remote page and Companion.
- `.telecat` files (version 2) contain the whole Yjs state. Version 1 files (flat JSON) can still be opened.

## Conventions

- The UI also runs in older webviews (WebKitGTK on Ubuntu 22.04, WKWebView, Android) and over plain HTTP in the local network. Use widely available web features or add a fallback. APIs limited to secure contexts need one too (see `utils/uuid.ts`).
- With page transitions the next page is mounted before the previous one unmounts. Cleanup must only release what still belongs to the leaving page.
- After an `await` in `onMounted`, check whether the component is still mounted before starting timers or connections.
- UI styles use the `--ui-*`, `--space-*` and `--fs-*` tokens of `main.css`. The prompter has its own variables (`--color_p`, `--prompt_bg`, ...), written by `applyThemeFromStore.ts`.
- All visible text goes through i18n.

## CI

Every push to `main` builds all platforms and collects them in a draft release (`.github/workflows/build-and-release.yml`). Signing secrets are optional.
