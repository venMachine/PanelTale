// Браузерная проверка мастера (DOM, без скриншотов).
// node tests/browser-check.mjs
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(resolve(process.cwd(), "package.json"));
const { chromium } = require("playwright-core");

const BASE = "http://localhost:3210";
const EXE = `${process.env.USERPROFILE}/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe`;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
const JPEG = Buffer.from("ffd8ffe000104a46494600010200000100010000", "hex");
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(10)]);
const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });

const browser = await chromium.launch({ headless: true, executablePath: EXE });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on("request", async (r) => {
  if (r.url().includes("/api/drafts/") && r.method() === "PATCH") {
    try { console.log("PATCH story:", JSON.stringify(JSON.parse(r.postData()).storyAnswers)); } catch { /* */ }
  }
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const q = () => new URL(page.url()).searchParams;

// --- 1. Мастер: heroes, загрузка трёх форматов ---
await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await page.fill("#h1-name", "Маша");
await page.fill("#h1-relation", "Жена");

const slotInput = (n) => page.locator("input[type=file]").nth(n);
await slotInput(0).setInputFiles(file("a.png", "image/png", PNG));
await page.waitForTimeout(3500);
check("загрузка PNG: превью появилось", await page.locator(".photo-slot__preview").first().isVisible());
const src1 = await page.locator(".photo-slot__preview").first().getAttribute("src");
check("PNG: URL подписан (?e=&s=), без guestToken", /\?e=\d+&s=[0-9a-f]{64}$/.test(src1 ?? "") && !(src1 ?? "").includes("?t="), src1?.slice(0, 80));

await slotInput(1).setInputFiles(file("b.jpg", "image/jpeg", JPEG));
await page.waitForSelector(".photo-slot__preview >> nth=1", { timeout: 20000 });
await slotInput(2).setInputFiles(file("c.webp", "image/webp", WEBP));
await page.waitForSelector(".photo-slot__preview >> nth=2", { timeout: 20000 });
check("JPG и WebP загружены (3 превью)", (await page.locator(".photo-slot__preview").count()) === 3);

await slotInput(0).setInputFiles(file("d.png", "image/png", PNG));
await page.waitForTimeout(1500);
check("4-я фотография: ошибка лимита", await page.locator(".heroes-error").filter({ hasText: /3 фотографии|3 photos|3 张/ }).count() === 1);

// неподдерживаемый файл
await slotInput(0).setInputFiles(file("e.png", "image/png", Buffer.from("not image")));
await page.waitForTimeout(1200);
check("неподдерживаемый файл: ошибка формата", await page.locator(".heroes-error").first().isVisible());

// >10 МБ — на свежем герое с пустыми слотами
await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
await page.click(".add-hero");
await page.waitForTimeout(800);
await slotInput(0).setInputFiles(file("big.png", "image/png", Buffer.alloc(11 * 1024 * 1024, 1)));
await page.waitForTimeout(2000);
check("файл >10МБ: ошибка размера", await page.locator(".heroes-error").filter({ hasText: /10 МБ|10 MB/ }).count() === 1);
await page.click(".text-button"); // убрать пустого героя из size-теста
await page.waitForTimeout(600);
await page.click(".cast-person >> nth=0");
await page.waitForTimeout(800);

// --- 2. Замена: клик по слоту (replaceTarget), затем новый файл ---
const oldSlotSrc = await page.locator(".photo-slot__preview").nth(1).getAttribute("src");
await page.locator(".photo-slot").nth(1).click();
await page.waitForTimeout(300);
await slotInput(1).setInputFiles(file("b2.jpg", "image/jpeg", JPEG));
await page.waitForTimeout(2500);
const src2 = await page.locator(".photo-slot__preview").nth(1).getAttribute("src");
check("замена: URL сменился (версионирование)", oldSlotSrc !== src2 && src2 !== null);
const fetchNew = await (async () => { const r = await fetch(src2); return { status: r.status, type: r.headers.get("content-type"), size: (await r.arrayBuffer()).byteLength }; })();
check("замена: новый URL отдаёт новый файл сразу", fetchNew.status === 200 && fetchNew.size > 0 && (fetchNew.type ?? "").startsWith("image/"), JSON.stringify(fetchNew));
const fetchOld = await (async () => (await fetch(oldSlotSrc)).status)();
check("замена: старый URL больше не отдаёт файл", fetchOld === 404, String(fetchOld));
void src1;
// повторная замена подряд
await page.locator(".photo-slot").nth(1).click();
await page.waitForTimeout(300);
await slotInput(1).setInputFiles(file("b3.jpg", "image/jpeg", JPEG));
await page.waitForTimeout(3000);
const src3 = await page.locator(".photo-slot__preview").nth(1).getAttribute("src");
check("вторая замена подряд: URL снова сменился", src2 !== src3 && src3 !== null);

// удаление
await page.locator(".photo-slot__remove").nth(2).click();
await page.waitForTimeout(1500);
check("удаление: осталось 2 превью", (await page.locator(".photo-slot__preview").count()) === 2);

// --- 3. Второй герой, данные не смешиваются ---
await page.click(".add-hero");
await page.waitForTimeout(800);
await page.fill("input[id$='-name'] >> nth=0", "Саша");
await page.fill("textarea[id$='-appearance'] >> nth=0", "Рыжий");
await page.waitForTimeout(500);
await page.click(".cast-person >> nth=0");
await page.waitForTimeout(600);
const hero1Name = await page.inputValue("input[id$='-name'] >> nth=0");
check("два героя: данные не смешиваются", hero1Name === "Маша", hero1Name);

// --- 4. Согласие блокирует «Далее» ---
async function clickNext() {
  const edge = page.locator(".wizard-edge--next");
  if (await edge.isVisible().catch(() => false)) await edge.click();
  else await page.click(".wizard-nav__next");
}
const beforeUrl = page.url();
await clickNext();
await page.waitForTimeout(800);
check("без согласия переход заблокирован с сообщением", page.url() === beforeUrl && (await page.locator(".heroes-error").count()) >= 1);
await page.check("#photo-consent");
await page.waitForTimeout(300);
console.log("DEBUG isChecked:", await page.isChecked("#photo-consent"));
console.log("DEBUG cache:", await page.evaluate(() => localStorage.getItem("pt_book_draft_v1")));
await clickNext();
await page.waitForTimeout(1500);
console.log("DEBUG url:", page.url(), "error:", await page.locator(".heroes-error").textContent().catch(() => "нет"));
check("с согласием переход на story, o/s/p/f сохранены", q().get("o") === "birthday" && q().get("s") === "manga" && q().get("p") === "100" && q().get("f") === "print", page.url());

// --- 5. Story: обязательные вопросы ---
await clickNext();
await page.waitForTimeout(800);
check("без обязательных ответов переход на preview заблокирован", !page.url().includes("/preview"));
await page.fill("#meeting", "В кофейне");
await page.click(".story-question__label >> nth=1");
await page.waitForTimeout(400);
await page.fill("#likes", "Горы и кошки");
await page.fill("#dedication-to", "Маше");
await clickNext();
await page.waitForTimeout(1800);
check("переход на preview", page.url().includes("/preview"));
await page.waitForTimeout(2000);
const dbg = await page.evaluate(async () => {
  const ref = JSON.parse(localStorage.getItem("pt_draft_ref"));
  const r = await fetch(`http://localhost:3100/api/drafts/${ref.id}`, { headers: { "x-draft-token": ref.token } });
  const d = (await r.json()).draft;
  return { story: d.story, dedication: d.dedication, cache: JSON.parse(localStorage.getItem("pt_book_draft_v1")).story };
});
console.log("DEBUG server story:", JSON.stringify(dbg));

// --- 6. Перезагрузка: текст и фото восстанавливаются ---
await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const restoredName = await page.inputValue("input[id$='-name'] >> nth=0");
const restoredPhotos = await page.locator(".photo-slot__preview").count();
check("перезагрузка: имя героя восстановлено", restoredName === "Маша", restoredName);
check("перезагрузка: фото восстановлены (2)", restoredPhotos === 2, String(restoredPhotos));
const photoLoads = await page.locator(".photo-slot__preview").first().evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
check("перезагрузка: фото реально отображается", photoLoads === true);

// --- 7. «Закрытие вкладки» = новая страница в том же контексте ---
const page2 = await context.newPage();
await page2.goto(`${BASE}/create/story`, { waitUntil: "networkidle" });
await page2.waitForTimeout(2000);
const meeting = await page2.inputValue("#meeting");
check("новая вкладка: текст истории восстановлен", meeting === "В кофейне", meeting);
const dedTo = await page2.inputValue("#dedication-to");
check("новая вкладка: посвящение восстановлено", dedTo === "Маше", dedTo);
await page2.close();

// --- 8. RU: print доступен в preview ---
await page.goto(`${BASE}/preview?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
check("RU: обе карточки формата", (await page.locator(".format-option").count()) === 2);

// --- 9. EN: только digital, f=print нормализуется без мелькания ---
await page.goto(`${BASE}/en/preview?o=birthday&s=manga&p=100&f=print`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1200);
const formatCount = await page.locator(".format-option").count();
check("EN: только одна (цифровая) карточка, без мелькания print", formatCount === 1, String(formatCount));
check("EN: печать/доставка не отображаются", (await page.locator("text=/CDEK|printed|print shop/i").count()) === 0);
// лендинг EN: печатной карточки нет
await page.goto(`${BASE}/en/#prices`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
check("EN лендинг: одна ценовая карточка", (await page.locator(".offer").count()) === 1);

// --- 10. Backend недоступен: честная ошибка ---
await page.goto(`${BASE}/create/heroes?o=birthday&s=manga&p=100&f=print`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.context().setOffline(true);
await slotInput(0).setInputFiles(file("offline.png", "image/png", PNG));
await page.waitForTimeout(2500);
check("backend недоступен: честное сообщение об ошибке сети", (await page.locator(".heroes-error").count()) >= 1);
await page.context().setOffline(false);

check("страница без pageerror", errors.length === 0, errors.join("|").slice(0, 200));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== ${results.length - failed}/${results.length} PASS ===`);
await browser.close();
process.exit(failed ? 1 : 0);
