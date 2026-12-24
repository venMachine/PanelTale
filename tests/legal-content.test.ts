import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type LegalSection = { heading: string; text?: string };
type LocaleContent = {
  faq: { items: { photos: { a: string }; dialogue: { a: string } } };
  legal: {
    offer: { sections: LegalSection[] };
    privacy: { sections: LegalSection[] };
    consent: { sections: LegalSection[] };
  };
};

const LOCALES = ["ru", "en", "zh"] as const;
const PROVIDER_NAME = "Говорухин Илья Владимирович";
const PROVIDER_INN = "482615582704";
const CONTACT = "taya.talks.studio@gmail.com";
const LEGAL_CONTACT = "taya.talks.studio{'@'}gmail.com";

function locale(code: (typeof LOCALES)[number]): LocaleContent {
  return JSON.parse(readFileSync(join(process.cwd(), "apps/web/i18n/locales", `${code}.json`), "utf8")) as LocaleContent;
}

const DIALOGUE = {
  ru: "Нет. Реплики и подписи создаются вместе с иллюстрациями и находятся внутри изображений, поэтому отдельно отредактировать их на раскадровке нельзя. Пожелания к сюжету можно указать до генерации.",
  en: "No. Dialogue and captions are generated as part of the artwork, so you cannot edit them separately at a storyboard step. You can describe your story wishes before generation.",
  zh: "不可以。对白和文字说明会与插画一起生成并包含在图片中，因此无法在分镜步骤单独修改。您可以在生成前填写故事要求。",
} as const;

const FAQ_PHOTOS = {
  ru: "Фото нужны только для того, чтобы нарисовать героев. Для этого мы передаём их сервису обработки изображений, подробности в согласии на обработку фото. В успешно завершённых заказах исходные снимки удаляем только после успешной генерации всего комикса, а не после создания обложки или предпросмотра. В оплаченных заказах (PAID) и заказах с активной генерацией (GENERATING) исходные фотографии и листы персонажей сохраняются для продолжения и возобновления генерации. В отменённых (CANCELLED) и неудачных (FAILED) заказах исходные снимки удаляются через 30 дней после последнего изменения заказа (updatedAt). Брошенный черновик удаляется целиком через 30 дней после последнего изменения. Листы персонажей нужны для продолжения работы; в готовых заказах (READY) удаляем их через 90 дней после последнего изменения заказа (updatedAt). Без вашего согласия фото не принимаем.",
  en: "Photos are used only to draw the characters. We send them to an image-processing service, as explained in the photo-processing consent. For successfully completed orders, original photos are deleted only after the full comic has been successfully generated, not after the cover or preview. In paid orders (PAID) and orders with active generation (GENERATING), original photos and character sheets are retained so generation can continue or resume. In cancelled (CANCELLED) or failed (FAILED) orders, original photos are deleted 30 days after the order's last update (updatedAt). An abandoned draft and its files are deleted 30 days after its last update. Character sheets are kept so work can resume; in completed orders (READY), they are deleted 90 days after the order's last update (updatedAt). We do not accept photos without your consent.",
  zh: "照片仅用于绘制角色。我们会将照片交给图像处理服务，详见照片处理同意书。对于成功完成的订单，原始照片只会在整本漫画成功生成后删除，而不是在封面或预览生成后删除。在已付款（PAID）和正在生成（GENERATING）的订单中，原始照片和角色设定图会保留，以便继续或恢复生成。在已取消（CANCELLED）或失败（FAILED）的订单中，原始照片会在订单最后更新（updatedAt）30天后删除。被放弃的草稿及其文件会在最后更新30天后删除。角色设定图会保留以便继续制作；在已完成订单（READY）中，会在订单最后更新（updatedAt）90天后删除。未经您同意，我们不会接收照片。",
} as const;

const PRIVACY_PHOTOS = {
  ru: "Фотографии используются только для генерации комикса. Для выполнения заказа изображения и описания героев передаются AI-провайдеру. В успешно завершённых заказах исходные фотографии удаляются только после успешной генерации всего комикса, а не после создания обложки или предпросмотра. В оплаченных заказах (PAID) и заказах с активной генерацией (GENERATING) исходные фотографии и листы персонажей сохраняются для продолжения и возобновления генерации. В отменённых (CANCELLED) и неудачных (FAILED) заказах исходные фотографии удаляются через 30 дней после последнего изменения заказа (updatedAt). Брошенный черновик и его файлы удаляются через 30 дней после последнего изменения. Листы персонажей сохраняются для продолжения генерации; в готовых заказах (READY) они удаляются через 90 дней после последнего изменения заказа (updatedAt). Готовые страницы и PDF эта очистка не удаляет.",
  en: "Photos are used only to generate the comic. Images and character descriptions are sent to the AI provider to fulfil the order. For successfully completed orders, original photos are deleted only after the full comic has been successfully generated, not after the cover or preview. In paid orders (PAID) and orders with active generation (GENERATING), original photos and character sheets are retained so generation can continue or resume. In cancelled (CANCELLED) or failed (FAILED) orders, original photos are deleted 30 days after the order's last update (updatedAt). An abandoned draft and its files are deleted 30 days after its last update. Character sheets are kept so generation can resume; in completed orders (READY), they are deleted 90 days after the order's last update (updatedAt). This cleanup does not delete finished pages or PDFs.",
  zh: "照片仅用于生成漫画。为完成订单，图像和角色描述会传输给AI服务提供方。对于成功完成的订单，原始照片只会在整本漫画成功生成后删除，而不是在封面或预览生成后删除。在已付款（PAID）和正在生成（GENERATING）的订单中，原始照片和角色设定图会保留，以便继续或恢复生成。在已取消（CANCELLED）或失败（FAILED）的订单中，原始照片会在订单最后更新（updatedAt）30天后删除。被放弃的草稿及其文件会在最后更新30天后删除。角色设定图会保留以便继续生成；在已完成订单（READY）中，会在订单最后更新（updatedAt）90天后删除。此清理不会删除已完成的页面或PDF。",
} as const;

const CONSENT_PHOTOS = {
  ru: "Фотографии нужны только для создания комикса. Мы не используем их в рекламе. В успешно завершённых заказах исходные фотографии удаляются только после успешной генерации всего комикса, а не после создания обложки или предпросмотра. В оплаченных заказах (PAID) и заказах с активной генерацией (GENERATING) исходные фотографии и листы персонажей сохраняются для продолжения и возобновления генерации. В отменённых (CANCELLED) и неудачных (FAILED) заказах исходные фотографии удаляются через 30 дней после последнего изменения заказа (updatedAt). Брошенный черновик и его файлы удаляются через 30 дней после последнего изменения. В готовых заказах (READY) листы персонажей удаляются через 90 дней после последнего изменения заказа (updatedAt).",
  en: "Photos are used only to create the comic. We do not use them in advertising. For successfully completed orders, original photos are deleted only after the full comic has been successfully generated, not after the cover or preview. In paid orders (PAID) and orders with active generation (GENERATING), original photos and character sheets are retained so generation can continue or resume. In cancelled (CANCELLED) or failed (FAILED) orders, original photos are deleted 30 days after the order's last update (updatedAt). An abandoned draft and its files are deleted 30 days after its last update. In completed orders (READY), character sheets are deleted 90 days after the order's last update (updatedAt).",
  zh: "照片仅用于制作漫画，不会用于广告。对于成功完成的订单，原始照片只会在整本漫画成功生成后删除，而不是在封面或预览生成后删除。在已付款（PAID）和正在生成（GENERATING）的订单中，原始照片和角色设定图会保留，以便继续或恢复生成。在已取消（CANCELLED）或失败（FAILED）的订单中，原始照片会在订单最后更新（updatedAt）30天后删除。被放弃的草稿及其文件会在最后更新30天后删除。在已完成订单（READY）中，角色设定图会在订单最后更新（updatedAt）90天后删除。",
} as const;

describe("T-18 legal and content texts", () => {
  it.each(LOCALES)("%s names the actual provider without a name placeholder", (code) => {
    const content = locale(code);
    expect(content.legal.offer.sections[0].text).toContain(PROVIDER_NAME);
    expect(content.legal.offer.sections[0].text).toContain(PROVIDER_INN);
    expect(content.legal.privacy.sections[0].text).toContain(PROVIDER_NAME);
    expect(content.legal.privacy.sections[0].text).toContain(PROVIDER_INN);
    expect(JSON.stringify(content.legal)).not.toContain("ФИО самозанятого");
    expect(JSON.stringify(content.legal)).not.toContain("{'['}ИНН{']'}");
  });

  it("uses the same support contact in the footer", () => {
    const footer = readFileSync(join(process.cwd(), "apps/web/app/components/SiteFooter.vue"), "utf8");
    expect(footer).toContain(`href="mailto:${CONTACT}"`);
    expect(footer).not.toContain("hello@paneltale.ru");
  });

  it.each(LOCALES)("%s uses the same contact in every legal contact point", (code) => {
    const content = locale(code);
    const contactPoints = [
      content.legal.offer.sections[4],
      content.legal.privacy.sections[0],
      content.legal.privacy.sections[5],
      content.legal.consent.sections[3],
    ];
    for (const section of contactPoints) {
      expect(section.text).toContain(LEGAL_CONTACT);
    }
    expect(JSON.stringify(content.legal)).not.toContain("hello@paneltale.ru");
  });

  it.each(LOCALES)("%s does not promise a dialogue editor or server-side typesetting", (code) => {
    expect(locale(code).faq.items.dialogue.a).toBe(DIALOGUE[code]);
  });

  it.each(LOCALES)("%s describes photo retention accurately in the FAQ", (code) => {
    expect(locale(code).faq.items.photos.a).toBe(FAQ_PHOTOS[code]);
  });

  it.each(LOCALES)("%s describes photo and character-sheet retention in privacy", (code) => {
    expect(locale(code).legal.privacy.sections[2].text).toBe(PRIVACY_PHOTOS[code]);
  });

  it.each(LOCALES)("%s describes photo retention in consent", (code) => {
    expect(locale(code).legal.consent.sections[2].text).toBe(CONSENT_PHOTOS[code]);
  });

  it("does not pin the i18n base URL to localhost before the public domain is configured", () => {
    const config = readFileSync(join(process.cwd(), "apps/web/nuxt.config.ts"), "utf8");
    const i18nConfig = config.slice(config.indexOf("i18n: {"), config.indexOf("app: {"));
    expect(i18nConfig).not.toContain("localhost");
    expect(i18nConfig).not.toMatch(/^\s*baseUrl\s*:/m);
    expect(i18nConfig).toContain("TODO(V-1/deploy): set baseUrl to the public HTTPS origin");
  });
});
