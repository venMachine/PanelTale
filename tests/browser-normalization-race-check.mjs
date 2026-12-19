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
page.on("pageerror", (error) => errors.push(error.message));
page.on("request", (request) => {
  if (request.method() === "POST" && /\/(preview|generation|payment)(\/|$)/.test(request.url())) forbiddenRequests.push(request.url());
});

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

function query() {
  return page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
}

for (const locale of ["en", "zh"]) {
  const response = await page.goto(`${BASE}/${locale}/create/style?o=birthday&s=manga&p=100&f=print`, { waitUntil: "domcontentloaded" });
  check(`${locale}: первый ответ уже canonical digital`, response?.url().includes("f=digital") === true, response?.url());
  check(`${locale}: print отсутствует до гидратации`, !/print|delivery|paper|印刷|打印|纸质|配送|快递|送货/i.test(await page.locator("body").innerText()));
  await page.waitForLoadState("networkidle");
  check(`${locale}: replace сохраняет o/s/p`, JSON.stringify(await query()) === JSON.stringify({ o: "birthday", s: "manga", p: "100", f: "digital" }));
  check(`${locale}: print отсутствует после гидратации`, !/print|delivery|paper|印刷|打印|纸质|配送|快递|送货/i.test(await page.locator("body").innerText()));
}

const initialDraftWrite = page.waitForResponse((response) => /\/api\/drafts(\/[^/]+)?$/.test(response.url()) && ["POST", "PATCH"].includes(response.request().method()), { timeout: 15000 });
await page.locator("#page-count-select").selectOption("150");
await initialDraftWrite;
check("серверный черновик сразу DIGITAL", (await readDraft())?.productKind === "DIGITAL");

for (const step of ["occasion", "heroes", "story"]) {
  await page.goto(`${BASE}/en/create/${step}?o=birthday&s=manga&p=100&f=print`, { waitUntil: "domcontentloaded" });
  check(`${step}: canonical digital на другом шаге`, page.url().includes("f=digital"));
  check(`${step}: нет print/delivery`, !/print|delivery|paper/i.test(await page.locator("body").innerText()));
}

await page.goto(`${BASE}/create/style?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.locator(".lang a[lang='en']").click();
await page.waitForURL((url) => url.pathname === "/en/create/style" && url.searchParams.get("f") === "digital");
check("SPA: print заменяется digital без второго цикла", page.url().includes("f=digital"));
await page.goBack({ waitUntil: "networkidle" });
check("Back не возвращает в EN/print цикл", !page.url().includes("/en/create/style") && !page.url().includes("f=print"), page.url());
await page.goForward({ waitUntil: "networkidle" });
check("Forward ведёт на уже нормализованный URL", page.url().includes("/en/create/style") && page.url().includes("f=digital"));
await page.reload({ waitUntil: "networkidle" });
check("reload сохраняет canonical digital и o/s/p", JSON.stringify(await query()) === JSON.stringify({ o: "birthday", s: "manga", p: "100", f: "digital" }));

await page.goto(`${BASE}/create/style?o=birthday&s=superhero&p=20&f=print`, { waitUntil: "networkidle" });
await page.locator("#page-count-select").selectOption("30");
await page.waitForTimeout(1400);

const patchRequests = [];
const patchResponses = [];
let inFlight = 0;
let maxInFlight = 0;
let resolveFirstPatch;
let resolveSecondPatch;
const firstPatchStarted = new Promise((resolve) => { resolveFirstPatch = resolve; });
const secondPatchDone = new Promise((resolve) => { resolveSecondPatch = resolve; });
await page.route("**/api/drafts/*", async (route) => {
  if (route.request().method() !== "PATCH") return route.continue();
  const body = route.request().postDataJSON();
  patchRequests.push(body);
  inFlight += 1;
  maxInFlight = Math.max(maxInFlight, inFlight);
  if (patchRequests.length === 1) {
    resolveFirstPatch();
    await new Promise((resolve) => setTimeout(resolve, 1400));
  }
  const response = await route.fetch();
  inFlight -= 1;
  const responseBody = await response.json();
  patchResponses.push(responseBody.draft);
  await route.fulfill({ response });
  if (patchResponses.length === 2) resolveSecondPatch();
});

await page.locator("#page-count-select").selectOption("40");
await firstPatchStarted;
await page.locator(".style-option").filter({ hasText: "Манга" }).click();
await page.locator("#page-count-select").selectOption("100");
await secondPatchDone;
check("гонка: одновременно выполняется не больше одного PATCH", maxInFlight === 1, `max=${maxInFlight}`);
check("гонка: первый ответ старый, второй содержит последний выбор", patchResponses[0]?.styleId === "superhero" && patchResponses[0]?.pageCount === 40 && patchResponses[1]?.styleId === "manga" && patchResponses[1]?.pageCount === 100, JSON.stringify(patchResponses));
check("гонка: новый ifMatch получен после старого ответа", patchRequests[0]?.ifMatchUpdatedAt !== patchRequests[1]?.ifMatchUpdatedAt);
check("гонка: старый ответ не отменил отправку последнего состояния", patchRequests.length === 2 && patchResponses[1]?.styleId === "manga");
let draft = await readDraft();
check("гонка: БД содержит последний выбор", draft?.styleId === "manga" && draft?.pageCount === 100);
check("гонка: клиентский query содержит последний выбор", (await query()).s === "manga" && (await query()).p === "100");
await page.reload({ waitUntil: "networkidle" });
check("гонка: последний выбор сохранился после reload", (await page.locator("#page-count-select").inputValue()) === "100" && (await query()).s === "manga");

const email = `race-${Date.now()}@example.com`;
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill("#login-email", email);
await page.locator("button[type=submit]").click();
const loginUrl = await lastLoginUrl(email);
await page.goto(loginUrl.replace("localhost:3000", "localhost:3210"), { waitUntil: "networkidle" });
await page.waitForSelector(".order-row", { timeout: 15000 });
await page.locator(".pt-account-continue").click();
await page.waitForSelector("#page-count-select", { timeout: 15000 });
draft = await readDraft();
check("гонка: claim сохраняет последний выбор и RU print", draft?.styleId === "manga" && draft?.pageCount === 100 && draft?.productKind === "PRINT", JSON.stringify(draft));
check("гонка: после входа UI показывает последний выбор", (await page.locator("#page-count-select").inputValue()) === "100");

check("нет генерации и платных запросов", forbiddenRequests.length === 0, forbiddenRequests.join(" | "));
check("страница без pageerror", errors.length === 0, errors.join(" | "));
const failed = results.filter((result) => !result.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
await browser.close();
process.exit(failed ? 1 : 0);
