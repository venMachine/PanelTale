// Браузерная проверка бесплатного предпросмотра + мобильной анимации.
// Без скриншотов и видео. Все генерации — test provider (не AI).
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const BASE = "http://localhost:3210";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const EMAIL = `preview-${Date.now()}@example.com`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};

async function lastLoginUrl(email) {
  const dir = path.resolve(".data/mail-outbox");
  for (const f of (await fs.readdir(dir)).filter((f) => f.startsWith("login-")).sort().reverse()) {
    const data = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
    if (data.to === email) return data.url;
  }
  throw new Error("no login email");
}

async function wizardToPreview(page) {
  await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=digital`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1800);
  await page.fill("input[id$='-name'] >> nth=0", "Маша");
  await page.locator("input[type=file]").nth(0).setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".photo-slot__preview", { timeout: 10000 });
  await page.check("#photo-consent");
  await page.locator(".wizard-edge--next").click();
  await page.waitForTimeout(1500);
  await page.fill("#meeting", "В кофейне");
  await page.click(".story-question__label >> nth=1");
  await page.waitForTimeout(300);
  await page.fill("#likes", "Горы");
  await page.locator(".wizard-edge--next").click();
  await page.waitForTimeout(2500);
}

const browser = await chromium.launch({ headless: true, executablePath: EXE });

// --- 1. Запуск и ожидание предпросмотра (test provider) ---
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

await wizardToPreview(page);
check("preview: страница открылась", page.url().includes("/preview"), page.url());
await page.waitForTimeout(2500);
const statusSeen = await page.locator(".book-stage__status").textContent();
check("preview: честный статус виден", /очереди|обложк|страниц|готовы|queued|cover|page/i.test(statusSeen ?? ""), statusSeen?.trim());
await page.waitForSelector(".real-preview", { timeout: 30000 });
check("preview: результат появился (обложка test provider)", await page.locator(".real-preview").first().isVisible());
const coverSrc = await page.locator(".real-preview").first().getAttribute("src");
check("preview: URL версионирован и подписан", /cover-v\d+\.png\?e=\d+&s=[0-9a-f]{64}/.test(coverSrc ?? ""), coverSrc?.slice(0, 90));
const statusReady = await page.locator(".book-stage__status").textContent();
check("preview: статус «готово» с пометкой не-ИИ", /тестов|не ИИ|test|not AI/i.test(statusReady ?? ""), statusReady?.trim());

// --- 2. Перезагрузка: результат на месте ---
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(2500);
check("preview: после reload результат сохраняется", (await page.locator(".real-preview").count()) === 2);

// --- 3. Кабинет: вход, результат на странице заказа ---
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill("#login-email", EMAIL);
await page.click("button[type=submit], .btn");
await page.waitForTimeout(1200);
await page.goto((await lastLoginUrl(EMAIL)).replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
check("кабинет: вход выполнен", page.url().includes("/account"));
await page.click(".order-row__actions .btn >> nth=-1");
await page.waitForTimeout(2500);
check("кабинет: предпросмотр заказа показан", (await page.locator(".order__preview img").count()) === 2);

// --- 4. Второе устройство ---
const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageB = await ctxB.newPage();
await pageB.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await pageB.fill("#login-email", EMAIL);
await pageB.click("button[type=submit], .btn");
await pageB.waitForTimeout(1200);
await pageB.goto((await lastLoginUrl(EMAIL)).replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
await pageB.waitForTimeout(2500);
await pageB.click(".order-row__actions .btn >> nth=-1");
await pageB.waitForTimeout(2500);
check("второе устройство: тот же результат", (await pageB.locator(".order__preview img").count()) === 2);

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
