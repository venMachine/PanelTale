// Регрессионные сценарии A/B/C: заказ в кабинете после «Создать комикс».
// Без скриншотов и видео. Генерация — test provider (не AI).
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const BASE = "http://localhost:3210";
const API = "http://localhost:3100";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const EMAIL_A = `bind-a-${Date.now()}@example.com`;
const EMAIL_B = `bind-b-${Date.now()}@example.com`;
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

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#login-email", email);
  await page.click("button[type=submit], .btn");
  await page.waitForTimeout(1200);
  await page.goto((await lastLoginUrl(email)).replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
}

async function fillWizard(page) {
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
  await page.waitForSelector(".real-preview", { timeout: 30000 });
}

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctxA.newPage();

// --- A. Авторизованный пользователь ---
await login(page, EMAIL_A);
check("A: вход выполнен", page.url().includes("/account"));
check("A: кабинет пуст", await page.locator("text=/Здесь появятся ваши комиксы|Your comics will appear here|你的漫画将显示在这里/").isVisible());
await page.click(".pt-account-empty .pt-account-create");
await page.waitForTimeout(2000);
await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=digital`, { waitUntil: "networkidle" });
await fillWizard(page);
check("A: тестовый Preview получен", await page.locator(".real-preview").first().isVisible());

await page.goto(`${BASE}/account`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
check("A: заказ виден в кабинете", (await page.locator(".order-row").count()) === 1);
await page.click(".order-row__actions .btn >> nth=-1");
await page.waitForTimeout(2500);
check("A: страница заказа с тем же Preview", (await page.locator(".order__preview img").count()) === 2);

// повторный вход: дубликата нет
await login(page, EMAIL_A);
await page.waitForTimeout(2000);
check("A: повторный вход не создал дубликат", (await page.locator(".order-row").count()) === 1);

// --- B. Гость → вход → claim ---
const ctxG = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageG = await ctxG.newPage();
await pageG.goto(`${BASE}/create/heroes?o=anniversary&s=superhero&p=30&f=digital`, { waitUntil: "networkidle" });
await fillWizard(pageG);
const guestRef = await pageG.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
check("B: гостевой черновик создан", !!guestRef.id);

await login(pageG, EMAIL_B);
await pageG.waitForTimeout(2000);
check("B: после входа заказ в кабинете (claim сработал)", (await pageG.locator(".order-row").count()) === 1);
await pageG.click(".order-row__actions .btn >> nth=-1");
await pageG.waitForTimeout(2500);
check("B: данные и фото сохранены", await pageG.locator("text=Маша").first().isVisible() && (await pageG.locator(".order__photos img").count()) === 1);

const staleRes = await fetch(`${API}/api/drafts/${guestRef.id}`, { headers: { "x-draft-token": guestRef.token } });
check("B: старый guestToken больше не работает", staleRes.status === 404, String(staleRes.status));

// --- C. Безопасность ---
const ctxC = await browser.newContext();
const pageC = await ctxC.newPage();
const otherLogin = `bind-c-${Date.now()}@example.com`;
await login(pageC, otherLogin);
await pageC.waitForTimeout(2000);
check("C: другой пользователь не видит заказ", (await pageC.locator(".order-row").count()) === 0);

const claimForeign = await pageC.evaluate(async ({ api, draftId, token, csrfUrl }) => {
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

const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
await browser.close();
process.exit(failed ? 1 : 0);
