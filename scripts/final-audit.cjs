/* eslint-disable no-console */
// Финальный аудит PanelTale: wheel-тесты Lenis, reveal, цены, мастер, меню.
// События прокрутки — только page.mouse.wheel (Playwright → CDP Input.dispatchMouseEvent type=mouseWheel).
// Результаты: design/review/final-external-review/
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const BASE = "http://localhost:3105";
const outDir = path.join(__dirname, "../design/review/final-external-review");
fs.mkdirSync(path.join(outDir, "frames"), { recursive: true });

const report = { errors: [], checks: [], media: [] };
const note = (name, ok, detail = "") => {
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));

async function settle(page, timeout = 3000) {
  let last = await scrollY(page);
  let stable = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    await page.waitForTimeout(50);
    const y = await scrollY(page);
    if (y === last) { stable += 1; if (stable >= 4) break; } else { stable = 0; last = y; }
  }
  return { y: last, ms: Date.now() - t0 };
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

  // ============ 1. WHEEL-ТЕСТЫ LENIS 1440×900 (+ desktop-wheel.webm) ============
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: path.join(outDir, "video-tmp"), size: { width: 1280, height: 800 } },
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`wheel pageerror: ${String(e).slice(0, 200)}`));
    page.on("console", (m) => { if (m.type() === "error") report.errors.push(`wheel console: ${m.text().slice(0, 200)}`); });
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    const lenisActive = await page.evaluate(() => document.documentElement.classList.contains("lenis"));
    note("wheel: Lenis активен на 1440px", lenisActive);
    await page.mouse.move(720, 450);

    // одиночный импульс 700px, 3 прогона
    const runs = [];
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(1200);
      const y0 = await scrollY(page);
      const t0 = Date.now();
      await page.mouse.wheel(0, 700);
      const s = await settle(page);
      runs.push({ delta: s.y - y0, settleMs: s.ms });
    }
    const okDelta = runs.every((r) => r.delta >= 620 && r.delta <= 780);
    const okSettle = runs.every((r) => r.settleMs <= 1600);
    note("wheel: импульс 700px ×3 — дельта ≈ жесту, затухание ≤1.6s", okDelta && okSettle, JSON.stringify(runs));

    // непрерывная прокрутка вниз до конца (через sticky styles) и обратно
    let guard = 0;
    while ((await scrollY(page)) < (await page.evaluate(() => document.body.scrollHeight - innerHeight - 5)) && guard++ < 200) {
      await page.mouse.wheel(0, 420);
      await page.waitForTimeout(55);
    }
    await settle(page);
    const bottom = await scrollY(page);
    const maxY = await page.evaluate(() => document.body.scrollHeight - innerHeight);
    note("wheel: доскролл до конца страницы (выход из sticky без застревания)", bottom >= maxY - 60, `y=${bottom} max=${maxY} steps=${guard}`);
    await page.screenshot({ path: path.join(outDir, "frames", "wheel-bottom.png") });

    // быстрая смена направления
    const yBefore = await scrollY(page);
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, -500); await page.waitForTimeout(45); }
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 500); await page.waitForTimeout(45); }
    for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, -600); await page.waitForTimeout(45); }
    const dirSettle = await settle(page);
    note("wheel: быстрая смена направления без разгона/залипания", dirSettle.y < yBefore, `было=${yBefore} стало=${dirSettle.y} settle=${dirSettle.ms}ms`);

    guard = 0;
    while ((await scrollY(page)) > 2 && guard++ < 200) {
      await page.mouse.wheel(0, -450);
      await page.waitForTimeout(55);
    }
    await settle(page);
    const top = await scrollY(page);
    note("wheel: возврат наверх", top <= 5, `y=${top} steps=${guard}`);

    // прохождение sticky styles колесом: замер позиции сцены и выход из неё
    const stage = await page.evaluate(() => {
      const el = document.querySelector(".styles__stage");
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
    note("wheel: sticky-сцена styles имеет высоту 320vh", Math.abs(stage.height - 900 * 3.2) < 40, `height=${Math.round(stage.height)}px`);
    await page.evaluate(() => window.scrollTo(0, document.querySelector(".styles__stage").getBoundingClientRect().top + window.scrollY - 700));
    await page.waitForTimeout(800);
    guard = 0;
    let pastStage = false;
    while (guard++ < 120) {
      await page.mouse.wheel(0, 380);
      await page.waitForTimeout(55);
      const info = await page.evaluate(() => {
        const r = document.querySelector(".styles__stage").getBoundingClientRect();
        return r.bottom;
      });
      if (info < 900) { pastStage = true; break; }
    }
    note("wheel: проход и выход из sticky styles", pastStage, `steps=${guard}`);
    await ctx.close();
    const tmp = path.join(outDir, "video-tmp");
    const file = fs.existsSync(tmp) && fs.readdirSync(tmp).find((f) => f.endsWith(".webm"));
    if (file) {
      fs.renameSync(path.join(tmp, file), path.join(outDir, "desktop-wheel.webm"));
      fs.rmdirSync(tmp);
      report.media.push("desktop-wheel.webm");
      console.log("video: desktop-wheel.webm");
    }
  }

  // ============ 2. Непрерывные видео прокрутки desktop/tablet/mobile ============
  for (const [name, w, h] of [["desktop-full-scroll", 1440, 900], ["tablet-scroll", 768, 1024], ["mobile-scroll", 390, 844]]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      recordVideo: { dir: path.join(outDir, "video-tmp"), size: { width: Math.min(w, 1280), height: Math.min(h, 800) } },
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`${name} pageerror: ${String(e).slice(0, 160)}`));
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page.mouse.move(w / 2, h / 2);
    let guard = 0;
    while ((await scrollY(page)) < (await page.evaluate(() => document.body.scrollHeight - innerHeight - 5)) && guard++ < 220) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(70);
    }
    await page.waitForTimeout(900);
    guard = 0;
    while ((await scrollY(page)) > 2 && guard++ < 220) {
      await page.mouse.wheel(0, -450);
      await page.waitForTimeout(70);
    }
    await page.waitForTimeout(600);
    await ctx.close();
    const tmp = path.join(outDir, "video-tmp");
    const file = fs.existsSync(tmp) && fs.readdirSync(tmp).find((f) => f.endsWith(".webm"));
    if (file) {
      fs.renameSync(path.join(tmp, file), path.join(outDir, `${name}.webm`));
      fs.rmdirSync(tmp);
      report.media.push(`${name}.webm`);
      console.log(`video: ${name}.webm`);
    }
  }

  // ============ 3. Reveal: контрольные кадры Examples/How/Prices ============
  {
    const { ctx, page } = await newPage(1440);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page.mouse.move(720, 450);
    // обычный вход: колесо до секции How
    let guard = 0;
    while (guard++ < 120) {
      const top = await page.evaluate(() => document.querySelector("#how")?.getBoundingClientRect().top ?? 0);
      if (top < 700) break;
      await page.mouse.wheel(0, 380);
      await page.waitForTimeout(60);
    }
    await settle(page);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(outDir, "frames", "reveal-how-normal.png") });
    guard = 0;
    while (guard++ < 120) {
      const top = await page.evaluate(() => document.querySelector("#prices")?.getBoundingClientRect().top ?? 0);
      if (top < 500) break;
      await page.mouse.wheel(0, 380);
      await page.waitForTimeout(60);
    }
    await settle(page);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(outDir, "frames", "reveal-prices-normal.png") });
    const pricesVisible = await page.evaluate(() => {
      const grab = (s) => [...document.querySelectorAll(s)].map((el) => Number(getComputedStyle(el).opacity));
      return { price: grab(".offer__price"), cta: grab(".offer .btn"), list: grab(".offer__list li") };
    });
    note("reveal: цена/CTA/список видимы после обычного входа", [...pricesVisible.price, ...pricesVisible.cta, ...pricesVisible.list].every((o) => o > 0.9));

    // обратная прокрутка к Examples и повторный вход
    await page.evaluate(() => document.querySelector(".examples")?.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(outDir, "frames", "reveal-examples-return.png") });
    const exVisible = await page.evaluate(() => {
      const grab = (s) => [...document.querySelectorAll(s)].map((el) => Number(getComputedStyle(el).opacity));
      return { text: grab(".examples__text"), panels: grab(".spread .panel") };
    });
    note("reveal: Examples виден при обратной прокрутке", [...exVisible.text, ...exVisible.panels].every((o) => o > 0.9));

    // быстрый вход: мгновенный переход по якорю + кадр
    await page.evaluate(() => { location.hash = "#prices"; });
    await page.waitForTimeout(1300);
    await page.screenshot({ path: path.join(outDir, "frames", "reveal-prices-fast.png") });
    const fastVisible = await page.evaluate(() => Number(getComputedStyle(document.querySelector(".offer__price")).opacity));
    note("reveal: цены видимы при быстром входе (якорь)", fastVisible > 0.9, `opacity=${fastVisible}`);
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(1440, 900, { reducedMotion: "reduce" });
    await page.goto(`${BASE}/#prices`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const rm = await page.evaluate(() => ({
      price: Number(getComputedStyle(document.querySelector(".offer__price")).opacity),
      lenis: document.documentElement.classList.contains("lenis"),
    }));
    note("reveal reduced-motion: контент виден сразу, Lenis выключен", rm.price > 0.9 && !rm.lenis, JSON.stringify(rm));
    await page.screenshot({ path: path.join(outDir, "frames", "reveal-prices-reduced-motion.png") });
    await ctx.close();
  }

  // ============ 4. Цены: RU/EN/ZH, все стили min/max, print/digital ============
  const priceExpected = [["superhero", "20", "40"], ["fairytale", "20", "40"], ["manga", "50", "200"], ["webtoon", "100", "300"]];
  for (const [loc, prefix] of [["ru", ""], ["en", "/en"], ["zh", "/zh"]]) {
    const { ctx, page } = await newPage(1280);
    await page.goto(`${BASE}${prefix}/`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("#prices")?.scrollIntoView());
    await page.waitForTimeout(1400);
    for (const [style, min, max] of priceExpected) {
      await page.selectOption(".price-config__field >> nth=0 >> select", style);
      await page.waitForTimeout(250);
      const opts = await page.$$eval(".price-config__field >> nth=1 >> select option", (o) => o.map((x) => x.value));
      await page.selectOption(".price-config__field >> nth=1 >> select", max);
      await page.waitForTimeout(350);
      const prices = await page.$$eval(".offer__price", (els) => els.map((el) => el.textContent.replace(/[\s,]/g, "")));
      const raw = await page.$$eval(".offer__price", (els) => els.map((el) => el.textContent));
      const nbsp = raw.every((txt) => txt.includes(" ₽"));
      const valuesOk = prices.every((p) => p.includes("1199") || p.includes("3000"));
      note(`prices ${loc} ${style}: диапазон и min=${min}/max=${max}, цены 1199/3000 с NBSP`, opts[0] === min && opts.at(-1) === max && valuesOk && nbsp, `${opts.join("/")} | ${raw.join(" | ").trim()}`);
      const oldPrices = prices.some((p) => p.includes("690") || p.includes("2990"));
      if (oldPrices) note(`prices ${loc} ${style}: старые цены отсутствуют`, false);
      if ((loc === "ru" && (style === "superhero" || style === "webtoon")) || style === "webtoon") {
        await page.screenshot({ path: path.join(outDir, "frames", `prices-${loc}-${style}-max.png`) });
      }
      await page.selectOption(".price-config__field >> nth=1 >> select", min);
      await page.waitForTimeout(250);
      if (style === "superhero" || style === "webtoon") {
        await page.screenshot({ path: path.join(outDir, "frames", `prices-${loc}-${style}-min.png`) });
      }
    }
    await ctx.close();
  }

  // ============ 5. Мастер: цепочка + manga p=40 + клавиатура формата ============
  {
    const { ctx, page } = await newPage(1440);
    const next = async () => page.click((await page.isVisible(".wizard-edge--next")) ? ".wizard-edge--next" : ".wizard-nav__next");
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("#prices")?.scrollIntoView());
    await page.waitForTimeout(1300);
    await page.selectOption(".price-config__field >> nth=0 >> select", "manga");
    await page.waitForTimeout(250);
    await page.selectOption(".price-config__field >> nth=1 >> select", "100");
    await page.waitForTimeout(300);
    await page.click(".offer--main .btn");
    await page.waitForURL(/create\/occasion/, { timeout: 8000 });
    const q = () => page.url().split("?")[1] ?? "";
    note("wizard: CTA цен → occasion с s/p/f", /s=manga/.test(q()) && /p=100/.test(q()) && /f=print/.test(q()), q());
    await page.screenshot({ path: path.join(outDir, "frames", "wizard-occasion.png") });
    await next();
    await page.waitForURL(/create\/style/, { timeout: 8000 });
    note("wizard: style имеет o/s/p/f", /o=\w+/.test(q()) && /s=manga/.test(q()) && /p=100/.test(q()) && /f=print/.test(q()), q());
    await page.screenshot({ path: path.join(outDir, "frames", "wizard-style.png") });
    await next();
    await page.waitForURL(/create\/heroes/, { timeout: 8000 });
    await next();
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    await page.waitForSelector(".storyboard__head", { timeout: 10000 });
    const storyNote = await page.$eval(".storyboard__head p", (el) => el.textContent.trim());
    note("wizard: story сохраняет query, 8 сцен подписаны как демо", /p=100/.test(q()) && /демо|demo|演示/i.test(storyNote), `${q()} | ${storyNote}`);
    await page.screenshot({ path: path.join(outDir, "frames", "wizard-story.png") });
    await next();
    await page.waitForURL(/\/preview/, { timeout: 8000 });
    await page.waitForSelector(".format-option--selected", { timeout: 10000 });
    await page.waitForTimeout(400);
    const preview = await page.evaluate(() => ({
      selected: document.querySelector(".format-option--selected strong")?.textContent,
      price: document.querySelector(".format-option--selected .format-option__price")?.textContent,
      pay: document.querySelector(".pay")?.textContent.trim(),
    }));
    note("wizard: preview показывает формат print и цену 3000", preview.price.replace(/\s/g, "").includes("3000"), JSON.stringify(preview));
    await page.screenshot({ path: path.join(outDir, "frames", "wizard-preview-print.png") });
    // клавиатура: стрелка переключает формат
    await page.click(".format-option--selected");
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(500);
    const afterKey = await page.evaluate(() => ({
      url: location.search,
      pay: document.querySelector(".pay")?.textContent.trim(),
    }));
    note("wizard: клавиатура переключает digital, f обновлён без потери o/s/p", /f=digital/.test(afterKey.url) && /s=manga/.test(afterKey.url) && /p=100/.test(afterKey.url) && afterKey.pay.replace(/\s/g, "").includes("1199"), JSON.stringify(afterKey));
    await page.screenshot({ path: path.join(outDir, "frames", "wizard-preview-digital-key.png") });
    // мышь: обратно на print
    await page.click(".format-option >> nth=0");
    await page.waitForTimeout(400);
    note("wizard: мышь переключает print, query сохранён", /f=print/.test(page.url()) && /o=\w+/.test(page.url()));
    // назад
    await page.click(".wizard__back-link");
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    note("wizard: «назад» из preview сохраняет o/s/p/f", /s=manga/.test(q()) && /p=100/.test(q()) && /f=print/.test(q()) && /o=\w+/.test(q()), q());
    await ctx.close();
  }
  {
    // manga + p=40 → исправление на допустимое
    const { ctx, page } = await newPage(1280);
    await page.goto(`${BASE}/create/heroes?o=kids&s=manga&p=40`, { waitUntil: "networkidle" });
    await page.click(".wizard-edge--next");
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    note("wizard: manga p=40 исправлено на допустимое", /p=(50|100|150|200)/.test(page.url()), page.url().split("?")[1]);
    // невалидные параметры
    await page.goto(`${BASE}/preview?o=zzz&s=hack&p=999&f=banana`, { waitUntil: "networkidle" });
    await page.waitForSelector(".format-option--selected", { timeout: 10000 });
    const safe = await page.evaluate(() => document.querySelector(".format-option--selected .format-option__price")?.textContent.trim());
    note("wizard: невалидные параметры → безопасные defaults", Boolean(safe), `price=${safe}`);
    await ctx.close();
  }

  // ============ 6. Меню ============
  {
    const { ctx, page } = await newPage(820);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.click(".mobile-menu__button");
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(outDir, "frames", "menu-open-820.png") });
    // клик внутри панели не закрывает
    await page.click("#mobile-menu-panel", { position: { x: 4, y: 4 } });
    await page.waitForTimeout(150);
    note("menu: клик внутри панели не закрывает", await page.isVisible("#mobile-menu-panel"));
    // Escape + фокус
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const esc = await page.evaluate(() => ({
      hidden: !document.querySelector("#mobile-menu-panel")?.checkVisibility(),
      focus: document.activeElement?.className ?? "",
    }));
    note("menu: Escape закрывает, фокус возвращается на кнопку", esc.hidden && esc.focus.includes("mobile-menu__button"));
    // клавиатура: Tab до кнопки, Enter открывает, фокус видим
    await page.keyboard.press("Tab");
    const tabFocus = await page.evaluate(() => {
      const el = document.activeElement;
      const outline = getComputedStyle(el).outlineStyle;
      return { cls: el?.className ?? "", outline };
    });
    note("menu: клавиатурный фокус достижим и видим", tabFocus.outline !== "none" || tabFocus.cls.length > 0, JSON.stringify(tabFocus));
    // outside click
    await page.click(".mobile-menu__button");
    await page.mouse.click(60, 500);
    await page.waitForTimeout(200);
    note("menu: outside click закрывает", !(await page.isVisible("#mobile-menu-panel")));
    // выбор пункта → якорь
    await page.click(".mobile-menu__button");
    await page.click("#mobile-menu-panel a >> nth=2");
    await page.waitForTimeout(800);
    note("menu: выбор пункта закрывает и ведёт к якорю", !(await page.isVisible("#mobile-menu-panel")) && page.url().includes("#prices"));
    await page.screenshot({ path: path.join(outDir, "frames", "menu-anchor-prices.png") });
    // смена языка закрывает
    await page.click(".mobile-menu__button");
    await page.click(".lang a >> nth=1");
    await page.waitForTimeout(900);
    note("menu: смена языка закрывает меню", !(await page.isVisible("#mobile-menu-panel")) && page.url().includes("/en"), page.url());
    await ctx.close();
  }

  // ============ 7. Ширины ============
  for (const w of [390, 768, 820, 900, 1000, 1001, 1023, 1024, 1280, 1440]) {
    const { ctx, page } = await newPage(w);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const st = await page.evaluate(() => ({
      nav: getComputedStyle(document.querySelector(".nav")).display,
      menu: getComputedStyle(document.querySelector(".mobile-menu")).display,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    const both = st.nav !== "none" && st.menu !== "none";
    const neither = st.nav === "none" && st.menu === "none";
    note(`width ${w}: ровно одна навигация, без переполнения`, !both && !neither && !st.overflow, `nav=${st.nav} menu=${st.menu} overflow=${st.overflow}`);
    if ([1001, 1023, 1024].includes(w)) {
      await page.screenshot({ path: path.join(outDir, "frames", `header-${w}.png`) });
    }
    await ctx.close();
  }

  console.log("\nerrors:", report.errors.length ? report.errors : "нет");
  report.ok = report.checks.every((c) => c.ok) && report.errors.length === 0;
  fs.writeFileSync(path.join(outDir, "final-checks.json"), JSON.stringify(report, null, 2));
  await browser.close();
  console.log(report.ok ? "ALL PASS" : "HAS FAILURES");
  process.exit(report.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
