export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: false },
  modules: ["@nuxtjs/i18n"],
  runtimeConfig: {
    public: {
      apiBase: "",
      printEnabled: process.env.PRINT_ENABLED === "true" || process.env.PRINT_ENABLED === "1",
    },
  },
  nitro: {
    devProxy: {
      "/api": {
        target: "http://localhost:3101/api",
        changeOrigin: true,
      },
    },
  },
  css: [
    "@fontsource/oswald/400.css",
    "@fontsource/oswald/500.css",
    "@fontsource/oswald/600.css",
    "@fontsource/ibm-plex-sans/400.css",
    "@fontsource/ibm-plex-sans/500.css",
    "@fontsource/ibm-plex-sans/600.css",
    "@fontsource/ibm-plex-sans/700.css",
    "@fontsource/bad-script/400.css",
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
    // TODO(V-1/deploy): set baseUrl to the public HTTPS origin when the domain is available.
    detectBrowserLanguage: { useCookie: true, cookieKey: "pt_lang", redirectOn: "root" },
  },
  app: {
    head: {
      meta: [{ name: "theme-color", content: "#171715" }],
      link: [{ rel: "icon", href: "/favicon.ico" }],
    },
  },
});
