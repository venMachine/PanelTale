/* eslint-disable no-console */
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const pages = [
    ["occasion", "http://localhost:3001/create/occasion?o=christmas"],
    ["style", "http://localhost:3001/create/style?o=christmas&s=superhero"],
    ["heroes", "http://localhost:3001/create/heroes?o=christmas&s=superhero"],
    ["story", "http://localhost:3001/create/story?o=christmas&s=superhero"],
    ["preview", "http://localhost:3001/preview?o=christmas&s=superhero"],
    ["preview-manga", "http://localhost:3001/preview?o=christmas&s=manga"],
  ];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  for (const [name, url] of pages) {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);
    const report = await page.evaluate(() => {
      return [...document.images].map((img) => {
        const r = img.getBoundingClientRect();
        if (r.width < 20 || r.height < 20) return null;
        const fit = getComputedStyle(img).objectFit;
        const box = r.width / r.height;
        const nat = img.naturalWidth / img.naturalHeight;
        const diff = Math.abs(box / nat - 1);
        return fit === "cover" && diff > 0.03
          ? `${img.className || img.src.split("/").pop()} box=${box.toFixed(3)} nat=${nat.toFixed(3)} crop=${(diff * 100).toFixed(0)}% ctx=${img.closest("[class*='backdrop'],[class*='foreground'],[class*='world'],[class*='panel'],[class*='book'],[class*='page'],[class*='hero']")?.className ?? "?"}`
          : null;
      }).filter(Boolean);
    });
    console.log(name, report.length ? report : "обрезки нет");
  }
  await browser.close();
})();
