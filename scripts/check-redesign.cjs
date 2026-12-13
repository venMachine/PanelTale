/* eslint-disable no-console */
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const outDir = path.join(__dirname, "../design/review/studio-redesign");
fs.mkdirSync(outDir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 150)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 150)); });
  const shots = [
    ["occasion", "http://localhost:3001/create/occasion?o=christmas"],
    ["style", "http://localhost:3001/create/style?o=christmas&s=superhero"],
    ["heroes", "http://localhost:3001/create/heroes?o=christmas&s=fairytale"],
    ["story", "http://localhost:3001/create/story?o=christmas&s=webtoon"],
    ["preview", "http://localhost:3001/preview?o=christmas&s=superhero"],
  ];
  for (const [name, url] of shots) {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const nav = await page.evaluate(() => ({
      bottomNavVisible: Boolean(document.querySelector(".wizard-nav") && getComputedStyle(document.querySelector(".wizard-nav")).display !== "none"),
      edges: [...document.querySelectorAll(".wizard-edge")].map((el) => getComputedStyle(el).display),
    }));
    console.log(name, JSON.stringify(nav));
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  }
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mob.goto(shots[2][1], { waitUntil: "networkidle" });
  await mob.waitForTimeout(700);
  await mob.evaluate(() => window.scrollTo(0, 400));
  await mob.waitForTimeout(300);
  await mob.screenshot({ path: path.join(outDir, "heroes-mobile.png") });
  console.log("Ошибки:", errors.length ? errors : "нет");
  await browser.close();
})();
