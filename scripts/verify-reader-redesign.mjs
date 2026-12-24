// Regression-проверка reader modal на настоящем Nuxt account reader.
// Требует запущенный Nuxt dev-сервер: cd apps/web && npm run dev (порт 3000).
// Запуск: node scripts/verify-reader-redesign.mjs
// Другой адрес: PANELTALE_WEB_URL=http://localhost:3000 node scripts/verify-reader-redesign.mjs
// API мокается через page.route, включая GET /api/account/orders/{id}/pages;
// mock payload передаёт реальные /fake-comic/*.png, UI лишь отображает payload.
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, EXE } from "../tests/browser-config.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");
const SHOT_DIR = join(rootDir, "tests/.tmp/reader-redesign");
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const ru = JSON.parse(readFileSync(join(rootDir, "apps/web/i18n/locales/ru.json"), "utf-8"));
const ZOOM_IN_LABEL = ru.account.reader.zoomIn;
const ZOOM_FIT_LABEL = ru.account.reader.zoomFit;

const ORDERS = [
  { id: "ord-6", title: "Семейный подарок", status: "READY", occasion: "birthday", styleId: "superhero", productKind: "DIGITAL", pageCount: 6, currentStep: null, updatedAt: "2026-12-10T10:00:00.000Z", generation: null, coverUrl: "/fake-comic/cover.png" },
  { id: "ord-2", title: "Короткая история", status: "READY", occasion: "newyear", styleId: "manga", productKind: "DIGITAL", pageCount: 2, currentStep: null, updatedAt: "2026-12-11T10:00:00.000Z", generation: null, coverUrl: "/fake-comic/cover.png" },
  { id: "ord-long", title: "Очень длинное название комикса про Аврору и Джессику, которые спасают город в канун Дня святого Валентина и всё равно успевают на свидание", status: "READY", occasion: "valentines", styleId: "superhero", productKind: "PRINT", pageCount: 6, currentStep: null, updatedAt: "2026-12-12T10:00:00.000Z", generation: null, coverUrl: "/fake-comic/cover.png" },
];

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900, touch: false, shot: "reader-desktop-1440.png" },
  { name: "mobile-390", width: 390, height: 844, touch: true, shot: "reader-mobile-390.png" },
  { name: "mobile-320", width: 320, height: 700, touch: true, shot: null },
];

// Mock payload реального endpoint GET /api/account/orders/{id}/pages.
// UI обязан отображать именно этот массив; ord-2 нарочно в обратном порядке.
const FAKE = ["/fake-comic/cover.png", "/fake-comic/page-1.png"];
const cyclePages = (n) => Array.from({ length: n }, (_, i) => ({ number: i, url: FAKE[i % 2] }));
const PAGES_PAYLOAD = {
  "ord-6": { pages: cyclePages(6), pageCount: 6 },
  "ord-2": { pages: [{ number: 0, url: FAKE[1] }, { number: 1, url: FAKE[0] }], pageCount: 2 },
  "ord-long": { pages: cyclePages(6), pageCount: 6 },
};

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

async function readerState(page) {
  return page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const img = q(".pt-reader__image");
    const wrap = q(".pt-reader__page-wrapper");
    const thumbs = [...document.querySelectorAll(".pt-reader__thumb")];
    return {
      counter: q(".pt-reader__indicator")?.textContent.trim() ?? null,
      src: img?.getAttribute("src") ?? null,
      imgNatural: img ? `${img.naturalWidth}x${img.naturalHeight}` : null,
      img: rect(img),
      objectFit: img ? getComputedStyle(img).objectFit : null,
      wrap: wrap ? { ...rect(wrap), clientW: wrap.clientWidth, clientH: wrap.clientHeight, scrollW: wrap.scrollWidth, scrollH: wrap.scrollHeight } : null,
      body: rect(q(".pt-reader__body")),
      shell: rect(q(".pt-reader__shell")),
      prevDisabled: document.querySelectorAll(".pt-reader__nav-btn")[0]?.disabled ?? null,
      nextDisabled: document.querySelectorAll(".pt-reader__nav-btn")[1]?.disabled ?? null,
      thumbs: thumbs.length,
      activeThumb: thumbs.findIndex((t) => t.classList.contains("pt-reader__thumb--active")),
      zoomLabel: q(".pt-reader__zoom")?.getAttribute("aria-label") ?? null,
    };
  });
}

const waitImageReady = async (page) => {
  try {
    await page.waitForFunction(() => {
      const i = document.querySelector(".pt-reader__image");
      return !!i && i.complete && i.naturalWidth > 0 && i.getClientRects().length > 0;
    }, null, { timeout: 15000 });
  } catch (error) {
    console.error("Image wait failed; reader state:", JSON.stringify(await readerState(page)));
    throw error;
  }
};

async function openOrder(page, id) {
  await page.click(`[data-order-id="${id}"] .pt-account-order__title-btn`);
  await page.waitForSelector(".pt-reader", { state: "visible" });
  await waitImageReady(page);
}

async function closeViaEsc(page) {
  await page.keyboard.press("Escape");
  await page.waitForSelector(".pt-reader", { state: "detached" });
}

async function swipe(page, cdp, fromX, fromY, toX, toY) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fromX, y: fromY, id: 1 }] });
  for (let i = 1; i <= 6; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: fromX + ((toX - fromX) * i) / 6, y: fromY + ((toY - fromY) * i) / 6, id: 1 }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(150);
}

async function runViewport(browser, vp) {
  console.log(`\n=== ${vp.name} (${vp.width}x${vp.height}) ===`);
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, deviceScaleFactor: 1 });
  await context.addCookies([{ name: "pt_lang", value: "ru", url: BASE }]);
  await context.route("**/api/account/me", (route) => route.fulfill({ json: { email: "reader-test@example.com", csrfToken: "test-csrf" } }));
  await context.route("**/api/account/orders", (route) => route.fulfill({ json: { orders: ORDERS } }));
  await context.route("**/fake-comic/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    if (name !== "cover.png" && name !== "page-1.png") return route.abort();
    return route.fulfill({
      path: join(rootDir, "apps/web/public/fake-comic", name),
      contentType: "image/png",
    });
  });
  const pagesRequests = [];
  await context.route("**/api/account/orders/*/pages", (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[4];
    pagesRequests.push(id);
    return route.fulfill({ json: PAGES_PAYLOAD[id] ?? { pages: [], pageCount: 0 } });
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  const cdp = vp.touch ? await context.newCDPSession(page) : null;
  const P = (name) => `${vp.name}: ${name}`;

  await page.goto(`${BASE}/account`, { waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order");

  // --- открытие, layout, contain, без clipping ---
  const opener = page.locator('[data-order-id="ord-6"] .pt-account-order__title-btn');
  await opener.evaluate((el) => el.setAttribute("data-test-opener", "1"));
  await openOrder(page, "ord-6");
  let s = await readerState(page);
  console.log(`  shell ${s.shell.w.toFixed(0)}x${s.shell.h.toFixed(0)}, body ${s.body.w.toFixed(0)}x${s.body.h.toFixed(0)}, page img ${s.img.w.toFixed(0)}x${s.img.h.toFixed(0)}, wrap ${s.wrap.w.toFixed(0)}x${s.wrap.h.toFixed(0)}`);
  check(P("pages загружены через GET /api/account/orders/{id}/pages"), pagesRequests.includes("ord-6"), `requests=${pagesRequests.join(",")}`);
  check(P("shell в пределах viewport"), s.shell.w <= vp.width && s.shell.h <= vp.height && s.shell.w > 0);
  check(P("реальный artwork загружен (1024x1536)"), s.imgNatural === "1024x1536" && /\/fake-comic\/(cover|page-1)\.png$/.test(s.src), `src=${s.src} natural=${s.imgNatural}`);
  check(P("object-fit: contain"), s.objectFit === "contain", s.objectFit);
  const contained = s.img.x >= s.wrap.x - 1 && s.img.right <= s.wrap.right + 1 && s.img.y >= s.wrap.y - 1 && s.img.bottom <= s.wrap.bottom + 1;
  check(P("image без clipping (внутри wrapper)"), contained, `img ${s.img.w.toFixed(0)}x${s.img.h.toFixed(0)} @(${s.img.x.toFixed(0)},${s.img.y.toFixed(0)}), wrap ${s.wrap.w.toFixed(0)}x${s.wrap.h.toFixed(0)}`);
  if (vp.width <= 767) {
    check(P("mobile: страница использует почти всю ширину"), s.img.w / vp.width >= 0.85, `img ${s.img.w.toFixed(0)}px / ${vp.width}px = ${(s.img.w / vp.width * 100).toFixed(1)}%`);
    const arrow = await page.locator(".pt-reader__footer .pt-reader__nav-btn").last().boundingBox();
    check(P("mobile: arrows имеют touch-область минимум 44px внутри shell"),
      arrow.width >= 44 && arrow.height >= 44
        && arrow.x >= s.shell.x && arrow.x + arrow.width <= s.shell.x + s.shell.w
        && arrow.y >= s.shell.y && arrow.y + arrow.height <= s.shell.y + s.shell.h,
      JSON.stringify({ arrow, shell: s.shell }));
  } else {
    check(P("desktop: страница использует почти всю высоту body"), s.img.h / s.body.h >= 0.85, `img ${s.img.h.toFixed(0)}px / body ${s.body.h.toFixed(0)}px = ${(s.img.h / s.body.h * 100).toFixed(1)}%`);
  }

  // --- keyboard: prev disabled first, ArrowRight/Left, next disabled last ---
  check(P("первая страница: prev disabled"), s.prevDisabled === true && s.nextDisabled === false, `counter=${s.counter}`);
  await page.keyboard.press("ArrowLeft");
  let s2 = await readerState(page);
  check(P("ArrowLeft на первой: страница не меняется"), s2.counter === "1 / 6" && s2.src === s.src, `${s.counter} -> ${s2.counter}`);
  await page.keyboard.press("ArrowRight");
  await waitImageReady(page);
  s2 = await readerState(page);
  check(P("ArrowRight листает вперёд"), s2.counter === "2 / 6" && s2.src.endsWith("page-1.png"), `${s.counter} (${s.src}) -> ${s2.counter} (${s2.src})`);
  await page.keyboard.press("ArrowLeft");
  await waitImageReady(page);
  s2 = await readerState(page);
  check(P("ArrowLeft листает назад"), s2.counter === "1 / 6" && s2.src.endsWith("cover.png"), `-> ${s2.counter} (${s2.src})`);
  for (let i = 0; i < 5; i++) { await page.keyboard.press("ArrowRight"); await waitImageReady(page); }
  s2 = await readerState(page);
  check(P("последняя страница: next disabled"), s2.counter === "6 / 6" && s2.nextDisabled === true, `counter=${s2.counter}`);
  await page.keyboard.press("ArrowRight");
  s2 = await readerState(page);
  check(P("ArrowRight на последней: страница не меняется"), s2.counter === "6 / 6");

  // --- thumbnail click ---
  check(P("6 страниц: thumbnails видны"), s2.thumbs === 6, `thumbs=${s2.thumbs}`);
  await page.click(".pt-reader__thumb >> nth=2");
  await waitImageReady(page);
  s2 = await readerState(page);
  check(P("клик по thumbnail меняет страницу"), s2.counter === "3 / 6" && s2.activeThumb === 2 && s2.src.endsWith("cover.png"), `-> ${s2.counter}, active=${s2.activeThumb}, src=${s2.src}`);

  // --- zoom: размеры реально растут, scroll появляется, fit возвращает ---
  const fit = await readerState(page);
  await page.click(".pt-reader__zoom");
  await page.waitForTimeout(120);
  const zoomed = await readerState(page);
  console.log(`  zoom: img ${fit.img.w.toFixed(0)}x${fit.img.h.toFixed(0)} -> ${zoomed.img.w.toFixed(0)}x${zoomed.img.h.toFixed(0)}; wrap scroll ${zoomed.wrap.scrollW}x${zoomed.wrap.scrollH} / client ${zoomed.wrap.clientW}x${zoomed.wrap.clientH}`);
  check(P("zoom: ширина выросла ~x2"), zoomed.img.w >= fit.img.w * 1.9 && near(zoomed.img.w, fit.img.w * 2, 3), `${fit.img.w.toFixed(0)} -> ${zoomed.img.w.toFixed(0)}`);
  check(P("zoom: высота выросла ~x2"), zoomed.img.h >= fit.img.h * 1.9 && near(zoomed.img.h, fit.img.h * 2, 3), `${fit.img.h.toFixed(0)} -> ${zoomed.img.h.toFixed(0)}`);
  check(P("zoom: появился scroll"), zoomed.wrap.scrollW > zoomed.wrap.clientW + 1 || zoomed.wrap.scrollH > zoomed.wrap.clientH + 1, `scroll ${zoomed.wrap.scrollW}x${zoomed.wrap.scrollH}, client ${zoomed.wrap.clientW}x${zoomed.wrap.clientH}`);
  const scrolled = await page.evaluate(() => {
    const w = document.querySelector(".pt-reader__page-wrapper");
    w.scrollTop = 250; w.scrollLeft = 250;
    return { top: w.scrollTop, left: w.scrollLeft };
  });
  check(P("zoom: область реально скроллится"), scrolled.top > 0 || scrolled.left > 0, JSON.stringify(scrolled));
  check(P("zoom: aria-label сменился на fit"), zoomed.zoomLabel === ZOOM_FIT_LABEL, zoomed.zoomLabel);
  await page.click(".pt-reader__zoom");
  await page.waitForTimeout(120);
  const fitted = await readerState(page);
  check(P("fit: размеры вернулись"), near(fitted.img.w, fit.img.w) && near(fitted.img.h, fit.img.h), `${zoomed.img.w.toFixed(0)}x${zoomed.img.h.toFixed(0)} -> ${fitted.img.w.toFixed(0)}x${fitted.img.h.toFixed(0)}`);
  check(P("fit: scroll исчез"), fitted.wrap.scrollW <= fitted.wrap.clientW + 1 && fitted.wrap.scrollH <= fitted.wrap.clientH + 1, `scroll ${fitted.wrap.scrollW}x${fitted.wrap.scrollH}`);
  check(P("fit: aria-label сменился на zoom in"), fitted.zoomLabel === ZOOM_IN_LABEL, fitted.zoomLabel);

  // --- Esc: закрытие, focus возвращается opener, body unlock ---
  await closeViaEsc(page);
  const afterClose = await page.evaluate(() => ({
    readerGone: !document.querySelector(".pt-reader"),
    bodyOverflow: document.body.style.overflow,
    focusOnOpener: document.activeElement?.hasAttribute("data-test-opener") ?? false,
    inertRemoved: !document.getElementById("__nuxt")?.hasAttribute("inert"),
  }));
  check(P("Esc закрывает reader"), afterClose.readerGone);
  check(P("Esc: body overflow разблокирован"), afterClose.bodyOverflow === "", `overflow="${afterClose.bodyOverflow}"`);
  check(P("Esc: focus вернулся на opener"), afterClose.focusOnOpener);
  check(P("Esc: inert снят с #__nuxt"), afterClose.inertRemoved);

  // --- touch swipe ---
  if (vp.touch) {
    await openOrder(page, "ord-6");
    const wr = (await readerState(page)).wrap;
    const cy = wr.y + wr.h / 2;
    await swipe(page, cdp, wr.x + wr.w - 70, cy, wr.x + 70, cy);
    await waitImageReady(page);
    let ts = await readerState(page);
    check(P("swipe left листает вперёд"), ts.counter === "2 / 6", `1 / 6 -> ${ts.counter}`);
    await swipe(page, cdp, wr.x + 70, cy, wr.x + wr.w - 70, cy);
    check(P("swipe right не вызывает навигацию браузера"), page.url().startsWith(BASE), page.url());
    if (!page.url().startsWith(BASE)) throw new Error(`Swipe right navigated away: ${page.url()}`);
    await waitImageReady(page);
    ts = await readerState(page);
    check(P("swipe right листает назад"), ts.counter === "1 / 6", `2 / 6 -> ${ts.counter}`);
    await swipe(page, cdp, wr.x + 70, cy, wr.x + wr.w - 70, cy);
    ts = await readerState(page);
    check(P("swipe right на первой: не листает"), ts.counter === "1 / 6", ts.counter);
    await swipe(page, cdp, wr.x + wr.w / 2, wr.y + wr.h - 90, wr.x + wr.w / 2 + 8, wr.y + 90);
    ts = await readerState(page);
    check(P("вертикальный touch не листает"), ts.counter === "1 / 6", ts.counter);
    await closeViaEsc(page);
  }

  // --- 2-page variant: без thumbnails ---
  await openOrder(page, "ord-2");
  let two = await readerState(page);
  check(P("2 страницы: thumbnails отсутствуют"), two.thumbs === 0 && two.counter === "1 / 2", `thumbs=${two.thumbs}, counter=${two.counter}`);
  check(P("UI отображает payload API, а не генерирует страницы"), two.src.endsWith("page-1.png") && pagesRequests.includes("ord-2"), `first src=${two.src} (payload ord-2 начинается с page-1)`);
  await page.keyboard.press("ArrowRight");
  await waitImageReady(page);
  two = await readerState(page);
  check(P("2 страницы: next disabled на последней"), two.counter === "2 / 2" && two.nextDisabled === true, `counter=${two.counter}`);
  await closeViaEsc(page);

  // --- long title: ellipsis, без letter-spacing, без overflow ---
  await openOrder(page, "ord-long");
  const title = await page.evaluate(() => {
    const t = document.querySelector(".pt-reader__title");
    const cs = getComputedStyle(t);
    const header = document.querySelector(".pt-reader__header");
    const controls = document.querySelector(".pt-reader__header-controls");
    const tr = t.getBoundingClientRect();
    const cr = controls.getBoundingClientRect();
    return {
      letterSpacing: cs.letterSpacing, textTransform: cs.textTransform,
      whiteSpace: cs.whiteSpace, textOverflow: cs.textOverflow,
      truncated: t.scrollWidth > t.clientWidth,
      noOverlap: tr.right <= cr.left + 1,
      headerOk: header.scrollWidth <= header.clientWidth + 1,
      text: t.textContent,
    };
  });
  check(P("long title: ellipsis при переполнении"), title.truncated && title.whiteSpace === "nowrap" && title.textOverflow === "ellipsis", `scrollW>clientW=${title.truncated}`);
  check(P("long title: letter-spacing 0, без uppercase"), (title.letterSpacing === "0px" || title.letterSpacing === "normal") && title.textTransform === "none", `ls=${title.letterSpacing}, tt=${title.textTransform}`);
  check(P("long title: не наезжает на controls/header"), title.noOverlap && title.headerOk);
  await closeViaEsc(page);

  // --- screenshot с реальным artwork (page 2: панели и пузыри) ---
  if (vp.shot) {
    await openOrder(page, "ord-6");
    await page.keyboard.press("ArrowRight");
    await waitImageReady(page);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    const shotPath = join(SHOT_DIR, vp.shot);
    await page.screenshot({ path: shotPath, fullPage: false });
    console.log(`  screenshot: ${shotPath}`);
    await closeViaEsc(page);
  }

  check(P("нет pageerror"), pageErrors.length === 0, pageErrors.join("; ").slice(0, 200));
  await context.close();
}

const browser = await chromium.launch({ headless: true, executablePath: EXE || chromium.executablePath(), args: ["--disable-gpu", "--no-sandbox"] });
mkdirSync(SHOT_DIR, { recursive: true });
try {
  const selectedViewport = process.env.PANELTALE_READER_VIEWPORT;
  for (const vp of VIEWPORTS.filter((item) => !selectedViewport || item.name === selectedViewport)) {
    await runViewport(browser, vp);
  }
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n=== Summary: ${results.length - failed.length}/${results.length} PASS ===`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(" | "));
  process.exit(1);
}