/* eslint-disable no-console */
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const outDir = path.join(__dirname, "../design/review/fields-redesign");
fs.mkdirSync(outDir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 150)));
  await page.goto("http://localhost:3001/create/heroes?o=christmas&s=fairytale", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, "heroes.png") });
  // фокус-стейт
  await page.click("#masha-name").catch(() => {});
  await page.screenshot({ path: path.join(outDir, "heroes-focus.png"), clip: { x: 380, y: 180, width: 700, height: 620 } });
  await page.goto("http://localhost:3001/create/story?o=christmas&s=webtoon", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, "story.png") });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, "story-dedication.png") });
  await page.goto("http://localhost:3001/preview?o=christmas&s=superhero", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const sheet = await page.$(".order-sheet");
  await sheet.screenshot({ path: path.join(outDir, "preview-order.png") });
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mob.goto("http://localhost:3001/create/heroes?o=christmas&s=fairytale", { waitUntil: "networkidle" });
  await mob.waitForTimeout(700);
  await mob.evaluate(() => window.scrollTo(0, 500));
  await mob.waitForTimeout(300);
  await mob.screenshot({ path: path.join(outDir, "heroes-mobile.png") });
  console.log("Ошибки:", errors.length ? errors : "нет");
  await browser.close();
})();
