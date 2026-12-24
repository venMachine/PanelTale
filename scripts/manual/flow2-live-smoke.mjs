import { createRequire } from "node:module";
import { promises as fs } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { API, BASE, EXE, toWebUrl } from "../../tests/browser-config.mjs";
import { lastLoginUrl } from "../../tests/browser-mail.mjs";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");
const requiredLiveEnv = {
  PANELTALE_LIVE_SMOKE: "1",
  AITUNNEL_LIVE: "1",
  GENERATION_PROVIDER: "aitunnel",
  PAYMENT_PROVIDER: "fake",
  VLM_QA_REQUIRED: "1",
  GENERATION_SPEND_LIMIT_BASE_RUB: "250",
  GENERATION_SPEND_LIMIT_PER_PAGE_RUB: "0",
};
for (const [key, expected] of Object.entries(requiredLiveEnv)) {
  if (process.env[key] !== expected) throw new Error(`Live smoke guard: ${key} must equal ${expected}`);
}
if (!process.env.AITUNNEL_API_KEY) throw new Error("Live smoke guard: AITUNNEL_API_KEY is required");
if (process.env.PANELTALE_TEST_GENERATION === "1") throw new Error("Live smoke guard: fake generation is forbidden");
const sharp = require("sharp");

const PAGE_COUNT = 2;
const DOCUMENT_PAGE_COUNT = PAGE_COUNT + 1;
const RESUME_ORDER_ID = process.env.PANELTALE_LIVE_ORDER_ID ?? "";
const RESUME_EMAIL = process.env.PANELTALE_LIVE_EMAIL ?? "";
if (Boolean(RESUME_ORDER_ID) !== Boolean(RESUME_EMAIL)) throw new Error("Live resume requires both orderId and email");
const EMAIL = RESUME_EMAIL || `flow2-live-${Date.now()}@example.com`;
const TMP = path.resolve("tests/.tmp");
const LIVE_LIMIT_RUB = 250;
const IMAGE_MODELS = ["gpt-image-2.6-sunburst", "flux-3-image", "flux-3-1-image"];
const STORY_MODELS = ["gemini-helium", "qwen4-max", "deepseek-v4.1-flash-1214"];
const results = [];
let orderId = RESUME_ORDER_ID;
let liveSummary = { orderId: RESUME_ORDER_ID, email: EMAIL, spentRub: 0, generations: [] };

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
const { db } = await import("../../src/lib/db.ts");
const { resumeFullComic } = await import("../../src/lib/flow2/recovery.ts");
const resumeDraft = RESUME_ORDER_ID ? await db.order.findUnique({
  where: { id: RESUME_ORDER_ID },
  select: { id: true, guestToken: true, status: true, pageCount: true, storyJson: true, user: { select: { email: true } } },
}) : null;
if (RESUME_ORDER_ID && (!resumeDraft || resumeDraft.user?.email !== EMAIL || resumeDraft.status !== "DRAFT"
  || resumeDraft.pageCount !== PAGE_COUNT || !resumeDraft.storyJson)) {
  throw new Error("Live resume guard: expected the same user, DRAFT, 2 pages and an existing story");
}
const browser = await chromium.launch({ headless: true, executablePath: EXE });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

try {
  if (!RESUME_ORDER_ID) {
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
  check("style: superhero и 2 страницы", page.url().includes("s=superhero") && page.url().includes(`p=${PAGE_COUNT}`));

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
  await page.waitForSelector(".story-result__title", { timeout: 300000 });
  check("story: сюжет и logline созданы", await page.locator(".story-result__logline").isVisible());
  } else {
    await login(page, EMAIL);
    check("auth: владелец сохранённого live-заказа вошёл в кабинет", page.url().includes("/account"));
    await page.evaluate(({ id, token }) => localStorage.setItem("pt_draft_ref", JSON.stringify({ id, token })), {
      id: resumeDraft.id,
      token: resumeDraft.guestToken,
    });
    await page.goto(`${BASE}/create/story`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.location.pathname === "/preview" || document.querySelector(".story-result__title"), undefined, { timeout: 60000 });
    const storyVisible = await page.locator(".story-result__title").isVisible().catch(() => false);
    check("story: сохранённый сюжет открыт без regenerate", storyVisible || page.url().includes("/preview"));
    const storyRows = await db.generation.findMany({ where: { orderId: RESUME_ORDER_ID, kind: "TEXT_STORY", status: "SUCCEEDED" } });
    check("story: повторного платного story-вызова нет", storyRows.length === 1, String(storyRows.length));
  }
  if (!page.url().includes("/preview")) await page.locator(".steps__arrow--next").click();
  await page.waitForURL(/preview/);
  await page.waitForSelector(".book-page", { timeout: 15000 });
  check("preview: до генерации только обложка", await page.locator(".book-page").count() === 1);
  if (RESUME_ORDER_ID) {
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector(".book-page", { timeout: 15000 });
  }

  const draftRef = await page.evaluate(() => JSON.parse(localStorage.getItem("pt_draft_ref") ?? "{}"));
  orderId = draftRef.id ?? "";
  check("preview: orderId сохранён", Boolean(orderId) && (!RESUME_ORDER_ID || orderId === RESUME_ORDER_ID), orderId);
  await page.locator(".regen").click();
  check("preview: обложка запущена только ручной кнопкой", await page.locator(".regen").isDisabled());
  await page.waitForSelector(".real-preview", { timeout: 600000 });
  await page.waitForFunction(() => !document.querySelector(".pay")?.disabled, undefined, { timeout: 600000 });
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

  const readyDeadline = Date.now() + 1800000;
  let order;
  do {
    order = await db.order.findUnique({ where: { id: orderId } });
    if (order?.status === "READY") break;
    await new Promise((resolveReady) => setTimeout(resolveReady, 1000));
  } while (Date.now() < readyDeadline);
  const generationRows = await db.generation.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
    select: { id: true, kind: true, model: true, status: true, attempts: true, costRub: true, requestMeta: true, createdAt: true },
  });
  const spentRub = generationRows.reduce((sum, row) => sum + Number(row.costRub ?? 0), 0);
  const generationSummary = generationRows.map((row) => ({
    kind: row.kind,
    model: row.model,
    status: row.status,
    attempts: row.attempts,
    costRub: Number(row.costRub ?? 0),
    requestId: typeof row.requestMeta?.requestId === "string" ? row.requestMeta.requestId : null,
  }));
  liveSummary = { orderId, email: EMAIL, status: order?.status ?? "missing", spentRub, generations: generationSummary };
  console.log(`LIVE_LEDGER ${JSON.stringify(liveSummary)}`);
  check("generation: заказ READY", order?.status === "READY", order?.status ?? "missing");
  check("ledger: фактическая стоимость не превышает 250 RUB", spentRub <= LIVE_LIMIT_RUB, spentRub.toFixed(4));
  const successfulRows = generationRows.filter((row) => row.status === "SUCCEEDED");
  check("ledger: каждый успешный вызов имеет cost_rub и live requestId", successfulRows.length > 0 && successfulRows.every((row) =>
    row.costRub !== null && typeof row.requestMeta?.requestId === "string" && !row.requestMeta.requestId.startsWith("fake-"),
  ));
  const kinds = Object.fromEntries(["TEXT_STORY", "CHARACTER_SHEET", "COVER", "PANEL", "VLM_QA"].map((kind) => [kind, generationRows.filter((row) => row.kind === kind && row.status === "SUCCEEDED").length]));
  check("ledger: live story, sheet, cover, 2 pages и 3 VLM", kinds.TEXT_STORY >= 1 && kinds.CHARACTER_SHEET >= 1 && kinds.COVER >= 1 && kinds.PANEL >= 2 && kinds.VLM_QA >= 3, JSON.stringify(kinds));
  const imageRows = generationRows.filter((row) => ["CHARACTER_SHEET", "COVER", "PANEL"].includes(row.kind));
  check("ledger: только подтверждённый image-каскад", imageRows.length > 0 && imageRows.every((row) => IMAGE_MODELS.includes(row.model)));
  check("ledger: только подтверждённый story-каскад", generationRows.filter((row) => row.kind === "TEXT_STORY").every((row) => STORY_MODELS.includes(row.model)));
  const coverModel = generationRows.find((row) => row.kind === "COVER" && row.status === "SUCCEEDED")?.model;
  const successfulPanelModels = generationRows.filter((row) => row.kind === "PANEL" && row.status === "SUCCEEDED").map((row) => row.model);
  check("ledger: страницы используют успешную cover-модель", Boolean(coverModel) && successfulPanelModels.length >= 2 && successfulPanelModels.every((model) => model === coverModel));
  if (order?.status !== "READY") throw new Error(`Live smoke stopped: ${order?.status ?? "missing"}; spent=${spentRub.toFixed(4)} RUB`);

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
  check(`reader: все ${DOCUMENT_PAGE_COUNT} реальные страницы открываются по порядку`, readerNavigationOk);
  check(`reader: ${DOCUMENT_PAGE_COUNT} уникальных URL страниц`, new Set(readerSources).size === DOCUMENT_PAGE_COUNT, String(new Set(readerSources).size));
  await page.keyboard.press("Escape");
  await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: 5000 });

  const pdfHref = await orderRow.locator(".pt-account-order-download").getAttribute("href");
  check("account: PDF ссылка видна и не является fixture", Boolean(pdfHref?.includes(orderId)) && !pdfHref?.includes("/fake-comic/"), pdfHref ?? "");
  const pdfResponse = await page.request.get(new URL(pdfHref, BASE).href);
  const pdfBuffer = Buffer.from(await pdfResponse.body());
  check("pdf: скачивание HTTP 200", pdfResponse.status() === 200, String(pdfResponse.status()));
  await fs.writeFile(path.join(TMP, `live-smoke-${orderId}.pdf`), pdfBuffer);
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
  const storedPages = await db.page.findMany({
    where: { orderId },
    select: { number: true, renderKey: true },
    orderBy: { number: "asc" },
  });
  check(`storage: ${DOCUMENT_PAGE_COUNT} сохранённых rendered files`, storedPages.length === DOCUMENT_PAGE_COUNT, String(storedPages.length));
  const storedHashes = [];
  let storedImagesValid = storedPages.length === DOCUMENT_PAGE_COUNT;
  for (const storedPage of storedPages) {
    if (!storedPage.renderKey) { storedImagesValid = false; continue; }
    const filePath = path.join(storageRoot, storedPage.renderKey);
    const stat = await fs.stat(filePath).catch(() => null);
    const metadata = stat ? await sharp(filePath).metadata().catch(() => null) : null;
    if (!stat || stat.size < 1024 || !metadata?.width || !metadata?.height) storedImagesValid = false;
    else storedHashes.push(await pixelHash(filePath));
  }
  check("storage: rendered files являются реальными изображениями", storedImagesValid);
  check("storage: rendered pages уникальны", new Set(storedHashes).size === DOCUMENT_PAGE_COUNT, String(new Set(storedHashes).size));
  const rawDir = path.join(storageRoot, "orders", orderId, "full", "r1", "raw");
  const rawPanelFiles = (await fs.readdir(rawDir).catch(() => [])).filter((name) => /^page-[1-9]\d*\.png$/.test(name));
  let rawStorageValid = rawPanelFiles.length === PAGE_COUNT;
  for (const name of rawPanelFiles) {
    const filePath = path.join(rawDir, name);
    const stat = await fs.stat(filePath).catch(() => null);
    const metadata = stat ? await sharp(filePath).metadata().catch(() => null) : null;
    if (!stat || stat.size < 1024 || !metadata?.width || !metadata?.height) rawStorageValid = false;
  }
  check("storage: исходные panel artifacts сохранены", rawStorageValid, String(rawPanelFiles.length));

  const characters = await db.character.findMany({ where: { orderId } });
  check("privacy: исходные фото удалены после READY", characters.length > 0 && characters.every((character) => character.photoKeys.length === 0 && character.photosDeletedAt !== null));
  let resumeRejected = false;
  let resumeEnqueued = false;
  let resumeError = null;
  try {
    await resumeFullComic(orderId, { db, enqueue: async () => { resumeEnqueued = true; throw new Error("READY resume must not enqueue"); } });
  } catch (error) {
    resumeRejected = true;
    resumeError = error;
  }
  const rowsAfterResume = await db.generation.findMany({ where: { orderId }, select: { costRub: true } });
  const paymentsAfterResume = await db.payment.findMany({ where: { orderId }, select: { status: true } });
  check("resume: READY отклоняется без новой generation/payment", resumeRejected && resumeError?.code === "INVALID_ORDER_STATUS" && !resumeEnqueued
    && rowsAfterResume.length === generationRows.length
    && rowsAfterResume.reduce((sum, row) => sum + Number(row.costRub ?? 0), 0) === spentRub
    && paymentsAfterResume.length === 1 && paymentsAfterResume[0].status === "SUCCEEDED", resumeError?.code);
  check("browser: нет JS page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
  liveSummary = { ...liveSummary, orderId, results };
  await fs.writeFile(path.join(TMP, "live-smoke-result.json"), JSON.stringify(liveSummary, null, 2));
  console.log(`LIVE_SMOKE_ARTIFACT ${path.join(TMP, "live-smoke-result.json")}`);
  await db.$disconnect();
  const mailDir = path.resolve(process.env.PANELTALE_MAIL_OUTBOX_DIR || ".data/mail-outbox");
  const mailFiles = await fs.readdir(mailDir).catch(() => []);
  for (const file of mailFiles.filter((name) => name.startsWith("login-") && name.endsWith(".json"))) {
    const data = JSON.parse(await fs.readFile(path.join(mailDir, file), "utf8").catch(() => "{}"));
    if (data.to === EMAIL) await fs.unlink(path.join(mailDir, file)).catch(() => {});
  }
}

if (results.some((result) => !result.ok)) process.exit(1);
