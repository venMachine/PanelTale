/* eslint-disable no-console */
// Запись прокрутки главной (desktop) + дополнительные скриншоты.
// Аргумент: имя видео (before|after).
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const BASE = "http://localhost:3105";
const outDir = path.join(__dirname, "../design/review/main-site-consistency");
const label = process.argv[2] || "after";
const videoDir = path.join(outDir, `video-${label}`);
fs.mkdirSync(videoDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } },
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  // равномерная прокрутка вниз, пауза на sticky-сцене, обратно наверх
  await page.evaluate(async () => {
    const h = document.body.scrollHeight - innerHeight;
    for (let y = 0; y <= h; y += 220) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); }
  });
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const h = document.body.scrollHeight - innerHeight;
    for (let y = h; y >= 0; y -= 260) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 70)); }
  });
  await page.waitForTimeout(700);
  await ctx.close();
  await browser.close();
  const file = fs.readdirSync(videoDir).find((f) => f.endsWith(".webm"));
  if (file) {
    fs.renameSync(path.join(videoDir, file), path.join(outDir, `scroll-desktop-${label}.webm`));
    fs.rmdirSync(videoDir);
    console.log(`video: scroll-desktop-${label}.webm`);
  } else {
    console.log("VIDEO NOT PRODUCED");
    process.exit(1);
  }
})().catch((e) => { console.error(e); process.exit(2); });
