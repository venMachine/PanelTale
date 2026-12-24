import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { API, BASE, EXE, toWebUrl, assertTestGenerationEnabled } from "./browser-config.mjs";
import { lastLoginUrl } from "./browser-mail.mjs";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
assertTestGenerationEnabled();
const sharp = require("sharp");

const PAGE_COUNT = 20;
const DOCUMENT_PAGE_COUNT = PAGE_COUNT + 1;
const EMAIL = `flow2-full-${Date.now()}@example.com`;
const TMP = path.resolve("tests/.tmp");
const results = [];
let orderId = "";

const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function pixelHash(filePath) {
  const { data, info } = await sharp(filePath).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return createHash("sha256")
    .update(`${info.width}x${info.height}x${info.channels}:`)
    .update(data)
    .digest("hex");
}

async function imageLoaded(locator) {
  const handle = await locator.elementHandle();
  if (!handle) return false;
  return locator.page().waitForFunction(
    (image) => image?.complete && image.naturalWidth > 0 && image.getClientRects().length > 0,
    handle,
    { timeout: 15000 },
  ).then(() => true).catch(() => false);
}

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#login-email", email);
  const requestedAt = Date.now();
  await page.locator("button[type=submit]").click();
  await page.waitForSelector("text=/письмо|отправили/i", { timeout: 15000 });
  await page.goto(toWebUrl(await lastLoginUrl(email, requestedAt)), { waitUntil: "networkidle" });
  await page.waitForURL(/account/, { timeout: 20000 });
}

function pdfChecks(pdfBuffer, label) {
  const source = pdfBuffer.toString("latin1");
  check(`${label}: HTTP response is a real PDF`, source.startsWith("%PDF-") && source.endsWith("%%EOF\n"));
  const counts = [...source.matchAll(/\/Count\s+(\d+)/g)].map((match) => Number(match[1]));
  check(`${label}: pageCount+1 = ${DOCUMENT_PAGE_COUNT}`, counts.includes(DOCUMENT_PAGE_COUNT), counts.join(","));
  const imageObjects = (source.match(/\/Subtype\s*\/Image/g) || []).length;
  check(`${label}: ${DOCUMENT_PAGE_COUNT} embedded page images`, imageObjects === DOCUMENT_PAGE_COUNT, String(imageObjects));
}

await fs.mkdir(TMP, { recursive: true });
const { db } = await import("../src/lib/db.ts");
const browser = await chromium.launch({ headless: true, executablePath: EXE });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.locator(".hero__actions a").first().click();
  await page.waitForURL(/login/, { timeout: 15000 });
  await page.fill("#login-email", EMAIL);
  const loginRequestedAt = Date.now();
  await page.locator("button[type=submit]").click();
  await page.waitForSelector("text=/письмо|отправили/i", { timeout: 15000 });
  await page.goto(toWebUrl(await lastLoginUrl(EMAIL, loginRequestedAt)), { waitUntil: "networkidle" });
  await page.waitForURL(/account/, { timeout: 20000 });
  check("auth: пользователь вошёл в кабинет", page.url().includes("/account"));

  await page.locator(".pt-account-create").click();
  await page.waitForURL(/create\/occasion/);
  await page.locator(".occasion-option").filter({ hasText: "14 февраля" }).click();
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/create\/style/);
  check("occasion: 14 февраля выбрано", page.url().includes("o=valentines"));

  await page.locator(".style-option").filter({ hasText: "Супергерои" }).click();
  await page.selectOption("#page-count-select", String(PAGE_COUNT));
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/create\/heroes/);
  check("style: superhero и 20 страниц", page.url().includes("s=superhero") && page.url().includes(`p=${PAGE_COUNT}`));

  await page.fill("input[id$='-name'] >> nth=0", "Джесика");
  await page.locator("input[type=file]").nth(0).setInputFiles({
    name: "jessica.png",
    mimeType: "image/png",
    buffer: await fs.readFile(path.resolve("apps/web/public/fake-comic/cover.png")),
  });
  await page.waitForSelector(".photo-slot__preview", { timeout: 15000 });
  await page.check("#photo-consent");
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/create\/story/);

  await page.fill("#story-wishes", "Джесика — городской инженер и тайная супергероиня Аврора. Она спасает канатную кабину 14 февраля и приходит на свидание к Даниилу.");
  await page.locator(".story-generate").click();
  await page.waitForSelector(".story-result__title", { timeout: 60000 });
  check("story: сюжет и logline созданы", await page.locator(".story-result__logline").isVisible());
  await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/preview/);
  await page.waitForSelector(".book-page", { timeout: 15000 });
  check("preview: до генерации только обложка", await page.locator(".book-page").count() === 1);

  const draftRef = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
  orderId = draftRef.id ?? "";
  check("preview: orderId сохранён", Boolean(orderId));
  await page.locator(".regen").click();
  check("preview: обложка запущена только ручной кнопкой", await page.locator(".regen").isDisabled());
  await page.waitForSelector(".real-preview", { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector(".pay")?.disabled, undefined, { timeout: 120000 });
  check("cover: сгенерированная обложка видна", await imageLoaded(page.locator(".real-preview").first()));

  await page.route("**/api/payments/yookassa/fake-complete?*", async (route) => {
    const target = new URL(route.request().url());
    const api = new URL(API);
    if (target.origin !== api.origin) {
      target.protocol = api.protocol;
      target.host = api.host;
    }
    await route.continue({ url: target.toString() });
  });
  let checkout;
  let checkoutStatus = 0;
  await page.route("**/api/orders/*/checkout", async (route) => {
    const response = await route.fetch();
    checkoutStatus = response.status();
    checkout = await response.json();
    await route.fulfill({ json: checkout });
  });
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/checkout") && response.request().method() === "POST", { timeout: 20000 }),
    page.locator(".pay").click(),
  ]);
  check("checkout: fake checkout принят", checkoutStatus === 200, String(checkoutStatus));
  const confirmationUrl = checkout?.confirmationUrl ?? "";
  check("checkout: confirmationUrl ведёт на fake-complete", confirmationUrl.includes("/api/payments/yookassa/fake-complete"));
  check("checkout: externalId передан", Boolean(new URL(confirmationUrl).searchParams.get("externalId")));

  await page.waitForURL((url) => url.pathname === "/account", { timeout: 120000 });
  check("webhook: fake-complete редиректит в кабинет", page.url().includes("/account"));

  const readyDeadline = Date.now() + 90000;
  let order;
  do {
    order = await db.order.findUnique({ where: { id: orderId } });
    if (order?.status === "READY") break;
    await new Promise((resolveReady) => setTimeout(resolveReady, 1000));
  } while (Date.now() < readyDeadline);
  check("generation: заказ READY", order?.status === "READY", order?.status ?? "missing");

  const payments = await db.payment.findMany({ where: { orderId }, select: { id: true, status: true } });
  check("webhook: ровно один SUCCEEDED payment", payments.length === 1 && payments[0].status === "SUCCEEDED", JSON.stringify(payments));
  const fullJobs = await db.$queryRaw`SELECT id FROM pgboss.job WHERE name = ${"book.full"} AND data->>${"orderId"} = ${orderId}`;
  check("webhook: ровно одна book.full job", fullJobs.length === 1, String(fullJobs.length));

  await page.reload({ waitUntil: "networkidle" });
  const orderRow = page.locator(`.pt-account-order[data-order-id="${orderId}"]`);
  await orderRow.waitFor({ timeout: 15000 });
  const coverButton = orderRow.locator(".pt-account-order__cover-btn:not([disabled])");
  await coverButton.waitFor({ timeout: 15000 });
  const accountCover = coverButton.locator("img");
  const accountCoverSrc = await accountCover.getAttribute("src");
  check("account: реальная обложка заказа загружена", await imageLoaded(accountCover));
  check("account: обложка принадлежит заказу, не fixture", Boolean(accountCoverSrc?.includes(orderId)) && !accountCoverSrc?.includes("/fake-comic/"), accountCoverSrc ?? "");

  await coverButton.click();
  await page.waitForSelector('[role="dialog"] .pt-reader__image', { timeout: 15000 });
  const readerSources = [];
  let readerNavigationOk = true;
  for (let index = 0; index < DOCUMENT_PAGE_COUNT; index += 1) {
    const readerImage = page.locator('[role="dialog"] .pt-reader__image');
    const indicator = (await page.locator(".pt-reader__indicator").textContent())?.trim();
    const loaded = await imageLoaded(readerImage);
    const source = await readerImage.getAttribute("src");
    readerSources.push(source ?? "");
    if (!loaded || indicator !== `${index + 1} / ${DOCUMENT_PAGE_COUNT}` || !source?.includes(orderId) || source.includes("/fake-comic/")) {
      readerNavigationOk = false;
    }
    if (index < DOCUMENT_PAGE_COUNT - 1) {
      const previousSource = source;
      await page.locator(".pt-reader__nav-row .pt-reader__nav-btn").last().click();
      await page.waitForFunction(
        ({ previous, expected }) => {
          const image = document.querySelector('[role="dialog"] .pt-reader__image');
          return image?.getAttribute("src") !== previous
            && document.querySelector(".pt-reader__indicator")?.textContent?.trim() === expected;
        },
        { previous: previousSource, expected: `${index + 2} / ${DOCUMENT_PAGE_COUNT}` },
        { timeout: 10000 },
      );
    }
  }
  check("reader: все 21 реальные страницы открываются по порядку", readerNavigationOk);
  check("reader: 21 уникальный URL страниц", new Set(readerSources).size === DOCUMENT_PAGE_COUNT, String(new Set(readerSources).size));
  await page.keyboard.press("Escape");
  await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 5000 });

  const pdfHref = await orderRow.locator(".pt-account-order-download").getAttribute("href");
  check("account: PDF ссылка видна и не является fixture", Boolean(pdfHref?.includes(orderId)) && !pdfHref?.includes("/fake-comic/"), pdfHref ?? "");
  const pdfResponse = await page.request.get(new URL(pdfHref, BASE).href);
  const pdfBuffer = Buffer.from(await pdfResponse.body());
  check("pdf: скачивание HTTP 200", pdfResponse.status() === 200, String(pdfResponse.status()));
  await fs.writeFile(path.join(TMP, "account-reader-download.pdf"), pdfBuffer);
  pdfChecks(pdfBuffer, "pdf");

  const secondContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const secondPage = await secondContext.newPage();
  await login(secondPage, EMAIL);
  const secondRow = secondPage.locator(`.pt-account-order[data-order-id="${orderId}"]`);
  const secondCover = secondRow.locator(".pt-account-order__cover-btn:not([disabled]) img");
  await secondCover.waitFor({ timeout: 15000 });
  check("second device: заказ READY с реальной обложкой", await imageLoaded(secondCover));
  await secondCover.click();
  await secondPage.waitForSelector('[role="dialog"] .pt-reader__image', { timeout: 15000 });
  const secondReaderSrc = await secondPage.locator('[role="dialog"] .pt-reader__image').getAttribute("src");
  check("second device: читалка открывает тот же заказ", Boolean(secondReaderSrc?.includes(orderId)), secondReaderSrc ?? "");
  const secondPdfHref = await secondRow.locator(".pt-account-order-download").getAttribute("href");
  const secondPdfResponse = await secondPage.request.get(new URL(secondPdfHref, BASE).href);
  check("second device: PDF доступен", secondPdfResponse.status() === 200 && Buffer.from(await secondPdfResponse.body()).toString("latin1").startsWith("%PDF-"));
  await secondContext.close();

  const storageRoot = path.resolve(process.env.STORAGE_LOCAL_DIR || ".data/storage");
  const coverExpected = await pixelHash(path.resolve("src/assets/fake-comic/cover.png"));
  const pageExpected = await pixelHash(path.resolve("src/assets/fake-comic/page-1.png"));
  const storedPages = await db.page.findMany({
    where: { orderId },
    select: { number: true, renderKey: true },
    orderBy: { number: "asc" },
  });
  check("storage: 21 сохранённый файл", storedPages.length === DOCUMENT_PAGE_COUNT, String(storedPages.length));
  let storageMatches = storedPages.length === DOCUMENT_PAGE_COUNT;
  for (const storedPage of storedPages) {
    const actual = await pixelHash(path.join(storageRoot, storedPage.renderKey));
    const expected = storedPage.number === 0 ? coverExpected : pageExpected;
    if (actual !== expected) storageMatches = false;
  }
  check("storage: все страницы попиксельно равны fake-provider artifacts", storageMatches);

  const characters = await db.character.findMany({ where: { orderId } });
  check("privacy: исходные фото удалены после READY", characters.length > 0 && characters.every((character) => character.photoKeys.length === 0 && character.photosDeletedAt !== null));
  check("browser: нет JS page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  if (orderId) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE name IN (${"book.story"}, ${"book.cover"}, ${"book.full"}) AND data->>${"orderId"} = ${orderId}`.catch(() => {});
    await db.setting.deleteMany({ where: { key: `flow2:resume-counter:${orderId}` } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId } }).catch(() => {});
    await db.order.delete({ where: { id: orderId } }).catch(() => {});
    await fs.rm(path.resolve(process.env.STORAGE_LOCAL_DIR || ".data/storage", "orders", orderId), { recursive: true, force: true }).catch(() => {});
  }
  await db.user.delete({ where: { email: EMAIL } }).catch(() => {});
  await db.$disconnect();
  const mailDir = path.resolve(process.env.PANELTALE_MAIL_OUTBOX_DIR || ".data/mail-outbox");
  const mailFiles = await fs.readdir(mailDir).catch(() => []);
  for (const file of mailFiles.filter((name) => name.startsWith("login-") && name.endsWith(".json"))) {
    const data = JSON.parse(await fs.readFile(path.join(mailDir, file), "utf8").catch(() => "{}"));
    if (data.to === EMAIL) await fs.unlink(path.join(mailDir, file)).catch(() => {});
  }
}

if (results.some((result) => !result.ok)) process.exit(1);
