// Браузерная проверка бесплатного предпросмотра + мобильной анимации.
// Без скриншотов и видео. Все генерации — test provider (не AI).
import { createRequire } from "node:module";
import { BASE, EXE, toWebUrl, assertTestGenerationEnabled } from "./browser-config.mjs";
import { lastLoginUrl } from "./browser-mail.mjs";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
assertTestGenerationEnabled();



const PNG = await fs.readFile(path.resolve("apps/web/public/fake-comic/cover.png"));
const EMAIL = `preview-${Date.now()}@example.com`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};

async function loadedImage(locator) {
  const handle = await locator.elementHandle();
  if (!handle) return { ok: false, src: "" };
  const ok = await locator.page().waitForFunction(
    (img) => img?.complete && img.naturalWidth > 0 && img.getClientRects().length > 0,
    handle,
    { timeout: 15000 },
  ).then(() => true).catch(() => false);
  return { ok, src: (await locator.getAttribute("src")) || "" };
}

function imagePath(src) {
  return src ? new URL(src, BASE).pathname : "";
}

async function wizardToPreview(page) {
  await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=digital`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1800);
  await page.fill("input[id$='-name'] >> nth=0", "Маша");
  await page.locator("input[type=file]").nth(0).setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".photo-slot__preview", { timeout: 10000 });
  await page.check("#photo-consent");
  await page.locator(".steps__arrow--next:not(.steps__arrow--hidden)").click();
  await page.waitForSelector("#story-wishes");
  await page.fill("#story-wishes", "Герои встречаются в кофейне и отправляются в горы.");
  await page.locator(".story-generate").click();
  await page.waitForSelector(".story-result__title", { timeout: 45000 });
  await page.locator(".steps__arrow--next:not(.steps__arrow--hidden)").click();
  await page.waitForSelector(".regen:not([disabled])");
  await page.locator(".regen").click();
  await page.waitForSelector(".real-preview", { timeout: 45000 });
}

const browser = await chromium.launch({ headless: true, executablePath: EXE });

// --- 1. Запуск и ожидание предпросмотра (test provider) ---
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

await wizardToPreview(page);
check("preview: страница открылась", page.url().includes("/preview"), page.url());
await page.waitForSelector(".real-preview", { timeout: 45000 });
const previewImage = await loadedImage(page.locator(".real-preview").first());
check("preview: результат появился (обложка test provider)", previewImage.ok, previewImage.src);
const coverSrc = previewImage.src;
check("preview: URL версионирован и подписан", /\/(?:preview\/cover-v\d+|full\/r\d+\/page-0)\.png\?e=\d+&s=[0-9a-f]{64}/.test(coverSrc), coverSrc.slice(0, 90));
const coverResponse = await page.request.get(new URL(coverSrc, BASE).href);
check("preview: обложка доступна по HTTP как image", coverResponse.status() === 200 && (coverResponse.headers()["content-type"] || "").startsWith("image/"), `${coverResponse.status()} ${coverResponse.headers()["content-type"] || ""}`);

// --- 2. Перезагрузка: результат на месте ---
await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector(".real-preview", { timeout: 30000 });
const reloadedImage = await loadedImage(page.locator(".real-preview").first());
check("preview: после reload результат сохраняется", (await page.locator(".real-preview").count()) === 1 && reloadedImage.ok && imagePath(reloadedImage.src) === imagePath(coverSrc), reloadedImage.src);

// --- 3. Кабинет: вход, результат на странице заказа ---
const draftId = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref")).id);
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill("#login-email", EMAIL);
const firstLoginRequestedAt = Date.now();
await page.click("button[type=submit], .btn");
await page.waitForTimeout(1200);
await page.goto(toWebUrl(await lastLoginUrl(EMAIL, firstLoginRequestedAt)), { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
check("кабинет: вход выполнен", page.url().includes("/account"));
const orderRow = page.locator(`.pt-account-order[data-order-id="${draftId}"]`);
await orderRow.locator(".pt-account-order__cover-btn:not([disabled])").waitFor({ timeout: 25000 });
const accountImage = await loadedImage(orderRow.locator(".pt-account-order__cover-btn img"));
check("кабинет: обложка заказа показана", accountImage.ok && imagePath(accountImage.src) === imagePath(coverSrc), accountImage.src);
await orderRow.locator(".pt-account-order__title-btn").click();
await page.waitForSelector(".pt-reader__image");
const readerImage = await loadedImage(page.locator(".pt-reader__image"));
check("кабинет: читалка открывает результат", readerImage.ok && imagePath(readerImage.src) === imagePath(coverSrc) && readerImage.src.includes(draftId), readerImage.src);
await page.keyboard.press("Escape");

// --- 4. Второе устройство ---
const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageB = await ctxB.newPage();
await pageB.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await pageB.fill("#login-email", EMAIL);
const secondLoginRequestedAt = Date.now();
await pageB.click("button[type=submit], .btn");
await pageB.waitForTimeout(1200);
await pageB.goto(toWebUrl(await lastLoginUrl(EMAIL, secondLoginRequestedAt)), { waitUntil: "networkidle" });
await pageB.waitForTimeout(2500);
const orderRowB = pageB.locator(`.pt-account-order[data-order-id="${draftId}"]`);
await orderRowB.locator(".pt-account-order__title-btn:not([disabled])").waitFor({ timeout: 25000 });
await orderRowB.locator(".pt-account-order__title-btn").click();
await pageB.waitForSelector(".pt-reader__image");
const readerImageB = await loadedImage(pageB.locator(".pt-reader__image"));
check("второе устройство: тот же результат", readerImageB.ok && imagePath(readerImageB.src) === imagePath(coverSrc) && readerImageB.src.includes(draftId), readerImageB.src);

// --- 5. Мобильная анимация главной: ширины и ориентация ---
async function sweepViewport(width, height, label) {
  const ctxX = await browser.newContext({ viewport: { width, height } });
  const pageX = await ctxX.newPage();
  await pageX.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await pageX.waitForTimeout(2000);
  // прокрутка через всю страницу
  const max = await pageX.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= max; y += Math.round(max / 10)) {
    await pageX.evaluate((v) => window.scrollTo(0, v), y);
    await pageX.waitForTimeout(220);
  }
  await pageX.waitForTimeout(900);
  const state = await pageX.evaluate(() => ({
    hOverflow: document.documentElement.scrollWidth > window.innerWidth,
    pricesVisible: (() => { const el = document.querySelector(".offer__price"); return el ? Number(getComputedStyle(el).opacity) : 0; })(),
    examplesVisible: (() => { const el = document.querySelector(".examples__text"); return el ? Number(getComputedStyle(el).opacity) : 0; })(),
    howVisible: (() => { const el = document.querySelector("#how h2"); return el ? Number(getComputedStyle(el).opacity) : 0; })(),
    occasionsVisible: (() => { const el = document.querySelector(".tickets .ticket"); return el ? Number(getComputedStyle(el).opacity) : 0; })(),
    cinematic: !!document.querySelector(".styles.is-cinematic"),
  }));
  check(`${label}: без горизонтального overflow`, !state.hOverflow);
  check(`${label}: контент виден после прокрутки`, state.pricesVisible === 1 && state.examplesVisible === 1 && state.howVisible === 1 && state.occasionsVisible === 1, JSON.stringify(state));
  // якорь #prices
  await pageX.goto(`${BASE}/#prices`, { waitUntil: "networkidle" });
  await pageX.waitForTimeout(1500);
  const anchorY = await pageX.evaluate(() => window.scrollY);
  check(`${label}: якорный переход работает`, anchorY > 400, `y=${anchorY}`);
  await ctxX.close();
}

await sweepViewport(1024, 768, "1024×768");
await sweepViewport(820, 1180, "820×1180");
await sweepViewport(768, 1024, "768×1024");
await sweepViewport(390, 844, "390×844");
await sweepViewport(360, 800, "360×800");
await sweepViewport(844, 390, "844×390 альбомная");

// --- 6. Reduced motion ---
const ctxR = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const pageR = await ctxR.newPage();
await pageR.goto(`${BASE}/`, { waitUntil: "networkidle" });
await pageR.waitForTimeout(1500);
await pageR.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
await pageR.waitForTimeout(600);
const reducedState = await pageR.evaluate(() => ({
  price: Number(getComputedStyle(document.querySelector(".offer__price")).opacity),
  examples: Number(getComputedStyle(document.querySelector(".examples__text")).opacity),
  lenis: document.documentElement.classList.contains("lenis"),
}));
check("reduced motion: контент виден, Lenis выключен", reducedState.price === 1 && reducedState.examples === 1 && !reducedState.lenis, JSON.stringify(reducedState));

check("страница без pageerror", errors.length === 0, errors.join("|").slice(0, 200));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
await browser.close();
process.exit(failed ? 1 : 0);
