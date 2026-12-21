import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path, { resolve } from "node:path";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const BASE = "http://localhost:3210";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function lastLoginUrl(email) {
  const dir = path.resolve(".data/mail-outbox");
  for (let attempt = 0; attempt < 40; attempt += 1) {
    for (const file of (await fs.readdir(dir)).filter((name) => name.startsWith("login-")).sort().reverse()) {
      const data = JSON.parse(await fs.readFile(path.join(dir, file), "utf8"));
      if (data.to === email) return data.url;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("no login email");
}

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
const forbiddenRequests = [];
let draftCreates = 0;
let draftPatches = 0;
page.on("pageerror", (error) => errors.push(error.message));
page.on("request", (request) => {
  const url = request.url();
  if (request.method() === "POST" && /\/(preview|generation|payment)(\/|$)/.test(url)) forbiddenRequests.push(url);
  if (request.method() === "POST" && /\/api\/drafts$/.test(url)) draftCreates += 1;
  if (request.method() === "PATCH" && /\/api\/drafts\//.test(url)) draftPatches += 1;
});

async function selectPages(value, waitForConfig = true) {
  const expected = waitForConfig
    ? page.waitForResponse(async (response) => {
        if (!/\/api\/drafts(\/[^/]+)?$/.test(response.url()) || !["POST", "PATCH"].includes(response.request().method())) return false;
        const body = await response.json().catch(() => null);
        return body?.draft?.pageCount === value;
      }, { timeout: 15000 })
    : null;
  await page.locator("#page-count-select").selectOption(String(value));
  if (expected) check(`объём ${value}: сервер принял конфигурацию`, (await expected).status() < 300);
}

async function readDraft() {
  return page.evaluate(async () => {
    const ref = JSON.parse(localStorage.getItem("pt_draft_ref") || "{}");
    if (!ref.id) return null;
    const response = await fetch(`http://localhost:3100/api/drafts/${ref.id}`, {
      credentials: "include",
      headers: ref.token ? { "x-draft-token": ref.token } : {},
    });
    return response.ok ? (await response.json()).draft : null;
  });
}

await page.goto(`${BASE}/create/style?o=birthday&s=superhero&p=20&f=print`, { waitUntil: "networkidle" });
await page.waitForSelector("#page-count-select");
check("управление объёмом отображается", await page.locator("#page-count-select").isVisible());
check("диапазон superhero соответствует источнику", (await page.locator("#page-count-select option").allTextContents()).join(",") === "2 страницы,20 страниц,30 страниц,40 страниц");
await selectPages(30);
let draft = await readDraft();
check("объём 30 сохранён на сервере", draft?.pageCount === 30 && draft?.styleId === "superhero");
check("o/s/f сохранились при выборе объёма", draft?.occasion === "birthday" && draft?.productKind === "PRINT");
await page.reload({ waitUntil: "networkidle" });
check("объём 30 сохранился после reload", (await page.locator("#page-count-select").inputValue()) === "30");

const validBlockHeight = await page.locator(".page-count").evaluate((element) => element.getBoundingClientRect().height);
await page.locator(".style-option").filter({ hasText: "Манга" }).click();
await page.waitForSelector(".page-count__error");
const invalidBlockHeight = await page.locator(".page-count").evaluate((element) => element.getBoundingClientRect().height);
check("блок объёма не прыгает при показе ошибки", Math.abs(validBlockHeight - invalidBlockHeight) < 1, `${validBlockHeight} → ${invalidBlockHeight}`);
check("смена стиля не скрывает недопустимый p=30", new URL(page.url()).searchParams.get("p") === "30" && new URL(page.url()).searchParams.get("s") === "manga");
check("недопустимая конфигурация блокирует переход", await page.locator(".wizard-nav__next").isDisabled());
await selectPages(100);
const correctedBlockHeight = await page.locator(".page-count").evaluate((element) => element.getBoundingClientRect().height);
check("блок объёма не прыгает после исправления", Math.abs(validBlockHeight - correctedBlockHeight) < 1, `${validBlockHeight} → ${correctedBlockHeight}`);
check("исправленный объём сохранил o/s/f", (await page.evaluate(() => new URLSearchParams(location.search).get("o"))) === "birthday" && (await page.evaluate(() => new URLSearchParams(location.search).get("s"))) === "manga" && (await page.evaluate(() => new URLSearchParams(location.search).get("f"))) === "print");
draft = await readDraft();
check("manga и 100 страниц сохранены", draft?.styleId === "manga" && draft?.pageCount === 100);
await page.reload({ waitUntil: "networkidle" });
check("manga и 100 страниц пережили reload", (await page.locator("#page-count-select").inputValue()) === "100");

await page.goto(`${BASE}/en/create/style?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.waitForSelector("#page-count-select");
check("EN сохраняет o/s/p при открытии", (await page.evaluate(() => new URLSearchParams(location.search).get("o"))) === "birthday" && (await page.evaluate(() => new URLSearchParams(location.search).get("s"))) === "manga" && (await page.evaluate(() => new URLSearchParams(location.search).get("p"))) === "100");
check("EN не содержит print/delivery", !/print|delivery|paper/i.test(await page.locator("body").innerText()));
await selectPages(150);
check("EN нормализует f в digital при записи query", (await page.evaluate(() => new URLSearchParams(location.search).get("f"))) === "digital");
draft = await readDraft();
check("EN сохраняет digital и 150 страниц", draft?.productKind === "DIGITAL" && draft?.pageCount === 150);
const beforeLongStyle = await page.locator(".style-selector").evaluate((element) => {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, height: rect.height, optionsHeight: document.querySelector(".style-options").getBoundingClientRect().height };
});
await page.locator(".style-option").nth(2).click();
await page.waitForSelector(".page-count__error");
await page.waitForTimeout(700);
const afterLongStyle = await page.locator(".style-selector").evaluate((element) => {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, height: rect.height, optionsHeight: document.querySelector(".style-options").getBoundingClientRect().height };
});
check("EN: длинное название стиля не сдвигает селектор вверх", Math.abs(beforeLongStyle.top - afterLongStyle.top) < 1 && Math.abs(beforeLongStyle.height - afterLongStyle.height) < 1 && Math.abs(beforeLongStyle.optionsHeight - afterLongStyle.optionsHeight) < 1, JSON.stringify({ beforeLongStyle, afterLongStyle }));

const createsBeforeInvalid = draftCreates;
const patchesBeforeInvalid = draftPatches;
await page.goto(`${BASE}/create/style?o=birthday&s=superhero&p=25.5&f=print`, { waitUntil: "networkidle" });
await page.waitForSelector(".page-count__error");
await page.waitForTimeout(1400);
check("дробный p требует исправления", await page.locator(".page-count__error").isVisible() && await page.locator(".wizard-nav__next").isDisabled());
check("дробный p не создаёт и не обновляет заказ", draftCreates === createsBeforeInvalid && draftPatches === patchesBeforeInvalid);

await page.goto(`${BASE}/create/style?o=birthday&s=old-style&p=100&f=digital`, { waitUntil: "networkidle" });
await page.waitForSelector(".page-count__error");
check("неизвестный старый стиль требует исправления", await page.locator(".wizard-nav__next").isDisabled());
check("неизвестный старый стиль остаётся в query", new URL(page.url()).searchParams.get("s") === "old-style");

await page.setViewportSize({ width: 375, height: 844 });
await page.goto(`${BASE}/create/style?o=birthday&s=webtoon&p=100&f=digital`, { waitUntil: "networkidle" });
await page.waitForSelector("#page-count-select");
check("375px: выбор объёма доступен без overflow", await page.locator("#page-count-select").isVisible() && !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
await selectPages(200);
check("webtoon 200 сохранён с o/s/f", (await page.evaluate(() => new URLSearchParams(location.search).get("o"))) === "birthday" && (await page.evaluate(() => new URLSearchParams(location.search).get("s"))) === "webtoon" && (await page.evaluate(() => new URLSearchParams(location.search).get("f"))) === "digital");

const email = `volume-${Date.now()}@example.com`;
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill("#login-email", email);
await page.locator("button[type=submit]").click();
const loginUrl = await lastLoginUrl(email);
await page.goto(loginUrl.replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
await page.waitForSelector(".order-row", { timeout: 15000 });
check("после входа заказ привязан без дубликата", (await page.locator(".order-row").count()) === 1);
await page.locator(".pt-account-continue").click();
await page.waitForSelector("#page-count-select", { timeout: 15000 });
check("webtoon 200 сохранён после входа", (await page.locator("#page-count-select").inputValue()) === "200");
check("после входа сохранены o/s/f", new URL(page.url()).searchParams.get("o") === "birthday" && new URL(page.url()).searchParams.get("s") === "webtoon" && new URL(page.url()).searchParams.get("f") === "digital");
const mobileValidHeight = await page.locator(".page-count").evaluate((element) => element.getBoundingClientRect().height);
await page.locator(".style-option").filter({ hasText: "Супергерои" }).click();
await page.waitForSelector(".page-count__error");
const mobileInvalidHeight = await page.locator(".page-count").evaluate((element) => element.getBoundingClientRect().height);
check("375px: блок объёма не прыгает при показе ошибки", Math.abs(mobileValidHeight - mobileInvalidHeight) < 1, `${mobileValidHeight} → ${mobileInvalidHeight}`);

check("выбор объёма не запускает генерацию или оплату", forbiddenRequests.length === 0, forbiddenRequests.join(" | "));
check("страница без pageerror", errors.length === 0, errors.join(" | "));
const failed = results.filter((result) => !result.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
await browser.close();
process.exit(failed ? 1 : 0);
