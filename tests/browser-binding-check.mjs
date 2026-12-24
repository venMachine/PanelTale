// Регрессионные сценарии A/B/C: заказ в кабинете после «Создать комикс».
// Без скриншотов и видео. Генерация — test provider (не AI).
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path, { resolve } from "node:path";
import { BASE, API, EXE, toWebUrl, assertTestGenerationEnabled } from "./browser-config.mjs";
import { lastLoginUrl } from "./browser-mail.mjs";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
assertTestGenerationEnabled();
const PNG = await fs.readFile(path.resolve("apps/web/public/fake-comic/cover.png"));
const EMAIL_A = `bind-a-${Date.now()}@example.com`;
const EMAIL_B = `bind-b-${Date.now()}@example.com`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};

async function login(page, email) {
  const loginRequestedAt = Date.now();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#login-email", email);
  await page.locator("button[type=submit]").click();
  await page.goto(toWebUrl(await lastLoginUrl(email, loginRequestedAt)), { waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-empty, .pt-account-order", { timeout: 25000 });
}

async function fillWizard(page) {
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

async function openOrderDetails(page) {
  const row = page.locator(".pt-account-order").first();
  const orderId = await row.getAttribute("data-order-id");
  if (!orderId) throw new Error("order id is missing");
  await page.goto(`${BASE}/account/orders/${orderId}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order-hero h1", { timeout: 25000 });
  return orderId;
}

const browser = await chromium.launch({ headless: true, executablePath: EXE });
try {
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctxA.newPage();

  // --- A. Авторизованный пользователь ---
  await login(page, EMAIL_A);
  check("A: вход выполнен", page.url().includes("/account"));
  check("A: кабинет пуст", await page.locator(".pt-account-empty").isVisible());
  await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=digital`, { waitUntil: "networkidle" });
  await fillWizard(page);
  check("A: тестовый Preview получен", await page.locator(".real-preview").first().isVisible());

  await page.goto(`${BASE}/account`, { waitUntil: "networkidle" });
  await page.waitForSelector(".pt-account-order", { timeout: 25000 });
  check("A: заказ виден в кабинете", (await page.locator(".pt-account-order").count()) === 1);
  await openOrderDetails(page);
  await page.waitForSelector(".order-reader__pages img", { timeout: 25000 });
  check("A: страница заказа с тем же Preview", (await page.locator(".order-reader__pages img").count()) >= 1);

  // повторный вход: дубликата нет
  await login(page, EMAIL_A);
  check("A: повторный вход не создал дубликат", (await page.locator(".pt-account-order").count()) === 1);

  // --- B. Гость → вход → claim ---
  const ctxG = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageG = await ctxG.newPage();
  await pageG.goto(`${BASE}/create/heroes?o=anniversary&s=superhero&p=30&f=digital`, { waitUntil: "networkidle" });
  await fillWizard(pageG);
  const guestRef = await pageG.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
  check("B: гостевой черновик создан", !!guestRef.id);

  await login(pageG, EMAIL_B);
  check("B: после входа заказ в кабинете (claim сработал)", (await pageG.locator(".pt-account-order").count()) === 1);
  await openOrderDetails(pageG);
  await pageG.waitForSelector(".pt-account-hero-card", { timeout: 25000 });
  check(
    "B: данные героя и Preview сохранены",
    await pageG.locator(".pt-account-hero-card", { hasText: "Маша" }).first().isVisible()
      && (await pageG.locator(".order-reader__pages img").count()) >= 1,
  );

  const staleRes = await fetch(`${API}/api/drafts/${guestRef.id}`, { headers: { "x-draft-token": guestRef.token } });
  check("B: старый guestToken больше не работает", staleRes.status === 404, String(staleRes.status));

  // --- C. Безопасность ---
  const ctxC = await browser.newContext();
  const pageC = await ctxC.newPage();
  const otherLogin = `bind-c-${Date.now()}@example.com`;
  await login(pageC, otherLogin);
  check("C: другой пользователь не видит заказ", (await pageC.locator(".pt-account-order").count()) === 0);

  const claimForeign = await pageC.evaluate(async ({ api, draftId, token }) => {
    const me = await fetch(`${api}/api/account/me`, { credentials: "include" });
    const { csrfToken } = await me.json();
    return fetch(`${api}/api/account/claim`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-pt-csrf": csrfToken },
      body: JSON.stringify({ draftId, guestToken: token }),
    }).then((r) => r.status);
  }, { api: API, draftId: guestRef.id, token: guestRef.token });
  check("C: другой пользователь не может claim", claimForeign === 404, String(claimForeign));

  const claimAgain = await pageG.evaluate(async ({ api, draftId, token }) => {
    const me = await fetch(`${api}/api/account/me`, { credentials: "include" });
    const { csrfToken } = await me.json();
    return fetch(`${api}/api/account/claim`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-pt-csrf": csrfToken },
      body: JSON.stringify({ draftId, guestToken: token }),
    }).then((r) => r.status);
  }, { api: API, draftId: guestRef.id, token: guestRef.token });
  check("C: повторный claim тем же владельцем — без дубликата (404 по ротированному токену)", claimAgain === 404, String(claimAgain));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
process.exit(failed ? 1 : 0);
