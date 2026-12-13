/* eslint-disable no-console */
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const outDir = path.join(__dirname, "../design/review/full-audit");
fs.mkdirSync(outDir, { recursive: true });

const routes = [
  ["landing", "/"],
  ["occasion", "/create/occasion?o=christmas"],
  ["style", "/create/style?o=christmas&s=superhero"],
  ["heroes", "/create/heroes?o=christmas&s=fairytale"],
  ["story", "/create/story?o=christmas&s=webtoon"],
  ["preview", "/preview?o=christmas&s=manga"],
];
const locales = ["", "/en", "/zh"];

async function audit(page) {
  return page.evaluate(() => {
    const problems = [];
    const els = [...document.querySelectorAll("h1, h2, h3, h4, p, a, button, label, span, summary, strong, small")];
    for (const el of els) {
      if (!el.textContent.trim()) continue;
      if (el.closest("details:not([open])")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) continue;
      if (s.overflow === "hidden" && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) {
        if (el.classList.contains("visually-hidden")) continue;
        problems.push(`CLIP ${el.tagName}.${String(el.className).split(" ")[0]} «${el.textContent.trim().replace(/\s+/g, " ").slice(0, 40)}» ${Math.round(r.width)}x${Math.round(r.height)} scroll=${el.scrollWidth}x${el.scrollHeight}`);
      }
      // текст вылезает за пределы вьюпорта
      if (r.right > innerWidth + 1) problems.push(`X-OVER ${el.tagName} «${el.textContent.trim().slice(0, 30)}» right=${Math.round(r.right)} vw=${innerWidth}`);
      if (r.bottom > Math.max(document.documentElement.scrollHeight, innerHeight) + 1) problems.push(`Y-OVER ${el.tagName} «${el.textContent.trim().slice(0, 30)}»`);
    }
    // наложения текста на текст
    const visible = els.filter((el) => {
      if (!el.textContent.trim() || el.closest("details:not([open])")) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const s = getComputedStyle(el);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.3;
    });
    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        const a = visible[i], b = visible[j];
        if (a.contains(b) || b.contains(a)) continue;
        const pa = a.closest("a,button,label,p,h1,h2,h3,summary"), pb = b.closest("a,button,label,p,h1,h2,h3,summary");
        if (pa && pa === pb) continue;
        const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
        const ix = Math.max(0, Math.min(ar.right, br.right) - Math.max(ar.left, br.left));
        const iy = Math.max(0, Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top));
        if (ix > 6 && iy > 6) {
          const nm = (el) => `${el.tagName.toLowerCase()}«${el.textContent.trim().replace(/\s+/g, " ").slice(0, 24)}»`;
          problems.push(`OVERLAP ${nm(a)} × ${nm(b)} [${Math.round(ix)}x${Math.round(iy)}]`);
        }
      }
    }
    return problems.slice(0, 15);
  });
}

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  for (const [w, tag] of [[1440, "d"], [390, "m"]]) {
    for (const loc of locales) {
      for (const [name, route] of routes) {
        const page = await browser.newPage({ viewport: { width: w, height: 850 } });
        try {
          await page.goto(`http://localhost:3001${loc}${route}`, { waitUntil: "networkidle", timeout: 20000 });
          await page.waitForTimeout(500);
          const problems = await audit(page);
          if (problems.length) console.log(`${tag}${w}${loc || "/ru"} ${name}:\n  ${problems.join("\n  ")}`);
          if (loc === "") await page.screenshot({ path: path.join(outDir, `${tag}-${name}.png`) });
        } catch (e) {
          console.log(`${tag}${w}${loc || "/ru"} ${name}: LOAD-FAIL ${String(e).slice(0, 60)}`);
        }
        await page.close();
      }
    }
  }
  console.log("--- аудит завершён (пустые строки = чисто) ---");
  await browser.close();
})();
