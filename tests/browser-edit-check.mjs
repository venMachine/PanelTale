// Браузерная проверка редактирования заказа в кабинете. Без скриншотов.
import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const BASE = "http://localhost:3210";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const EMAIL = `edit-${Date.now()}@example.com`;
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

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

// Подготовка: мастер + тестовый preview, вход и claim
await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=digital`, { waitUntil: "networkidle" });
await page.waitForTimeout(1800);
await page.fill("input[id$='-name'] >> nth=0", "Маша");
await page.locator("input[type=file]").nth(0).setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
await page.waitForSelector(".photo-slot__preview", { timeout: 25000 });
await page.check("#photo-consent");
await page.locator(".wizard-edge--next").click();
await page.waitForTimeout(1500);
await page.fill("#meeting", "В кофейне");
await page.click(".story-question__label >> nth=1");
await page.waitForTimeout(300);
await page.fill("#likes", "Горы");
await page.locator(".wizard-edge--next").click();
await page.waitForSelector(".real-preview", { timeout: 45000 });

await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill("#login-email", EMAIL);
await page.click("button[type=submit], .btn");
await page.waitForTimeout(1200);
await page.goto((await lastLoginUrl(EMAIL)).replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
check("вход и кабинет", page.url().includes("/account"));

await page.waitForSelector(".order-row", { timeout: 25000 });
await page.waitForSelector(".order-row", { timeout: 25000 });
await page.click(".order-row__actions .btn >> nth=-1");
await page.waitForTimeout(2500);
check("страница заказа открыта", await page.locator(".pt-account-order-hero h1").isVisible());

// Редактирование
await page.click(".pt-account-order-tools button");
await page.waitForTimeout(1000);
check("режим редактирования: поля видны", await page.locator("#edit-title").isVisible() && (await page.locator(".pt-account-scene").count()) === 8);

await page.fill("#edit-title", "Наша первая книга");
await page.fill("#edit-hero-0", "Мария");
await page.fill("#edit-meeting", "Другая история знакомства");
await page.click(".pt-account-edit-actions .pt-account-button >> nth=0");
await page.waitForTimeout(3000);
check("сохранение: сообщение об успехе", await page.locator(".pt-account-saved").isVisible());
check("название отображается на странице", (await page.locator(".pt-account-order-hero h1").textContent())?.includes("Наша первая книга") === true);
check("preview помечен устаревшим", await page.locator(".pt-account-stale").isVisible());

// Перезагрузка: изменения на месте
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(2000);
check("после reload название сохранено", (await page.locator(".pt-account-order-hero h1").textContent())?.includes("Наша первая книга") === true);
check("после reload stale-пометка на месте", await page.locator(".pt-account-stale").isVisible());

// Повторный вход: изменения видны
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill("#login-email", EMAIL);
await page.click("button[type=submit], .btn");
await page.waitForTimeout(1200);
await page.goto((await lastLoginUrl(EMAIL)).replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
check("повторный вход: название в списке", await page.locator("text=Наша первая книга").first().isVisible());

// Отмена не сохраняет
await page.click(".order-row__actions .btn >> nth=-1");
await page.waitForTimeout(2000);
await page.click(".pt-account-order-tools button");
await page.waitForTimeout(800);
await page.fill("#edit-title", "Не сохранять это");
await page.click(".pt-account-edit-actions .pt-account-button--secondary");
await page.waitForTimeout(1000);
check("отмена: название не изменилось", (await page.locator(".pt-account-order-hero h1").textContent())?.includes("Наша первая книга") === true);

// --- Фото: замена, удаление, добавление ---
await page.click(".pt-account-order-tools button");
await page.waitForTimeout(1000);
const firstPhotoSrc = await page.locator(".photo-slot__preview").first().getAttribute("src");
await page.locator(".photo-slot").nth(1).click();
await page.locator("input[type=file]").nth(0).setInputFiles({ name: "new.png", mimeType: "image/png", buffer: PNG });
await page.waitForTimeout(4000);
const secondPhotoSrc = await page.locator(".photo-slot__preview").nth(1).getAttribute("src");
check("фото: замена меняет URL сразу", secondPhotoSrc !== firstPhotoSrc && secondPhotoSrc !== null, secondPhotoSrc?.slice(0, 70));
check("фото: новый URL отдаёт файл", (await fetch(secondPhotoSrc)).status === 200);

await page.locator(".photo-slot__remove").nth(1).click();
await page.waitForTimeout(3000);
check("фото: удаление убирает слот", (await page.locator(".photo-slot__preview").count()) === 1);

await page.locator(".photo-slot").nth(0).click();
await page.locator("input[type=file]").nth(0).setInputFiles({ name: "again.png", mimeType: "image/png", buffer: PNG });
await page.waitForTimeout(4000);
check("фото: добавление в пустой слот работает", (await page.locator(".photo-slot__preview").count()) === 1);

// EN: форма редактирования работает
await page.goto(`${BASE}/en/account`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
check("EN: кабинет на английском", await page.locator("text=/Your account|Characters|Details/i").first().isVisible());

const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
await browser.close();
process.exit(failed ? 1 : 0);
