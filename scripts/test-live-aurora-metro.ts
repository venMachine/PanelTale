import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { AitunnelFlow2ImageProvider } from "../src/lib/flow2/image-provider";
import { buildFlow2PagePrompt } from "../src/lib/flow2/image-prompts";
import { generateWithVlmAndTypeset } from "../src/lib/flow2/generate-with-vlm";
import { parseComicScript } from "../src/lib/generation/script";

const orderId = "test-aurora-metro-typeset";
const revision = 1;
const modelId = process.env.MODEL_ID || "gpt-image-2.6-sunburst";
const outDir = path.join(process.cwd(), ".data", "storage", "test-aurora-metro");

async function main() {
  if (process.env.AITUNNEL_LIVE !== "1") {
    throw new Error("AITUNNEL_LIVE=1 is required");
  }

  const script = parseComicScript({
    title: "Аврора: Последний поезд",
    logline: "Супергероиня Аврора обесточивает опасный кабель в ночном метро и спасает застрявших пассажиров, а утром возвращается домой к матери.",
    locale: "ru",
    pageCount: 1,
    characterBible: {
      aurora: {
        kind: "human",
        localizedName: "Аврора",
        age: "27 лет",
        appearance: "Взрослая уверенная женщина 27 лет, серьёзное сосредоточенное лицо с высокими скулами, выразительные серые глаза, решительный взгляд без улыбки во время спасения",
        hair: "Длинные розовые волосы до лопаток, собранные назад или развивающиеся на ветру",
        clothing: "Боевой костюм супергероини: тёмно-синий почти чёрный облегающий костюм с белой звездой на груди, тёмные сапоги и наручи",
        speechStyle: "Короткие, чёткие, взрослые команды и спокойные уверенные реплики",
        reference: null,
        baseCostume: "Тёмно-синий боевой костюм с белой звездой на груди, светящиеся розовые энергетические щиты в руках",
        costumeColors: "Тёмно-синий, чёрный, белая звезда, неоново-розовая энергия",
        emblem: "Белая пятиконечная звезда на груди",
        species: null,
        size: null,
        coat: null,
        distinctiveFeatures: "Розовые волосы, розовое энергетическое свечение при использовании силы, в финале бежевый домашний свитер и лёгкое пятно сажи на щеке",
      },
      passenger: {
        kind: "human",
        localizedName: "Пассажир в очках",
        age: "35 лет",
        appearance: "Взрослый мужчина 35 лет с короткими каштановыми волосами и круглыми очками, испуганное лицо",
        hair: "Короткие каштановые волосы",
        clothing: "Тёмно-серое зимнее пальто и жёлтый шарф",
        speechStyle: "Испуганные, торопливые фразы",
        reference: null,
        baseCostume: null,
        costumeColors: null,
        emblem: null,
        species: null,
        size: null,
        coat: null,
        distinctiveFeatures: "Круглые очки и жёлтый шарф",
      },
      mother: {
        kind: "human",
        localizedName: "Мама Авроры",
        age: "48 лет",
        appearance: "Тёплая взрослая женщина 48 лет, добрые глаза, лёгкая улыбка, тёмные волосы, собранные в пучок",
        hair: "Тёмные волосы в пучке",
        clothing: "Мягкая зелёная домашняя блуза и льняной фартук",
        speechStyle: "Заботливый, чуть строгий материнский тон",
        reference: null,
        baseCostume: null,
        costumeColors: null,
        emblem: null,
        species: null,
        size: null,
        coat: null,
        distinctiveFeatures: null,
      },
    },
    arc: {
      setup: "Ночью в пустом метро обрывается высоковольтный кабель, а в застрявшем вагоне остаются пассажиры.",
      development: "Аврора останавливает электрическую дугу розовым щитом и силой раздвигает заклинившие двери вагона.",
      climax: "Она выводит людей на улицу в утренний рассвет, где пассажир пытается её поблагодарить.",
      resolution: "Дома на тёплой кухне мама Авроры замечает сажу на её щеке и напоминает о пропущенном ужине.",
    },
    cover: {
      visual: "Супергероиня Аврора с розовыми волосами стоит на ночной платформе метро с розовым энергетическим щитом в руке",
      shot: "dramatic low-angle full body shot",
      composition: "Аврора в центре, тёмный тоннель метро позади",
      panels: [
        {
          pageNumber: 0,
          panelId: "cover-1",
          panelNumber: 1,
          region: { x: 0, y: 0, width: 1, height: 1 },
          visual: "Аврора в тёмно-синем костюме с белой звездой на фоне ночного метро в розовом свечении",
          shot: "dramatic low-angle full body shot",
          composition: "Аврора в центре, тоннель позади",
          action: "Аврора стоит на платформе с розовым щитом",
          emotion: "Сосредоточенность и сила",
          type: "cover-title",
          speaker: null,
          text: "Аврора: Последний поезд",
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
        pageId: "aurora-metro-p1",
        sourceSceneIndexes: [0],
        location: "Ночная станция метро, тоннель, городская улица на рассвете и тёплая кухня",
        goal: "Обезвредить оборванный кабель и вывести пассажиров из застрявшего вагона",
        conflict: "Под напряжением находится кабель, а двери вагона заклинило с людьми внутри",
        action: "Аврора гасит электрическую дугу розовой энергией, открывает двери вагона и выводит людей к утреннему свету",
        outcome: "Пассажиры спасены, Аврора возвращается домой на кухню к матери",
        narrativeBeat: "Опасность — спасение — тёплый домашний эпилог",
        previousPageId: null,
        nextPageId: null,
        resolution: true,
        appearanceEvent: null,
        panels: [
          {
            pageNumber: 1,
            panelId: "p1-1",
            panelNumber: 1,
            region: { x: 0, y: 0, width: 1, height: 0.22 },
            visual: "Широкий план пустой станции метро ночью: холодный сине-голубой свет ламп, длинная платформа, Аврора в тёмно-синем костюме с розовыми волосами идёт вдоль края платформы, вдали в тоннеле видны искры",
            shot: "wide establishing shot",
            composition: "Платформа уходит вдаль, Аврора справа внизу, тёмные тёмно-синие своды и стены слева вверху",
            action: "Аврора идёт по ночной платформе метро к источнику искр в тоннеле",
            emotion: "Тихая настороженность перед угрозой",
            type: "narration",
            speaker: null,
            text: "02:13 НОЧИ. В МЕТРО ОБРЫВАЕТСЯ КАБЕЛЬ.",
            safeZone: { x: 0.03, y: 0.03, width: 0.48, height: 0.10 },
            tailTarget: null,
            criticalAreas: [],
            continuity: { previousPanelId: "cover-1", nextPanelId: "p1-2" }
          },
          {
            pageNumber: 1,
            panelId: "p1-2",
            panelNumber: 2,
            region: { x: 0, y: 0.22, width: 0.50, height: 0.28 },
            visual: "Динамичный крупный план: Аврора на рельсах наклонилась и поймала оборванный искрящий кабель рукой, вокруг кисти яркое розовое и бело-фиолетовое свечение, её серьёзное лицо в три четверти освещено электрическими вспышками",
            shot: "dynamic medium close-up",
            composition: "Аврора в центре-справа крупно, лицо открыто, тёмная стена тоннеля в верхнем левом углу",
            action: "Аврора ладонью удерживает искрящий кабель и кричит предупреждение",
            emotion: "Собранность и мощь",
            type: "dialogue",
            speaker: "Аврора",
            text: "ОТОЙДИ! КАБЕЛЬ ПОД НАПРЯЖЕНИЕМ!",
            safeZone: { x: 0.03, y: 0.25, width: 0.27, height: 0.09 },
            tailTarget: { x: 0.27, y: 0.38 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-1", nextPanelId: "p1-3" }
          },
          {
            pageNumber: 1,
            panelId: "p1-3",
            panelNumber: 3,
            region: { x: 0.50, y: 0.22, width: 0.50, height: 0.28 },
            visual: "Средний план внутри тёмного вагона метро с красными аварийными огнями: мужчина в очках и жёлтом шарфе прижал ладони к стеклу двери и кричит, позади него видны пассажиры с детьми",
            shot: "medium eye-level shot",
            composition: "Мужчина в центре-правой части крупно, лицо у стекла хорошо видно, тёмный верх вагона слева вверху свободен",
            action: "Мужчина стучит по стеклу двери вагона и просит помощи",
            emotion: "Сильный страх и надежда",
            type: "dialogue",
            speaker: "Пассажир в очках",
            text: "ДВЕРИ ЗАСТРЯЛИ! В ВАГОНЕ ДЕТИ!",
            safeZone: { x: 0.53, y: 0.25, width: 0.26, height: 0.09 },
            tailTarget: { x: 0.76, y: 0.39 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-2", nextPanelId: "p1-4" }
          },
          {
            pageNumber: 1,
            panelId: "p1-4",
            panelNumber: 4,
            region: { x: 0, y: 0.50, width: 0.54, height: 0.25 },
            visual: "Драматичный ракурс снизу: Аврора стоит между створками дверей вагона и с силой раздвигает их руками, из вагона льётся тёплый золотистый свет, её лицо серьёзно и напряжено, розовые волосы и белая звезда на груди хорошо видны",
            shot: "dramatic low-angle medium shot",
            composition: "Аврора в центре панели крупно, лицо полностью открыто, тёмный верх тоннеля слева свободен",
            action: "Аврора раздвигает заклинившие двери вагона и призывает пассажира держаться за неё",
            emotion: "Физическое усилие и решимость",
            type: "dialogue",
            speaker: "Аврора",
            text: "ДЕРЖИСЬ ЗА МЕНЯ. Я ОТКРОЮ ДВЕРИ.",
            safeZone: { x: 0.03, y: 0.66, width: 0.28, height: 0.075 },
            tailTarget: { x: 0.28, y: 0.58 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-3", nextPanelId: "p1-5" }
          },
          {
            pageNumber: 1,
            panelId: "p1-5",
            panelNumber: 5,
            region: { x: 0.54, y: 0.50, width: 0.46, height: 0.25 },
            visual: "Городская улица у выхода из метро на золотом утреннем рассвете: пассажир в очках и жёлтом шарфе выходит из подземки в тёплый солнечный свет и протягивает руку к уходящей Авроре, позади него освобождённые люди",
            shot: "cinematic wide-medium shot",
            composition: "Пассажир в центре-справа, тёплый свет неба и фасада здания слева вверху",
            action: "Пассажир благодарит Аврору на фоне золотого рассвета",
            emotion: "Облегчение, благодарность и тёплый свет",
            type: "dialogue",
            speaker: "Пассажир в очках",
            text: "КТО ТЫ ТАКАЯ? ПОДОЖДИ, Я ХОЧУ ПОБЛАГОДАРИТЬ!",
            safeZone: { x: 0.57, y: 0.66, width: 0.26, height: 0.075 },
            tailTarget: { x: 0.76, y: 0.60 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-4", nextPanelId: "p1-6" }
          },
          {
            pageNumber: 1,
            panelId: "p1-6",
            panelNumber: 6,
            region: { x: 0, y: 0.75, width: 1, height: 0.25 },
            visual: "Тёплая домашняя кухня утром: мягкий золотистый солнечный свет из окна, Аврора в бежевом вязаном свитере сидит за столом с небольшим пятном сажи на щеке, её мама в зелёной блузе и фартуке стоит рядом с чайником и заботливо смотрит на неё, на подоконнике спит кот",
            shot: "cinematic warm medium shot",
            composition: "Аврора сидит справа, мама стоит слева в центре, тёплая стена с полками в верхнем правом углу",
            action: "Мама наливает чай и спрашивает Аврору про пропущенный ужин и сажу",
            emotion: "Домашнее тепло, забота и лёгкий юмор",
            type: "dialogue",
            speaker: "Мама Авроры",
            text: "ТЫ ОПЯТЬ ПРОПУСТИЛА УЖИН. И ПОЧЕМУ НА ТЕБЕ САЖА?",
            safeZone: { x: 0.53, y: 0.78, width: 0.42, height: 0.09 },
            tailTarget: { x: 0.28, y: 0.87 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-5", nextPanelId: null }
          },
        ],
      },
    ],
  });
  const page = script.pages[0]!;
  const prompt = buildFlow2PagePrompt({
    script,
    pageNumber: 1,
    styleId: "modern-superhero",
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
    context: `Page 1/1, style=modern-superhero, test=${orderId}`,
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
