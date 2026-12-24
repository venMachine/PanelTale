// Проверка возврата к заказу из кабинета в актуальный мастер предпросмотра.
// Все генерации выполняются fake/test-провайдером, платные вызовы запрещены.
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path, { resolve } from "node:path";
import { BASE, EXE, toWebUrl, assertTestGenerationEnabled } from "./browser-config.mjs";
import { lastLoginUrl } from "./browser-mail.mjs";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
assertTestGenerationEnabled();
const PNG = await fs.readFile(path.resolve("apps/web/public/fake-comic/cover.png"));
const EMAIL = `continue-${Date.now()}@example.com`;
const results = [];

function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function loadedImage(locator) {
  const handle = await locator.elementHandle();
  if (!handle) return false;
  return locator.page().waitForFunction(
    (img) => img?.complete && img.naturalWidth > 0 && img.getClientRects().length > 0,
    handle,
    { timeout: 15000 },
  ).then(() => true).catch(() => false);
}



async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#login-email", EMAIL);
  const loginRequestedAt = Date.now();
  await page.locator("button[type=submit]").click();
  await page.waitForTimeout(1200);
  await page.goto(toWebUrl(await lastLoginUrl(EMAIL, loginRequestedAt)), { waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order", { timeout: 25000 });
}

async function createPreview(page) {
  await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=digital`, { waitUntil: "networkidle" });
  await page.locator("input[id$='-name']").first().fill("Маша");
  await page.locator("input[type=file]").first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".photo-slot__preview", { timeout: 25000 });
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
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await createPreview(page);
  await login(page);
  check("вход и claim заказа", page.url().includes("/account"));

  const row = page.locator(".pt-account-order").first();
  const orderId = await row.getAttribute("data-order-id");
  await row.locator(".pt-account-continue").click();
  await page.waitForURL(/\/preview(?:\?|$)/);
  await page.waitForSelector(".book-stage");
  check("«Продолжить» открывает актуальный preview", await page.locator(".book-stage").isVisible());
  const selectedId = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") || "null")?.id);
  check("выбранный заказ сохранён в localStorage", Boolean(orderId) && selectedId === orderId, `order=${orderId} selected=${selectedId}`);

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".real-preview", { timeout: 30000 });
  const previewImage = page.locator(".real-preview");
  check("после reload preview доступен", await loadedImage(previewImage), await previewImage.getAttribute("src"));

  await login(page);
  check("повторный вход: заказ виден", await page.locator(`[data-order-id="${orderId}"]`).isVisible());
  await page.goto(`${BASE}/en/account`, { waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order");
  check("EN: актуальный кабинет отображается", await page.locator(".pt-account-order__title").first().isVisible());
} finally {
  await browser.close();
}

const failed = results.filter((result) => !result.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
process.exit(failed ? 1 : 0);
