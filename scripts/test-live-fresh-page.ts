import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { AitunnelFlow2ImageProvider } from "../src/lib/flow2/image-provider";
import { buildFlow2PagePrompt } from "../src/lib/flow2/image-prompts";
import { generateWithVlmAndTypeset } from "../src/lib/flow2/generate-with-vlm";
import { parseComicScript, type ComicScript } from "../src/lib/generation/script";

const orderId = "test-museum-star";
const revision = 1;
const modelId = process.env.MODEL_ID || "gpt-image-2.6-sunburst";
const outDir = path.join(process.cwd(), ".data", "storage", "test-fresh");

async function main() {
  if (process.env.AITUNNEL_LIVE !== "1") {
    throw new Error("AITUNNEL_LIVE=1 is required");
  }

  const script: ComicScript = parseComicScript({
    title: "Звезда для музея",
    logline: "Девочка Ника и оживший бронзовый кот Мартин возвращают пропавшую звезду в музейный витраж до рассвета.",
    locale: "ru",
    pageCount: 1,
    characterBible: {
      nika: {
        kind: "human",
        localizedName: "Ника",
        age: "11 лет",
        appearance: "Озорная девочка 11 лет, круглое лицо, большие карие глаза, лёгкие веснушки, решительная улыбка",
        hair: "Тёмно-рыжие волосы до плеч, небрежно убранные под фиолетовый берет",
        clothing: "Фиолетовый берет, тёплый жёлтый свитер, тёмно-синий плащ и коричневые ботинки",
        speechStyle: "Живая, смелая, немного торопливая речь",
        reference: null,
        baseCostume: null,
        costumeColors: null,
        emblem: null,
        species: null,
        size: null,
        coat: null,
        distinctiveFeatures: null,
      },
      martin: {
        kind: "animal",
        localizedName: "Мартин",
        age: "Ожившая статуэтка",
        appearance: null,
        hair: null,
        clothing: null,
        speechStyle: "Галантный, чуть важный тон старого стража музея",
        reference: null,
        baseCostume: null,
        costumeColors: null,
        emblem: null,
        species: "Бронзовый скульптурный кот",
        size: "Размером с крупную кошку",
        coat: "Потемневшая бронза с золотыми прожилками на ушах и хвосте",
        distinctiveFeatures: "Светящиеся бирюзовые глаза, гибкий металлический хвост, на шее маленький лунный медальон",
      },
    },
    arc: {
      setup: "В полночь из музейного витража пропала золотая звезда, и до рассвета нужно вернуть её на место.",
      development: "Ника и Мартин находят след на старой лестнице и ловят испуганную звезду.",
      climax: "Ника успокаивает звезду и обещает отнести её домой.",
      resolution: "На рассвете звезда снова сияет в витраже, а Ника и Мартин сидят на подоконнике.",
    },
    cover: {
      visual: "Ника и бронзовый кот Мартин смотрят на сияющий музейный витраж со звездой",
      shot: "wide establishing shot",
      composition: "Витраж в центре, герои на переднем плане",
      panels: [
        {
          pageNumber: 0,
          panelId: "cover-1",
          panelNumber: 1,
          region: { x: 0, y: 0, width: 1, height: 1 },
          visual: "Ника в фиолетовом берете и бронзовый кот Мартин на фоне светящегося витража со звездой",
          shot: "wide establishing shot",
          composition: "Герои в центре, витраж позади",
          action: "Ника держит светящуюся звезду",
          emotion: "Восторг",
          type: "cover-title",
          speaker: null,
          text: "Звезда для музея",
          safeZone: { x: 0.1, y: 0.05, width: 0.8, height: 0.15 },
          tailTarget: null,
          criticalAreas: [],
          continuity: { previousPanelId: null, nextPanelId: "p1-1" },
        },
      ],
    },
    pages: [
      {
        pageNumber: 1,
        pageId: "museum-p1",
        sourceSceneIndexes: [0],
        location: "Ночной зал музея и старая винтовая лестница",
        goal: "Найти пропавшую звезду и вернуть её в витраж до рассвета",
        conflict: "Звезда испугалась и улетела наверх по лестнице",
        action: "Ника и Мартин замечают след, поднимаются по лестнице, ловят звезду и успокаивают её",
        outcome: "Звезда найдена и готова вернуться домой",
        narrativeBeat: "Обнаружение следов — погоня — примирение",
        previousPageId: null,
        nextPageId: null,
        resolution: true,
        appearanceEvent: null,
        panels: [
          {
            pageNumber: 1,
            panelId: "p1-1",
            panelNumber: 1,
            region: { x: 0, y: 0, width: 1, height: 0.25 },
            visual: "Широкий план ночного музея: лунный свет падает из огромного готического витража с пустой нишей в форме звезды; по полу с золотыми искрами идут девочка Ника в фиолетовом берете и жёлтом свитере и бронзовый кот Мартин",
            shot: "wide establishing shot",
            composition: "Витраж справа, пустая ниша в форме звезды светится, Ника и Мартин в центре-справа",
            action: "Ника и Мартин входят в зал и смотрят на пустую нишу витража",
            emotion: "Тихое удивление и тревога",
            type: "narration",
            speaker: null,
            text: "В полночь из музейного витража пропала звезда. До рассвета оставался один час.",
            safeZone: { x: 0.03, y: 0.03, width: 0.44, height: 0.11 },
            tailTarget: null,
            criticalAreas: [],
            continuity: { previousPanelId: "cover-1", nextPanelId: "p1-2" },
          },
          {
            pageNumber: 1,
            panelId: "p1-2",
            panelNumber: 2,
            region: { x: 0, y: 0.25, width: 0.48, height: 0.29 },
            visual: "Средний план: Ника в фиолетовом берете и жёлтом свитере рассматривает золотые искры на полу у старой лестницы; её лицо повёрнуто к зрителю в три четверти, глаза и улыбка отчётливо видны",
            shot: "medium shot, three-quarter view",
            composition: "Ника в правой части кадра лицом к зрителю, золотые искры у её ботинок, спокойный тёмный фон слева",
            action: "Ника наклонилась и указывает пальцем на золотой след на полу",
            emotion: "Радостное возбуждение от находки",
            type: "dialogue",
            speaker: "Ника",
            text: "Мартин, след ведёт на старую лестницу!",
            safeZone: { x: 0.03, y: 0.28, width: 0.25, height: 0.11 },
            tailTarget: { x: 0.32, y: 0.41 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-1", nextPanelId: "p1-3" },
          },
          {
            pageNumber: 1,
            panelId: "p1-3",
            panelNumber: 3,
            region: { x: 0.48, y: 0.25, width: 0.52, height: 0.29 },
            visual: "Динамичный средний план: бронзовый кот Мартин с бирюзовыми глазами прыгает по перилам винтовой лестницы вверх, его морда и светящиеся глаза чётко повёрнуты к зрителю",
            shot: "medium dynamic action shot, low angle",
            composition: "Кот Мартин в центре-левой части кадра, диагональ перил уводит вверх вправо, тёмный фон в правом верхнем углу",
            action: "Мартин прыгает на перила и зовёт Нику за собой",
            emotion: "Азарт и решительность",
            type: "dialogue",
            speaker: "Мартин",
            text: "Тогда не стой — за мной!",
            safeZone: { x: 0.74, y: 0.28, width: 0.23, height: 0.11 },
            tailTarget: { x: 0.67, y: 0.43 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-2", nextPanelId: "p1-4" },
          },
          {
            pageNumber: 1,
            panelId: "p1-4",
            panelNumber: 4,
            region: { x: 0, y: 0.54, width: 0.48, height: 0.24 },
            visual: "Средне-крупный план на лестничной площадке: Ника поймала маленькую светящуюся золотую звезду в свои ладони, звезда мягко освещает её удивлённые глаза и берет, фиолетовый берет чуть съехал набок",
            shot: "medium close-up action",
            composition: "Ника в центре-справа с чашечкой ладоней и звездой, спокойная тёмная стена слева и снизу",
            action: "Ника бережно держит светящуюся звезду в ладонях",
            emotion: "Нежность и удивление",
            type: "narration",
            speaker: null,
            text: "Звезда билась в её ладонях, как маленький тёплый зверёк.",
            safeZone: { x: 0.03, y: 0.69, width: 0.42, height: 0.075 },
            tailTarget: null,
            criticalAreas: [],
            continuity: { previousPanelId: "p1-3", nextPanelId: "p1-5" },
          },
          {
            pageNumber: 1,
            panelId: "p1-5",
            panelNumber: 5,
            region: { x: 0.48, y: 0.54, width: 0.52, height: 0.24 },
            visual: "Эмоциональный средне-крупный план: Ника обнимает бронзового кота Мартына одной рукой, в другой ладони у неё светится золотая звезда; Ника полностью повёрнута лицом к зрителю в три четверти, её глаза, нос, улыбка и веснушки ясно видны, Мартин мурлычет рядом",
            shot: "medium close-up emotional reaction, three-quarter view",
            composition: "Ника лицом к зрителю в правой части кадра, кот Мартин прижался к её плечу слева, спокойный тёплый фон в левом верхнем углу",
            action: "Ника обнимает Мартына и звезду, глядя прямо с тёплой улыбкой",
            emotion: "Тепло, облегчение и дружба",
            type: "dialogue",
            speaker: "Ника",
            text: "Теперь ты не потеряешься. Мы вернём тебя домой!",
            safeZone: { x: 0.51, y: 0.565, width: 0.25, height: 0.105 },
            tailTarget: { x: 0.79, y: 0.63 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-4", nextPanelId: "p1-6" },
          },
          {
            pageNumber: 1,
            panelId: "p1-6",
            panelNumber: 6,
            region: { x: 0, y: 0.78, width: 1, height: 0.22 },
            visual: "Кинематографичный широкий финальный план: розовый рассвет за готическим витражом, золотая звезда снова сияет в своей нише, а Ника и бронзовый кот Мартин сидят на широком подоконнике справа и смотрят на витраж",
            shot: "extreme wide cinematic finale",
            composition: "Сияющий витраж слева и в центре, Ника и Мартин на подоконнике справа, мягкие лучи рассвета, спокойное небо слева вверху",
            action: "Звезда вернулась в витраж, Ника и Мартин любуются рассветом",
            emotion: "Спокойное счастье и завершение",
            type: "narration",
            speaker: null,
            text: "И с тех пор каждое утро в музее начиналось с маленького чуда.",
            safeZone: { x: 0.03, y: 0.81, width: 0.45, height: 0.10 },
            tailTarget: null,
            criticalAreas: [],
            continuity: { previousPanelId: "p1-5", nextPanelId: null },
          },
        ],
      },
    ],
  });

  const page = script.pages[0];
  const prompt = buildFlow2PagePrompt({
    script,
    pageNumber: 1,
    styleId: "fantasy",
    textMode: "art-only",
  });

  const provider = new AitunnelFlow2ImageProvider(modelId, { explicitStart: true });
  const started = Date.now();
  const result = await generateWithVlmAndTypeset({
    provider,
    modelId,
    prompt,
    resolution: "2K",
    aspectRatio: "2:3",
    pageNumber: 1,
    references: [],
    panels: page.panels,
    script,
    orderId,
    revision,
    textMode: "art-only",
    maxRetries: 1,
    context: `Page 1/1, style=fantasy, test=${orderId}`,
  });

  await fs.mkdir(outDir, { recursive: true });
  const rawMeta = await sharp(result.artifact.image).metadata();
  await fs.writeFile(path.join(outDir, "raw.png"), result.artifact.image);
  await fs.writeFile(path.join(outDir, "page.png"), result.renderResult.pageImage);

  const cropFiles: string[] = [];
  for (const panel of page.panels) {
    const left = Math.round(panel.region.x * (rawMeta.width ?? 1024));
    const top = Math.round(panel.region.y * (rawMeta.height ?? 1536));
    const width = Math.round(panel.region.width * (rawMeta.width ?? 1024));
    const height = Math.round(panel.region.height * (rawMeta.height ?? 1536));
    const fileName = `crop-${panel.panelNumber}.png`;
    await sharp(result.renderResult.pageImage)
      .extract({ left, top, width, height })
      .png()
      .toFile(path.join(outDir, fileName));
    cropFiles.push(fileName);
  }

  const summary = {
    elapsedSec: Math.round((Date.now() - started) / 1000),
    modelId,
    costRub: result.artifact.costRub,
    retryCount: result.retryCount,
    warnings: result.warnings,
    vlmCosts: result.vlmCosts,
    totalVlmCostRub: Number(result.vlmCosts.reduce((sum, item) => sum + (item.costRub ?? 0), 0).toFixed(2)),
    rawKey: result.renderResult.rawKey,
    renderKey: result.renderResult.renderKey,
    outDir,
    cropFiles,
  };
  console.log(`RESULT_JSON=${JSON.stringify(summary)}`);
}

main().catch((error) => {
  console.error("TEST_FAILED", error);
  process.exit(1);
});
