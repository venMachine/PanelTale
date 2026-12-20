import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { AitunnelFlow2ImageProvider } from "../src/lib/flow2/image-provider";
import { buildFlow2PagePrompt } from "../src/lib/flow2/image-prompts";
import { generateWithVlmAndTypeset } from "../src/lib/flow2/generate-with-vlm";
import { parseComicScript, type ComicScript } from "../src/lib/generation/script";

const orderId = "test-aurora-cablecar";
const revision = 1;
const modelId = process.env.MODEL_ID || "gpt-image-2.6-sunburst";
const outDir = path.join(process.cwd(), ".data", "storage", "test-aurora");

async function main() {
  if (process.env.AITUNNEL_LIVE !== "1") {
    throw new Error("AITUNNEL_LIVE=1 is required");
  }

  const script: ComicScript = parseComicScript({
    title: "Пять минут для Авроры",
    logline: "Супергероиня Аврора спасает пассажиров падающей канатной дороги в День святого Валентина, пока её ждёт свидание.",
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
        distinctiveFeatures: "Розовые волосы, розовое энергетическое свечение при использовании силы, в финале бежевый тренч и красный шарф",
      },
      boy: {
        kind: "human",
        localizedName: "Мальчик в кабине",
        age: "7 лет",
        appearance: "Испуганный семилетний мальчик, тёмные волосы, широко раскрытые глаза",
        hair: "Короткие тёмные волосы",
        clothing: "Красная зимняя куртка и синий шарф",
        speechStyle: "Перепуганный детский крик",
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
      setup: "Вечером 14 февраля трос канатной дороги над ночным городом лопается, кабина с пассажирами начинает падать.",
      development: "Аврора бросается к кабине и останавливает её падение светящимся энергетическим щитом.",
      climax: "Удерживая тяжёлую кабину, Аврора докладывает спасателям по рации и просит выводить людей.",
      resolution: "Позже Аврора уже в гражданском пальто и с красным шарфом смотрит в телефон: она опаздывает на свидание.",
    },
    cover: {
      visual: "Супергероиня Аврора с розовыми волосами парит над ночным городом с розовым энергетическим щитом",
      shot: "dramatic low-angle full body shot",
      composition: "Аврора в центре, ночной город и гирлянды сердец внизу",
      panels: [
        {
          pageNumber: 0,
          panelId: "cover-1",
          panelNumber: 1,
          region: { x: 0, y: 0, width: 1, height: 1 },
          visual: "Аврора в тёмно-синем костюме с белой звездой парит над ночным городом в розовом свечении",
          shot: "dramatic low-angle full body shot",
          composition: "Аврора в центре, город внизу",
          action: "Аврора летит к зрителю с поднятым энергетическим щитом",
          emotion: "Сосредоточенность и сила",
          type: "cover-title",
          speaker: null,
          text: "Пять минут для Авроры",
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
        pageId: "aurora-p1",
        sourceSceneIndexes: [0],
        location: "Ночной центр города, канатная дорога и улица у кафе",
        goal: "Остановить падающую канатную дорогу и спасти пассажиров",
        conflict: "Кабина падает, а Аврора одна должна удержать её до подхода спасателей",
        action: "Аврора летит к кабине, ловит её розовым энергетическим щитом, успокаивает пассажиров и отвечает спасателям",
        outcome: "Пассажиры спасены, а Аврора в гражданском виде опаздывает на свидание",
        narrativeBeat: "Катастрофа — спасение — человеческий эпилог",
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
            visual: "Широкий план ночного мегаполиса: небоскрёбы, улицы с гирляндами в форме сердец; высоко над городом канатная дорога с кабиной и сыплющимися искрами троса; вдали супергероиня Аврора с розовыми волосами летит к кабине",
            shot: "wide establishing shot",
            composition: "Кабина справа вверху, искры на тросе, Аврора летит из центра слева, свободное тёмное небо слева",
            action: "Кабина канатной дороги накреняется после повреждения троса, Аврора летит на помощь",
            emotion: "Напряжение и угроза катастрофы",
            type: "narration",
            speaker: null,
            text: "14 ФЕВРАЛЯ. КАНАТНАЯ ДОРОГА ОБРЫВАЕТСЯ НАД ЦЕНТРОМ ГОРОДА.",
            safeZone: { x: 0.03, y: 0.03, width: 0.45, height: 0.11 },
            tailTarget: null,
            criticalAreas: [],
            continuity: { previousPanelId: "cover-1", nextPanelId: "p1-2" }
          },
          {
            pageNumber: 1,
            panelId: "p1-2",
            panelNumber: 2,
            region: { x: 0, y: 0.25, width: 0.48, height: 0.29 },
            visual: "Средний динамичный план: супергероиня Аврора 27 лет в тёмно-синем костюме с белой звездой летит прямо к камере в три четверти, розовые волосы развиваются назад, лицо серьёзное и сосредоточенное, рука вытянута вперёд, вокруг руки розовое неоновое свечение",
            shot: "dynamic medium shot, three-quarter front view",
            composition: "Аврора в центре панели летит к зрителю, лицо и руки крупно, пустое ночное небо в верхнем левом углу",
            action: "Аврора летит на полной скорости к падающей кабине и вытягивает руку",
            emotion: "Серьёзная решимость, без улыбки",
            type: "dialogue",
            speaker: "Аврора",
            text: "ДЕРЖИТЕСЬ!",
            safeZone: { x: 0.03, y: 0.28, width: 0.22, height: 0.09 },
            tailTarget: { x: 0.26, y: 0.40 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-1", nextPanelId: "p1-3" }
          },
          {
            pageNumber: 1,
            panelId: "p1-3",
            panelNumber: 3,
            region: { x: 0.48, y: 0.25, width: 0.52, height: 0.29 },
            visual: "Крупный план внутри накренившейся кабины канатной дороги: испуганный мальчик в красной куртке смотрит в камеру с раскрытым ртом, за его спиной мать крепко обнимает его; за стеклом кабины видна розовая энергия Авроры",
            shot: "medium close-up eye-level shot",
            composition: "Мальчик в центре-внизу крупно, лицо и открытый рот хорошо видны, мать позади, верх кабины свободен",
            action: "Мальчик плачет и зовёт маму, пока кабина качается",
            emotion: "Сильный страх и объятия защиты",
            type: "dialogue",
            speaker: "Мальчик в кабине",
            text: "МАМА!",
            safeZone: { x: 0.74, y: 0.28, width: 0.22, height: 0.09 },
            tailTarget: { x: 0.74, y: 0.44 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-2", nextPanelId: "p1-4" }
          },
          {
            pageNumber: 1,
            panelId: "p1-4",
            panelNumber: 4,
            region: { x: 0, y: 0.54, width: 0.48, height: 0.24 },
            visual: "Драматичный ракурс снизу вверх: Аврора в тёмно-синем костюме держит тяжёлую падающую кабину канатной дороги над головой с помощью мощного розового энергетического щита; её лицо в три четверти к камере напряжено и серьёзно, розовые волосы отброшены ветром",
            shot: "dramatic low-angle medium shot",
            composition: "Аврора в центре-внизу держит кабину сверху, лицо и щит крупно, лицо полностью открыто",
            action: "Аврора останавливает падение кабины светящимся розовым щитом",
            emotion: "Физическое напряжение и полная концентрация",
            type: "dialogue",
            speaker: "Аврора",
            text: "ЕСТЬ КОНТАКТ!",
            safeZone: { x: 0.03, y: 0.71, width: 0.25, height: 0.065 },
            tailTarget: { x: 0.24, y: 0.67 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-3", nextPanelId: "p1-5" }
          },
          {
            pageNumber: 1,
            panelId: "p1-5",
            panelNumber: 5,
            region: { x: 0.48, y: 0.54, width: 0.52, height: 0.24 },
            visual: "Средне-крупный план Авроры в три четверти к камере: она стоит у остановленной кабины на фоне прибывающих спасателей и говорит в рацию, лицо уверенное и серьёзное, розовые волосы, тёмно-синий костюм с белой звездой",
            shot: "medium close-up three-quarter view",
            composition: "Аврора в правой половине панели с рацией у рта, лицо полностью открыто и обращено к зрителю, пустое тёмное небо в верхнем левом углу",
            action: "Аврора отвечает спасателям по рации и указывает им направление к пассажирам",
            emotion: "Спокойствие, профессионализм и уверенность",
            type: "dialogue",
            speaker: "Аврора",
            text: "СПАСАТЕЛИ НА ПОДХОДЕ. ВЫВОДИ ЛЮДЕЙ — Я ДЕРЖУ.",
            safeZone: { x: 0.51, y: 0.57, width: 0.24, height: 0.085 },
            tailTarget: { x: 0.79, y: 0.65 },
            criticalAreas: [],
            continuity: { previousPanelId: "p1-4", nextPanelId: "p1-6" }
          },
          {
            pageNumber: 1,
            panelId: "p1-6",
            panelNumber: 6,
            region: { x: 0, y: 0.78, width: 1, height: 0.22 },
            visual: "Эпилог на тёплой вечерней улице у кафе с гирляндами сердец: Аврора в гражданском бежевом тренче и красном шарфе идёт по тротуару, розовые волосы за плечами, в одной руке подарочный пакет с бантом, в другой телефон; она устало, но спокойно смотрит в экран",
            shot: "cinematic wide-medium street shot",
            composition: "Аврора в центре-справа в три четверти к камере, кафе и тёплый свет слева, пустая стена слева вверху",
            action: "Аврора в гражданской одежде смотрит сообщение на свидание и ускоряет шаг",
            emotion: "Усталость после подвига, тепло и лёгкая вина",
            type: "narration",
            speaker: null,
            text: "ДЖЕССИКА ОПАЗДЫВАЕТ НА СВИДАНИЕ. СООБЩЕНИЕ: «ПРОСТИ. ЕЩЁ ПЯТЬ МИНУТ».",
            safeZone: { x: 0.03, y: 0.82, width: 0.46, height: 0.12 },
            tailTarget: null,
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
