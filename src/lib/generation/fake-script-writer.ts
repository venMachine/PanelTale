import { parseComicScript, type CharacterDesign, type ComicPage, type ComicScript, type PanelScript } from "./script";
import { expectationFromWriterInput, type ComicScriptWriter, type ComicScriptWriterInput, type ComicScriptWriterResult } from "./script-writer";
import { hashComicScript, normalizeComicScript, NORMALIZATION_VERSION } from "./script-normalize";

const NAMES: Record<string, Record<string, string>> = {
  ru: { Jessica: "Джесика", Sasha: "Саша", Busya: "Буся", narrator: "Рассказчик" },
  en: { Jessica: "Jessica", Sasha: "Sasha", Busya: "Busya", narrator: "Narrator" },
  zh: { Jessica: "杰西卡", Sasha: "萨沙", Busya: "布西娅", narrator: "旁白" },
};

function localizedName(name: string, locale: string) {
  const lower = name.toLocaleLowerCase();
  const id = lower.includes("jess") || lower.includes("джес") ? "Jessica" : lower.includes("sasha") || lower.includes("саш") ? "Sasha" : lower.includes("bus") || lower.includes("бус") ? "Busya" : name;
  return NAMES[locale]?.[id] ?? name;
}

function human(name: string, locale: string, appearance: string, hasPhoto: boolean): CharacterDesign {
  const jessica = /jess|джес/i.test(name);
  return {
    kind: "human",
    localizedName: localizedName(name, locale),
    age: jessica ? "young adult" : "adult man, approximately 30 years old",
    appearance: [appearance, jessica ? "young woman with pink shoulder-length hair, glasses and the exact facial identity from her photo" : "adult man with a lean face, short dark hair and no glasses"].filter(Boolean).join("; "),
    hair: jessica ? "shoulder-length pink hair" : "short dark hair",
    clothing: jessica ? "one navy superhero jacket and fitted trousers" : "dark green casual jacket, grey shirt and dark trousers",
    speechStyle: jessica ? "direct, warm and briefly ironic" : "calm, precise and gently attentive",
    reference: hasPhoto ? "use the order photo as identity reference only; never as costume reference" : "textual appearance only; no photo reference supplied",
    baseCostume: jessica ? "one consistent fitted superhero suit with jacket and trousers" : "unchanged casual travel clothes",
    costumeColors: jessica ? "navy, vermilion and warm cream" : "dark green, grey and black",
    emblem: jessica ? "one small cream diamond-shaped chest emblem" : "no emblem",
    species: null,
    size: null,
    coat: null,
    distinctiveFeatures: jessica ? "pink hair and glasses remain unchanged" : "short dark hair, lean face and no glasses remain unchanged",
  };
}

function bible(input: ComicScriptWriterInput) {
  const result: Record<string, CharacterDesign> = {};
  for (const character of input.characters) result[character.name] = human(character.name, input.locale, character.appearance, character.hasPhotoReference);
  const story = input.sourceScenes.map((scene) => scene.text).join(" ");
  if (/sasha|саш/i.test(story) && !Object.keys(result).some((name) => /sasha|саш/i.test(name))) result.Sasha = human("Sasha", input.locale, "", false);
  if (/busya|бус/i.test(story)) {
    result.Busya = {
      kind: "animal",
      localizedName: localizedName("Busya", input.locale),
      age: "adult dog",
      appearance: "small white-and-cream dog with upright pointed ears and a black nose",
      hair: null,
      clothing: "no clothes",
      speechStyle: null,
      reference: "textual appearance only; no photo reference supplied",
      baseCostume: "no clothes",
      costumeColors: "white and cream fur",
      emblem: "no emblem",
      species: "small companion dog, breed unspecified",
      size: "small enough to sit inside a hiking backpack",
      coat: "short white fur with cream ears",
      distinctiveFeatures: "upright pointed cream ears, black nose and white chest",
    };
  }
  return result;
}

function rects(pageNumber: number) {
  return pageNumber % 2
    ? [{ x: 0.03, y: 0.03, width: 0.94, height: 0.44 }, { x: 0.03, y: 0.53, width: 0.94, height: 0.44 }]
    : [{ x: 0.03, y: 0.03, width: 0.45, height: 0.94 }, { x: 0.52, y: 0.03, width: 0.45, height: 0.94 }];
}

function panel(input: ComicScriptWriterInput, pageNumber: number, panelNumber: number, source: string, final: boolean): PanelScript {
  const region = rects(pageNumber)[panelNumber - 1]!;
  const top = region.y < 0.1;
  const safeZone = { x: region.x + 0.02, y: region.y + 0.02, width: Math.min(0.36, region.width - 0.04), height: Math.min(0.18, region.height - 0.04) };
  const criticalAreas = [{ x: region.x + region.width * 0.5, y: region.y + region.height * 0.28, width: region.width * 0.4, height: region.height * 0.45 }];
  const names = NAMES[input.locale]!;
  const hero = localizedName(input.characters[0]?.name ?? "Jessica", input.locale);
  const sasha = names.Sasha!;
  const silent = panelNumber === 1 && pageNumber % 4 === 0 && !final;
  const narration = panelNumber === 1 && pageNumber % 4 !== 0 && !final;
  const text = silent ? null : final
    ? panelNumber === 1
      ? input.locale === "ru" ? "Я собрал наш альбом: от первой встречи до этой годовщины." : input.locale === "en" ? "I made our album, from our first meeting to this anniversary." : "我制作了我们的相册，从第一次见面到这个周年纪念日。"
      : input.locale === "ru" ? "Ты сохранил даже тот конспект. Это самый дорогой подарок." : input.locale === "en" ? "You even saved those notes. This is the gift I will treasure." : "你连那些笔记都保存下来了。这是我最珍惜的礼物。"
    : narration
      ? input.locale === "ru" ? `Новая деталь ${pageNumber} в истории: ${source}` : input.locale === "en" ? `New story detail ${pageNumber}: ${source}` : `故事的新细节 ${pageNumber}：${source}`
      : input.locale === "ru" ? `На шаге ${pageNumber} нам нужно решить: ${source}` : input.locale === "en" ? `At step ${pageNumber}, we must decide: ${source}` : `在第 ${pageNumber} 步，我们得决定：${source}`;
  const type = silent ? "silent" : narration ? "narration" : "dialogue";
  const speaker = silent ? null : narration ? names.narrator! : final && panelNumber === 1 ? sasha : final ? hero : hero;
  return {
    pageNumber,
    panelId: `page-${pageNumber}-panel-${panelNumber}`,
    panelNumber,
    region,
    visual: final
      ? panelNumber === 1 ? `Sasha opens the handmade album before Jessica; its pages connect their earlier memories. Source: ${source}` : `Jessica embraces Sasha with visible tears of joy while holding the open album. Source: ${source}`
      : `${top ? "Wide establishing shot" : "Close character shot"} of the distinct event: ${source}`,
    shot: top ? "wide shot" : "medium close-up",
    composition: `Panel ${panelNumber} has its own camera angle, characters placed away from the safeZone; source scene: ${source}`,
    action: final ? panelNumber === 1 ? "Sasha presents the album and explains the surprise" : "Jessica reacts and embraces Sasha" : `Characters act on the current event: ${source}`,
    emotion: final ? "surprise, recognition and affection" : "engaged and emotionally responsive to the current event",
    type,
    speaker,
    text,
    safeZone: silent ? null : safeZone,
    tailTarget: type === "dialogue" ? { x: region.x + region.width * 0.72, y: region.y + region.height * 0.45 } : null,
    criticalAreas,
    continuity: {
      previousPanelId: panelNumber === 1 ? pageNumber > 1 ? `page-${pageNumber - 1}-panel-2` : input.dedication.text.trim() ? "cover-dedication" : "cover-title" : `page-${pageNumber}-panel-1`,
      nextPanelId: panelNumber === 2 && pageNumber < input.pageCount ? `page-${pageNumber + 1}-panel-1` : panelNumber === 1 ? `page-${pageNumber}-panel-2` : null,
    },
  };
}

function sourceLocation(source: string, final: boolean) {
  if (final) return "The anniversary cafe from the first meeting";
  const value = source.toLocaleLowerCase();
  if (value.includes("клуб") || value.includes("club")) return "The nightclub";
  if (value.includes("кофе") || value.includes("cafe") || value.includes("coffee")) return "The cafe";
  if (value.includes("кост") || value.includes("campfire")) return "The mountain campsite";
  if (value.includes("гор") || value.includes("mountain") || value.includes("перевал")) return "The mountain trail";
  if (value.includes("сюрприз") || value.includes("surprise")) return "Sasha's home";
  return "The actual location of the current user scene";
}

function pages(input: ComicScriptWriterInput): ComicPage[] {
  return Array.from({ length: input.pageCount }, (_, index) => {
    const pageNumber = index + 1;
    const sourceIndex = Math.round(index * Math.max(0, input.sourceScenes.length - 1) / Math.max(1, input.pageCount - 1));
    const source = input.sourceScenes[sourceIndex]?.text ?? input.story.meeting;
    const final = pageNumber === input.pageCount;
    return {
      pageNumber,
      pageId: `page-${pageNumber}`,
      sourceSceneIndexes: [sourceIndex],
      location: sourceLocation(source, final),
      goal: final ? "Reveal the album and complete the anniversary surprise" : `Resolve the immediate aim caused by: ${source}`,
      conflict: final ? "Jessica does not know what Sasha has prepared" : `The concrete obstacle created by: ${source}`,
      action: final ? "Sasha gives Jessica the handmade album; she reads it and embraces him" : `The characters take a new action in response to: ${source}`,
      outcome: final ? "Jessica accepts the album with tears of joy and embraces Sasha; their shared history becomes the anniversary gift" : `The situation changes because the characters respond to: ${source}`,
      narrativeBeat: final ? "concrete album surprise and emotional resolution" : `dramatic development of source scene ${sourceIndex}`,
      previousPageId: pageNumber > 1 ? `page-${pageNumber - 1}` : null,
      nextPageId: pageNumber < input.pageCount ? `page-${pageNumber + 1}` : null,
      resolution: final,
      appearanceEvent: null,
      panels: [panel(input, pageNumber, 1, source, final), panel(input, pageNumber, 2, source, final)],
    };
  });
}

export class FakeComicScriptWriter implements ComicScriptWriter {
  calls = 0;

  async write(input: ComicScriptWriterInput): Promise<ComicScriptWriterResult> {
    this.calls += 1;
    if (!input.sourceScenes.length) throw new Error("At least one source scene is required");
    if (input.sourceScenes.length > input.pageCount) throw new Error("Fake writer requires pageCount >= source scene count");
    const title = input.title?.trim() || (input.locale === "ru" ? "Наша история" : input.locale === "en" ? "Our story" : "我们的故事");
    const names = NAMES[input.locale]!;
    const coverPanels: PanelScript[] = [{
      pageNumber: 0,
      panelId: "cover-title",
      panelNumber: 1,
      region: { x: 0, y: 0, width: 1, height: 1 },
      visual: "Cover artwork with the main characters and no lettering",
      shot: "cover portrait",
      composition: "Characters occupy the lower right, title safeZone remains clear",
      action: "The main characters represent their shared story",
      emotion: "warm anticipation",
      type: "cover-title",
      speaker: names.narrator!,
      text: title,
      safeZone: { x: 0.06, y: 0.05, width: 0.72, height: 0.2 },
      tailTarget: null,
      criticalAreas: [{ x: 0.55, y: 0.35, width: 0.35, height: 0.45 }],
      continuity: { previousPanelId: null, nextPanelId: input.dedication.text.trim() ? "cover-dedication" : "page-1-panel-1" },
    }];
    if (input.dedication.text.trim()) coverPanels.push({
      pageNumber: 0,
      panelId: "cover-dedication",
      panelNumber: 2,
      region: { x: 0, y: 0, width: 1, height: 1 },
      visual: "Same raw cover artwork, dedication added only by typesetting",
      shot: "cover portrait",
      composition: "Dedication safeZone remains separate from the title",
      action: "Dedication is placed on the cover",
      emotion: "personal and sincere",
      type: "dedication",
      speaker: names.narrator!,
      text: input.dedication.text.trim(),
      safeZone: { x: 0.15, y: 0.8, width: 0.7, height: 0.12 },
      tailTarget: null,
      criticalAreas: [],
      continuity: { previousPanelId: "cover-title", nextPanelId: "page-1-panel-1" },
    });
    const script: ComicScript = {
      title,
      logline: input.sourceScenes.map((scene) => scene.text).join("; "),
      locale: input.locale,
      pageCount: input.pageCount,
      characterBible: bible(input),
      arc: {
        setup: input.sourceScenes[0]!.text,
        development: input.sourceScenes.slice(1, -1).map((scene) => scene.text).join("; ") || input.story.likes,
        climax: input.sourceScenes.at(-1)!.text,
        resolution: "Sasha presents a handmade album and Jessica responds with joyful recognition and an embrace",
      },
      cover: {
        visual: "A meaningful composition based on the user's own scenes, without text",
        shot: "full-character cover portrait",
        composition: "Leave the title and dedication safeZones empty",
        panels: coverPanels,
      },
      pages: pages(input),
    };
    const normalized = normalizeComicScript(script);
    const validated = parseComicScript(normalized.value, expectationFromWriterInput(input));
    return {
      script: validated,
      modelId: "fake-script-writer",
      costRub: null,
      normalizationVersion: NORMALIZATION_VERSION,
      scriptHash: hashComicScript(validated),
      normalizationChanges: normalized.changes,
    };
  }
}
