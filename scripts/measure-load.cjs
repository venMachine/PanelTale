/* eslint-disable no-console */
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");

const routes = [
  ["landing", "/"],
  ["occasion", "/create/occasion?o=christmas"],
  ["style", "/create/style?o=christmas&s=webtoon"],
  ["heroes", "/create/heroes?o=christmas&s=webtoon"],
  ["story", "/create/story?o=christmas&s=webtoon"],
  ["preview", "/preview?o=christmas&s=webtoon"],
];

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  console.log("страница | TTFB | DOMContentLoaded | Load | networkidle | вес");
  for (const [name, route] of routes) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    let bytes = 0;
    page.on("response", async (res) => {
      try { const b = await res.body(); bytes += b.length; } catch { /* ignore */ }
    });
    const t0 = Date.now();
    await page.goto(`http://localhost:3000${route}`, { waitUntil: "load" });
    const tLoad = Date.now() - t0;
    const t1 = Date.now();
    await page.waitForLoadState("networkidle");
    const tIdle = Date.now() - t0;
    const t = await page.evaluate(() => {
      const n = performance.getEntriesByType("navigation")[0];
      return { ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd) };
    });
    console.log(`${name} | ${t.ttfb}ms | ${t.dcl}ms | ${tLoad}ms | ${tIdle}ms | ${(bytes / 1024).toFixed(0)} KB`);
    await ctx.close();
  }
  // вес ключевых картинок
  const page2 = await browser.newPage();
  for (const img of ["occasion-christmas-640.webp", "occasion-christmas-640.avif", "occasion-christmas-320.webp", "style-webtoon-640.webp"]) {
    const r = await page2.request.get(`http://localhost:3000/img/${img}`);
    const b = await r.body();
    console.log(img, (b.length / 1024).toFixed(0) + " KB");
  }
  await browser.close();
})();
