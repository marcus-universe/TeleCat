import packageJson from "./package.json" with { type: "json" };

export default defineNuxtConfig({
	devtools: {
		enabled: true
	},
	modules: [
		"@vueuse/nuxt",
		"nuxt-svgo",
		"@nuxt/eslint",
		"@pinia/nuxt",
		"@nuxtjs/device",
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
		lazy: true,
		langDir: "locales",
		strategy: "no_prefix",
		detectBrowserLanguage: {
			useCookie: true,
			cookieKey: "telecat-locale",
			fallbackLocale: "en"
		}
	},
	ignore: ["server/**"],
	pinia: {
		storeDirs: ["@/stores/**"],
		debug: true
	},
	app: {
		baseURL: "/TeleCat/",
		buildAssetsDir: "assets",
		head: {
			title: "TeleCat",
			charset: "utf-8",
			viewport: "width=device-width, initial-scale=1, viewport-fit=cover",
			meta: [{ name: "color-scheme", content: "dark light" }, { name: "format-detection", content: "no" }, { name: "description", content: "Open Source Telepromter App for you and your cat." }, { name: "theme-color", content: "#1B1F3A" }, { name: "msapplication-TileColor", content: "#ffffff" }],
			link: [
				{ rel: "apple-touch-icon", type: "image/png", sizes: "180x180", href: "/favicon/apple-icon-180x180.png" },
				{ rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon/favicon-32x32.png" },
				{ rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon/favicon-16x16.png" },
				{ rel: "manifest", type: "application/manifest+json", sizes: "any", href: "/favicon/manifest.json" }

			]
		},
		// target: "static",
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

	svgo: {
		autoImportPath: "@/assets/"
	},
	ssr: false,
	dir: {
		modules: "app/modules"
	},
	imports: {
		presets: [
			{
				from: "zod",
				imports: [
					"z",
					{
						name: "infer",
						as: "zInfer",
						type: true
					}
				]
			}
		]
	},
	vite: {
		clearScreen: false,
		envPrefix: ["VITE_", "TAURI_"],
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
				ignored: ["**/src-tauri/**", "**/server/**"]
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
		typedPages: true
	},
	future: {
		compatibilityVersion: 4
	},
	compatibilityDate: "2025-02-01",
	runtimeConfig: {
		public: {
			appVersion: packageJson.version,
			apiBase: process.env.NUXT_PUBLIC_API_BASE ?? ""
		}
	}
});
function defineNuxtConfig(config: any) {
	return config;
}
