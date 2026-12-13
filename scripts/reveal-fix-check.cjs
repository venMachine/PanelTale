/* eslint-disable no-console */
// Проверка исправлений: reveal удалён из Examples/How/Prices, preview без «7 страниц».
// Прокрутка — только page.mouse.wheel (CDP Input.dispatchMouseEvent mouseWheel).
// Видео — Playwright recordVideo в размере viewport (без масштабирования).
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const BASE = "http://localhost:3105";
const outDir = path.join(__dirname, "../design/review/final-reveal-fix");
fs.mkdirSync(path.join(outDir, "frames"), { recursive: true });

const report = { errors: [], checks: [], media: [] };
const note = (name, ok, detail = "") => {
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));

async function settle(page, timeout = 2500) {
  let last = await scrollY(page);
  let stable = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    await page.waitForTimeout(50);
    const y = await scrollY(page);
    if (y === last) { stable += 1; if (stable >= 4) break; } else { stable = 0; last = y; }
  }
}

async function recordScroll(browser, name, w, h) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    recordVideo: { dir: path.join(outDir, "video-tmp"), size: { width: w, height: h } },
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => report.errors.push(`${name} pageerror: ${String(e).slice(0, 160)}`));
  page.on("console", (m) => { if (m.type() === "error") report.errors.push(`${name} console: ${m.text().slice(0, 160)}`); });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await page.mouse.move(w / 2, h / 2);
  let guard = 0;
  while ((await scrollY(page)) < (await page.evaluate(() => document.body.scrollHeight - innerHeight - 5)) && guard++ < 220) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(70);
  }
  await page.waitForTimeout(800);
  guard = 0;
  while ((await scrollY(page)) > 2 && guard++ < 220) {
    await page.mouse.wheel(0, -450);
    await page.waitForTimeout(70);
  }
  await page.waitForTimeout(500);
  await ctx.close();
  const tmp = path.join(outDir, "video-tmp");
  const file = fs.existsSync(tmp) && fs.readdirSync(tmp).find((f) => f.endsWith(".webm"));
  if (file) {
    fs.renameSync(path.join(tmp, file), path.join(outDir, `${name}.webm`));
    fs.rmdirSync(tmp);
    const size = fs.statSync(path.join(outDir, `${name}.webm`)).size;
    report.media.push({ file: `${name}.webm`, viewport: `${w}x${h}`, videoSize: `${w}x${h}`, bytes: size, input: "page.mouse.wheel (CDP mouseWheel)", scaled: false });
    console.log(`video: ${name}.webm (${(size / 1024 / 1024).toFixed(1)} MB)`);
  } else {
    report.errors.push(`${name}: видео не записано`);
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const newPage = async (width, height = 900, extra = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, ...extra });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`pageerror: ${String(e).slice(0, 200)}`));
    page.on("console", (m) => { if (m.type() === "error") report.errors.push(`console: ${m.text().slice(0, 200)}`); });
    return { ctx, page };
  };

  // ---- Видео прокрутки ----
  await recordScroll(browser, "desktop-scroll", 1440, 900);
  await recordScroll(browser, "tablet-scroll", 768, 1024);
  await recordScroll(browser, "mobile-scroll", 390, 844);

  // ---- Контрольные кадры первого входа + отсутствие скрывающих стилей ----
  {
    const { ctx, page } = await newPage(1440);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page.mouse.move(720, 450);
    const wheelTo = async (selector, offset = 650, frame) => {
      let guard = 0;
      while (guard++ < 140) {
        const top = await page.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().top ?? 0, selector);
        if (top < offset) break;
        await page.mouse.wheel(0, 380);
        await page.waitForTimeout(55);
      }
      await page.screenshot({ path: path.join(outDir, "frames", frame) }); // кадр сразу при входе
      await settle(page);
      await page.waitForTimeout(400);
    };
    const assertVisible = async (label, selector, selectors) => {
      const res = await page.evaluate((sels) => sels.map((s) => {
        const el = document.querySelector(s);
        if (!el) return { s, missing: true };
        const cs = getComputedStyle(el);
        return { s, opacity: Number(cs.opacity), clip: cs.clipPath, transform: cs.transform, inline: el.getAttribute("style") ?? "" };
      }), selectors);
      const bad = res.filter((r) => r.missing || r.opacity < 0.99 || (r.clip && r.clip !== "none") || /opacity|clip-path/.test(r.inline));
      note(label, bad.length === 0, bad.length ? JSON.stringify(bad).slice(0, 300) : `${res.length} элементов чисты`);
    };
    await wheelTo(".examples", 700, "entry-examples.png");
    await assertVisible("examples: виден сразу при входе, без скрывающих стилей", ".examples", [".examples__text", ".spread", ".spread .panel"]);
    await wheelTo("#how", 650, "entry-how.png");
    await assertVisible("how: виден сразу при входе", "#how", [".how__reader", ".how__tabs button", ".how__navigation .how__step-text"]);
    await wheelTo("#prices", 500, "entry-prices.png");
    await assertVisible("prices: цена/список/CTA/изображение видны сразу", "#prices", [".offer__price", ".offer__visual", ".offer__list li", ".offer .btn"]);

    // быстрый вход по якорю
    await page.evaluate(() => { location.hash = "#prices"; });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(outDir, "frames", "entry-prices-anchor.png") });
    await assertVisible("prices: виден при мгновенном переходе по якорю", "#prices", [".offer__price", ".offer .btn"]);

    // обратная прокрутка к Examples
    guard: {
      let g = 0;
      while (g++ < 160) {
        const top = await page.evaluate(() => document.querySelector(".examples")?.getBoundingClientRect().top ?? 0);
        if (top > -100 && top < 700) break;
        await page.mouse.wheel(0, -420);
        await page.waitForTimeout(55);
      }
    }
    await page.screenshot({ path: path.join(outDir, "frames", "return-examples.png") });
    await assertVisible("examples: виден при обратной прокрутке", ".examples", [".examples__text", ".spread .panel"]);
    await ctx.close();
  }

  // ---- Preview RU/EN/ZH × 20/100/300 стр + print/digital ----
  const settled = async (page) => {
    await page.waitForFunction(() => {
      const rt = document.querySelector(".route-transition");
      const rtHidden = !rt || getComputedStyle(rt).visibility === "hidden" || !rt.checkVisibility();
      const main = document.querySelector(".wizard__main");
      const op = main ? Number(getComputedStyle(main).opacity) : 1;
      const imgs = [...document.images].filter((i) => i.checkVisibility());
      return rtHidden && op > 0.95 && imgs.every((i) => i.complete && i.naturalWidth > 0);
    }, { timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
  };
  const combos = [["superhero", 20], ["manga", 100], ["webtoon", 300]];
  for (const [loc, prefix] of [["ru", ""], ["en", "/en"], ["zh", "/zh"]]) {
    for (const [style, pages] of combos) {
      const { ctx, page } = await newPage(1440);
      await page.goto(`${BASE}${prefix}/preview?o=anniversary&s=${style}&p=${pages}&f=print`, { waitUntil: "networkidle" });
      await settled(page);
      const state = await page.evaluate(() => ({
        lead: document.querySelector(".wizard__head .lead")?.textContent ?? "",
        locked: document.querySelector(".locked-leaves__title p")?.textContent ?? "",
        price: document.querySelector(".format-option--selected .format-option__price")?.textContent ?? "",
        pay: document.querySelector(".pay")?.textContent ?? "",
        url: location.search,
      }));
      const noFixed7 = !/7|７|七/.test(state.lead + state.locked);
      const rightPrice = state.price.replace(/[\s,]/g, "").includes("3000");
      note(`preview ${loc} ${style}/${pages} print: текст без «7 страниц», цена 3000`, noFixed7 && rightPrice, state.lead.slice(0, 90));
      await page.screenshot({ path: path.join(outDir, "frames", `preview-${loc}-${style}-${pages}-print.png`) });
      // digital: клик мышью, f обновляется без потери параметров
      await page.click(".format-option >> nth=1");
      await page.waitForTimeout(400);
      const dig = await page.evaluate(() => ({ url: location.search, pay: document.querySelector(".pay")?.textContent ?? "" }));
      note(`preview ${loc} ${style}/${pages}: digital переключается, p=${pages} сохранён`, /f=digital/.test(dig.url) && dig.url.includes(`p=${pages}`) && dig.url.includes(`s=${style}`) && dig.pay.replace(/[\s,]/g, "").includes("1199"));
      await page.screenshot({ path: path.join(outDir, "frames", `preview-${loc}-${style}-${pages}-digital.png`) });
      await ctx.close();
    }
  }

  // ---- Story и preview устоявшиеся кадры + o/s/p/f цепочка ----
  {
    const { ctx, page } = await newPage(1440);
    await page.goto(`${BASE}/create/story?o=christmas&s=webtoon&p=300&f=digital`, { waitUntil: "networkidle" });
    await settled(page);
    const storyNote = await page.$eval(".storyboard__head p", (el) => el.textContent.trim());
    note("story: подпись «Демо: 8 ключевых сцен» сохранена", /демо|demo|演示/i.test(storyNote), storyNote);
    await page.screenshot({ path: path.join(outDir, "frames", "story-settled.png") });
    const next = async () => page.click((await page.isVisible(".wizard-edge--next")) ? ".wizard-edge--next" : ".wizard-nav__next");
    await next();
    await page.waitForURL(/\/preview/, { timeout: 8000 });
    await settled(page);
    note("story→preview: o/s/p/f сохранены", /o=christmas/.test(page.url()) && /s=webtoon/.test(page.url()) && /p=300/.test(page.url()) && /f=digital/.test(page.url()), page.url().split("?")[1]);
    await page.screenshot({ path: path.join(outDir, "frames", "preview-settled.png") });
    await page.click(".wizard__back-link");
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    note("preview→story «назад»: query сохранён", /p=300/.test(page.url()) && /f=digital/.test(page.url()), page.url().split("?")[1]);
    await ctx.close();
  }

  console.log("\nerrors:", report.errors.length ? report.errors : "нет");
  report.checkCount = report.checks.length;
  report.ok = report.checks.every((c) => c.ok) && report.errors.length === 0;
  fs.writeFileSync(path.join(outDir, "checks.json"), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(`checks: ${report.checkCount}, result: ${report.ok ? "ALL PASS" : "HAS FAILURES"}`);
  process.exit(report.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
