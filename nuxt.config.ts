import packageJson from "./package.json" with { type: "json" };

// GitHub Pages serves the web UI from /TeleCat/ (plain `pnpm generate` / `pnpm dev`). Everything
// else serves it from /: the Tauri CLI sets TAURI_ENV_PLATFORM for its dev and build commands,
// the Dockerfile sets NUXT_APP_BASE_URL=/.
const baseURL = process.env.NUXT_APP_BASE_URL || (process.env.TAURI_ENV_PLATFORM ? "/" : "/TeleCat/");

export default defineNuxtConfig({
	devtools: {
		enabled: true
	},
	modules: [
		"@vueuse/nuxt",
		"@nuxt/eslint",
		"@pinia/nuxt",
		"@nuxtjs/i18n"
	],
	i18n: {
		locales: [
			{ code: "en", language: "en-US", name: "English", file: "en.json" },
			{ code: "de", language: "de-DE", name: "Deutsch", file: "de.json" },
			{ code: "fr", language: "fr-FR", name: "Français", file: "fr.json" },
			{ code: "es", language: "es-ES", name: "Español", file: "es.json" },
			{ code: "it", language: "it-IT", name: "Italiano", file: "it.json" },
			{ code: "pl", language: "pl-PL", name: "Polski", file: "pl.json" },
			{ code: "ru", language: "ru-RU", name: "Русский", file: "ru.json" },
			{ code: "ja", language: "ja-JP", name: "日本語", file: "ja.json" },
			{ code: "zh", language: "zh-CN", name: "中文（简体）", file: "zh.json" }
		],
		defaultLocale: "en",
		langDir: "locales",
		strategy: "no_prefix",
		detectBrowserLanguage: {
			useCookie: true,
			cookieKey: "telecat-locale",
			fallbackLocale: "en"
		}
	},
	app: {
		baseURL,
		buildAssetsDir: "assets",
		head: {
			title: "TeleCat",
			charset: "utf-8",
			viewport: "width=device-width, initial-scale=1, viewport-fit=cover",
			meta: [{ name: "color-scheme", content: "dark light" }, { name: "format-detection", content: "no" }, { name: "description", content: "Open Source Telepromter App for you and your cat." }, { name: "theme-color", content: "#1B1F3A" }, { name: "msapplication-TileColor", content: "#ffffff" }],
			link: [
				{ rel: "apple-touch-icon", type: "image/png", sizes: "180x180", href: `${baseURL}favicon/apple-icon-180x180.png` },
				{ rel: "icon", type: "image/png", sizes: "32x32", href: `${baseURL}favicon/favicon-32x32.png` },
				{ rel: "icon", type: "image/png", sizes: "16x16", href: `${baseURL}favicon/favicon-16x16.png` },
				{ rel: "manifest", type: "application/manifest+json", href: `${baseURL}favicon/manifest.json` }
			]
		},
		pageTransition: {
			name: "page",
			mode: "out-in"
		},
		layoutTransition: {
			name: "layout",
			mode: "out-in"
		}
	},
	css: ["@/assets/css/main.css", "@/assets/css/themes.css", "@/sass/main.sass"],
	ssr: false,
	vite: {
		clearScreen: false,
		// Pre-bundle everything the project/editor pages import at dev start.
		// Otherwise Vite discovers them on first project open, re-optimizes and
		// reloads several times in a row (aborted requests, Tauri seems to hang).
		optimizeDeps: {
			include: [
				"yjs",
				"y-websocket",
				"y-indexeddb",
				"y-protocols/awareness",
				"@tiptap/core",
				"@tiptap/vue-3",
				"@tiptap/starter-kit",
				"@tiptap/extension-image",
				"@tiptap/extension-highlight",
				"@tiptap/extension-collaboration",
				"@tiptap/extension-collaboration-caret",
				"@tiptap/y-tiptap",
				"@tauri-apps/api/core",
				"@tauri-apps/api/event",
				"@tauri-apps/api/window",
				"@tauri-apps/api/webviewWindow",
				"@tauri-apps/plugin-store",
				"@tauri-apps/plugin-dialog",
				"@tauri-apps/plugin-fs",
				"marked",
				"mammoth",
				"docx",
				"fflate",
				"pdf-lib",
				"@pdf-lib/fontkit",
				"pdfjs-dist/legacy/build/pdf.mjs",
				"interestfor",
				"uqr",
				// Nuxt DevTools add these to the page in dev mode
				"@vue/devtools-core",
				"@vue/devtools-kit"
			]
		},
		server: {
			strictPort: true,
			proxy: {
				"/api": {
					target: process.env.NUXT_PUBLIC_API_BASE || "http://localhost:4000",
					changeOrigin: true
				},
				"/ws": {
					target: process.env.NUXT_PUBLIC_API_BASE || "http://localhost:4000",
					ws: true,
					changeOrigin: true
				}
			},
			hmr: {
				protocol: "ws",
				host: "0.0.0.0",
				port: 3001
			},
			watch: {
				ignored: ["**/src-tauri/**"]
			}
		}
	},
	devServer: {
		host: "0.0.0.0"
	},
	eslint: {
		config: {
			standalone: false
		}
	},
	experimental: {
		typedPages: true,
		// SPA without route rules: the build manifest is not needed (and not emitted by generate)
		appManifest: false,
		// No server-rendered data: don't fetch _payload.json for prerendered routes
		payloadExtraction: false
	},
	compatibilityDate: "2025-02-01",
	runtimeConfig: {
		public: {
			appVersion: packageJson.version,
			apiBase: process.env.NUXT_PUBLIC_API_BASE ?? ""
		}
	}
});
