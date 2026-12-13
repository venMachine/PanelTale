/* eslint-disable no-console */
// Проверка консистентности главной и мастера PanelTale после правок.
// Результаты: design/review/main-site-consistency/
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright-core");

const exe = path.join(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe");
const BASE = "http://localhost:3105";
const outDir = path.join(__dirname, "../design/review/main-site-consistency");
fs.mkdirSync(outDir, { recursive: true });

const report = { errors: [], checks: [], screenshots: [] };
const note = (name, ok, detail = "") => {
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: true });

  const newPage = async (width, height = 900, extra = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, ...extra });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.errors.push(`pageerror: ${String(e).slice(0, 200)}`));
    page.on("console", (m) => { if (m.type() === "error") report.errors.push(`console: ${m.text().slice(0, 200)}`); });
    return { ctx, page };
  };
  const shot = async (page, name) => {
    const file = `${name}.png`;
    await page.screenshot({ path: path.join(outDir, file) });
    report.screenshots.push(file);
  };

  // --- 1. Desktop: главная сверху вниз и обратно, reveal-видимость ---
  {
    const { ctx, page } = await newPage(1440);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await shot(page, "desktop-before-top");
    // медленная прокрутка вниз до конца
    await page.evaluate(async () => {
      const h = document.body.scrollHeight;
      for (let y = 0; y <= h; y += 350) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    });
    await page.waitForTimeout(900);
    // обратно наверх и снова вниз к секциям — контент не должен пропадать
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector("#how")?.scrollIntoView());
    await page.waitForTimeout(1500);
    const howVisible = await page.evaluate(() => {
      const els = document.querySelectorAll(".how__tabs button, .how__step-text, .how__reader");
      return [...els].filter((el) => getComputedStyle(el).visibility !== "hidden" && Number(getComputedStyle(el).opacity) > 0.05).length;
    });
    note("how: контент виден после прокрутки вниз-вверх", howVisible > 0, `${howVisible} элементов`);
    await shot(page, "desktop-after-how-returned");

    await page.evaluate(() => document.querySelector("#prices")?.scrollIntoView());
    await page.waitForTimeout(1500);
    const pricesState = await page.evaluate(() => {
      const grab = (sel) => [...document.querySelectorAll(sel)].map((el) => Number(getComputedStyle(el).opacity));
      return {
        price: grab(".offer__price"),
        list: grab(".offer__list li"),
        cta: grab(".offer .btn"),
        text: document.querySelector(".offer__price")?.textContent ?? "",
      };
    });
    note("prices: цена/список/CTA видимы", pricesState.price.every((o) => o > 0.9) && pricesState.list.every((o) => o > 0.9) && pricesState.cta.every((o) => o > 0.9), pricesState.text.replace(/\s+/g, " "));
    const nbsp = await page.evaluate(() => [...document.querySelectorAll(".offer__price")].map((el) => / ₽/.test(el.textContent) || el.textContent.includes(" ₽")));
    note("prices: число и ₽ неразрывны", nbsp.every(Boolean));
    await shot(page, "desktop-after-prices");

    // быстрая прокрутка к Examples
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelector(".examples")?.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(1600);
    const examplesState = await page.evaluate(() => {
      const grab = (sel) => [...document.querySelectorAll(sel)].map((el) => Number(getComputedStyle(el).opacity));
      return { text: grab(".examples__text"), panels: grab(".spread .panel") };
    });
    note("examples: текст и панели видимы при быстрой прокрутке", examplesState.text.every((o) => o > 0.9) && examplesState.panels.every((o) => o > 0.9));
    await shot(page, "desktop-after-examples-fast");
    await ctx.close();
  }

  // --- 2. Ширины: скриншоты главной ---
  for (const w of [390, 768, 820, 900, 1000, 1001, 1023, 1024, 1280, 1440]) {
    const { ctx, page } = await newPage(w);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(900);
    const navState = await page.evaluate(() => ({
      nav: getComputedStyle(document.querySelector(".nav")).display,
      menu: getComputedStyle(document.querySelector(".mobile-menu")).display,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    const bothVisible = navState.nav !== "none" && navState.menu !== "none";
    note(`width ${w}: навигация без конфликта`, !bothVisible && !navState.overflowX, `nav=${navState.nav} menu=${navState.menu} overflowX=${navState.overflowX}`);
    await shot(page, `width-${w}`);
    await ctx.close();
  }

  // --- 3. Меню: открытие, Escape, outside click, выбор пункта ---
  {
    const { ctx, page } = await newPage(820);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.click(".mobile-menu__button");
    await page.waitForTimeout(200);
    note("меню: открывается", await page.isVisible("#mobile-menu-panel"));
    await shot(page, "menu-open-tablet");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const afterEsc = await page.evaluate(() => ({
      hidden: !document.querySelector("#mobile-menu-panel")?.checkVisibility(),
      focus: document.activeElement?.className,
    }));
    note("меню: Escape закрывает и возвращает фокус", afterEsc.hidden && String(afterEsc.focus).includes("mobile-menu__button"));
    await page.click(".mobile-menu__button");
    await page.mouse.click(50, 500);
    await page.waitForTimeout(200);
    note("меню: outside click закрывает", !(await page.isVisible("#mobile-menu-panel")));
    await page.click(".mobile-menu__button");
    await page.click("#mobile-menu-panel a >> nth=2");
    await page.waitForTimeout(700);
    note("меню: закрывается после выбора пункта", !(await page.isVisible("#mobile-menu-panel")) && page.url().includes("#prices"));
    await ctx.close();
  }

  // --- 4. Цены RU/EN/ZH, максимальные страницы, CTA передаёт конфигурацию ---
  for (const [loc, prefix] of [["ru", ""], ["en", "/en"], ["zh", "/zh"]]) {
    const { ctx, page } = await newPage(1280);
    await page.goto(`${BASE}${prefix}/`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("#prices")?.scrollIntoView());
    await page.waitForTimeout(1400);
    // максимальные страницы: webtoon 300
    await page.selectOption(".price-config__field >> nth=0 >> select", "webtoon");
    await page.waitForTimeout(300);
    const opts = await page.$$eval(".price-config__field >> nth=1 >> select option", (o) => o.map((x) => x.value));
    await page.selectOption(".price-config__field >> nth=1 >> select", "300");
    await page.waitForTimeout(500);
    const prices = await page.$$eval(".offer__price", (els) => els.map((el) => el.textContent.trim()));
    const ctaHref = await page.$eval(".offer--main .btn", (el) => el.getAttribute("href"));
    note(`prices ${loc}: webtoon 300 стр, цены`, prices.every((p) => /(1.?199|3.?000)/.test(p.replace(/\s/g, ""))), prices.join(" | "));
    note(`prices ${loc}: CTA несёт s/p/f`, /s=webtoon/.test(ctaHref) && /p=300/.test(ctaHref) && /f=print/.test(ctaHref), ctaHref);
    note(`prices ${loc}: диапазоны страниц webtoon`, JSON.stringify(opts) === JSON.stringify(["100", "200", "300"]), opts.join(","));
    await shot(page, `prices-${loc}-webtoon-300`);
    await ctx.close();
  }

  // --- 5. Мастер: цепочка цены → occasion → style → heroes → story → preview → назад ---
  {
    const { ctx, page } = await newPage(1440);
    const next = async () => {
      const sel = (await page.isVisible(".wizard-edge--next")) ? ".wizard-edge--next" : ".wizard-nav__next";
      await page.click(sel);
    };
    await page.goto(`${BASE}/create/occasion?s=webtoon&p=300&f=digital`, { waitUntil: "networkidle" });
    await next();
    await page.waitForURL(/create\/style/, { timeout: 8000 });
    note("wizard: occasion→style сохраняет query", /s=webtoon/.test(page.url()) && /p=300/.test(page.url()) && /f=digital/.test(page.url()) && /o=/.test(page.url()), page.url().split("?")[1]);
    await shot(page, "wizard-style");
    await next();
    await page.waitForURL(/create\/heroes/, { timeout: 8000 });
    await shot(page, "wizard-heroes");
    await next();
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    note("wizard: story сохраняет query", /s=webtoon/.test(page.url()) && /p=300/.test(page.url()) && /f=digital/.test(page.url()));
    await page.waitForSelector(".storyboard__head", { timeout: 10000 });
    const storyboardNote = await page.$eval(".storyboard__head p", (el) => el.textContent.trim());
    note("story: 8 сцен помечены как демо", /демо|demo|演示/i.test(storyboardNote), storyboardNote);
    await shot(page, "wizard-story");
    await next();
    await page.waitForURL(/\/preview/, { timeout: 8000 });
    await page.waitForSelector(".format-option--selected", { timeout: 10000 });
    await page.waitForTimeout(400);
    const formatState = await page.evaluate(() => ({
      selected: document.querySelector(".format-option--selected strong")?.textContent,
      price: document.querySelector(".format-option--selected .format-option__price")?.textContent,
      pay: document.querySelector(".pay")?.textContent.trim(),
    }));
    note("preview: формат digital из query, цена 1199", /цифров/i.test(formatState.selected ?? "") && formatState.price.replace(/\s/g, "").includes("1199"), JSON.stringify(formatState));
    await shot(page, "wizard-preview-digital");
    // переключение print/digital
    await page.click(".format-option >> nth=0");
    await page.waitForTimeout(400);
    const afterSwitch = await page.evaluate(() => ({
      url: location.search,
      pay: document.querySelector(".pay")?.textContent.trim(),
    }));
    note("preview: переключение на print обновляет f и цену", /f=print/.test(afterSwitch.url) && afterSwitch.pay.replace(/\s/g, "").includes("3000"), JSON.stringify(afterSwitch));
    // назад
    await page.click(".wizard__back-link");
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    note("preview→story: query сохранён", /p=300/.test(page.url()) && /f=print/.test(page.url()) && /s=webtoon/.test(page.url()), page.url().split("?")[1]);
    await ctx.close();
  }

  // --- 6. Невалидные query-параметры ---
  {
    const { ctx, page } = await newPage(1280);
    await page.goto(`${BASE}/preview?o=xxx&s=hack&p=999&f=vip`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const safe = await page.evaluate(() => ({
      price: document.querySelector(".format-option--selected .format-option__price")?.textContent.trim(),
      img: Boolean(document.querySelector(".book-page--cover img")),
      errors: 0,
    }));
    note("preview: невалидные параметры → безопасные defaults", Boolean(safe.price) && safe.img, JSON.stringify(safe));
    await page.goto(`${BASE}/create/heroes?o=kids&s=manga&p=40`, { waitUntil: "networkidle" });
    await page.click(".wizard-edge--next");
    await page.waitForURL(/create\/story/, { timeout: 8000 });
    note("wizard: p=40 для manga заменён допустимым", /p=(50|100|150|200)/.test(page.url()), page.url().split("?")[1]);
    await ctx.close();
  }

  // --- 7. Reduced-motion ---
  {
    const { ctx, page } = await newPage(1280, 900, { reducedMotion: "reduce" });
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("#prices")?.scrollIntoView());
    await page.waitForTimeout(400);
    const vis = await page.evaluate(() => {
      const grab = (sel) => [...document.querySelectorAll(sel)].every((el) => Number(getComputedStyle(el).opacity) > 0.9 && !el.checkVisibility || Number(getComputedStyle(el).opacity) > 0.9);
      return { price: grab(".offer__price"), list: grab(".offer__list li"), examples: grab(".examples__text") };
    });
    note("reduced-motion: контент виден сразу", vis.price && vis.list);
    await shot(page, "reduced-motion-prices");
    await ctx.close();
  }

  // --- 8. Мобильная главная + меню ---
  {
    const { ctx, page } = await newPage(390, 844);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await page.click(".mobile-menu__button");
    await page.waitForTimeout(200);
    await shot(page, "mobile-menu-open");
    await ctx.close();
  }

  console.log("\nconsole/page errors:", report.errors.length ? report.errors : "нет");
  report.ok = report.checks.every((c) => c.ok) && report.errors.length === 0;
  fs.writeFileSync(path.join(outDir, "checks.json"), JSON.stringify(report, null, 2));
  await browser.close();
  process.exit(report.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
