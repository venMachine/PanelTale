// PanelTale web (этап 1: статичные макеты, без логики и бэка)
export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: false },
  devServer: { 
    port: process.env.PORT || process.env.NUXT_PORT || 3001,
    host: "0.0.0.0",
  },
  vite: {
    server: {
      origin: "http://localhost:3001",
      hmr: false,
    },
  },
  modules: ["@nuxtjs/i18n"],
  runtimeConfig: {
    public: {
      apiBase: "",
    },
  },
  nitro: {
    devProxy: {
      "/api": {
        target: "http://localhost:3003/api",
        changeOrigin: true,
      },
    },
  },
  css: [
    "@fontsource/dela-gothic-one/cyrillic-400.css",
    "@fontsource/dela-gothic-one/latin-400.css",
    "@fontsource-variable/golos-text/index.css",
    "@fontsource/tenor-sans/cyrillic.css",
    "@fontsource/tenor-sans/latin.css",
    "@fontsource/onest/cyrillic-400.css",
    "@fontsource/onest/cyrillic-600.css",
    "@fontsource/onest/latin-400.css",
    "@fontsource/onest/latin-600.css",
    "@fontsource/unbounded/cyrillic-500.css",
    "@fontsource/unbounded/latin-500.css",
    "~/assets/css/fonts.css", "~/assets/css/tokens.css", "~/assets/css/base.css"],
  i18n: {
    locales: [
      { code: "ru", language: "ru-RU", file: "ru.json", name: "Русский" },
      { code: "en", language: "en-US", file: "en.json", name: "English" },
      { code: "zh", language: "zh-CN", file: "zh.json", name: "中文" },
    ],
    defaultLocale: "ru",
    strategy: "prefix_except_default",
    langDir: "locales",
    baseUrl: "http://localhost:3000",
    detectBrowserLanguage: { useCookie: true, cookieKey: "pt_lang", redirectOn: "root" },
  },
  app: {
    baseURL: "/",
    buildAssetsDir: "/_nuxt/",
    cdnURL: process.env.NUXT_CDN_URL || "http://localhost:3001",
    head: {
      meta: [{ name: "theme-color", content: "#1C1B2E" }],
      link: [{ rel: "icon", href: "/favicon.ico" }],
    },
  },
});
