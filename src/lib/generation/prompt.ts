import { NO_TEXT_SUFFIX } from "../aitunnel";
import type { CharacterDesign, PanelRect } from "./script";
import type { PreviewInput } from "./provider";

const TITLE_FALLBACKS: Record<string, Record<string, string>> = {
  ru: {
    birthday: "День рождения",
    anniversary: "Наша история",
    newyear: "Новогодняя сказка",
    christmas: "Рождественская сказка",
    valentines: "История любви",
    feb23: "День защитника",
    march8: "Весенняя история",
    kids: "Сказка для ребёнка",
    other: "Личный комикс",
  },
  en: {
    birthday: "Birthday",
    anniversary: "Our story",
    newyear: "New Year story",
    christmas: "Christmas story",
    valentines: "Love story",
    feb23: "Defender's story",
    march8: "Spring story",
    kids: "A story for a child",
    other: "Personal comic",
  },
  zh: {
    birthday: "生日",
    anniversary: "我们的故事",
    newyear: "新年故事",
    christmas: "圣诞故事",
    valentines: "爱的故事",
    feb23: "守护者的故事",
    march8: "春天的故事",
    kids: "给孩子的故事",
    other: "个人漫画",
  },
};

export function coverTitle(input: PreviewInput) {
  return input.title?.trim() || TITLE_FALLBACKS[input.locale]?.[input.occasion] || TITLE_FALLBACKS[input.locale]?.other || TITLE_FALLBACKS.ru.other!;
}

function designText(design: Record<string, CharacterDesign>, appearanceEvent: string | null = null) {
  return Object.entries(design).map(([id, value]) => [
    `${id} (${value.localizedName}): ${value.appearance}`,
    `Age: ${value.age ?? "not applicable"}. Hair: ${value.hair ?? "not applicable"}. Clothing: ${appearanceEvent && value.kind === "human" && value.baseCostume === null ? "defined only by the approved appearanceEvent" : value.clothing ?? "not applicable"}.`,
    `Base costume: ${value.baseCostume}. Costume colors: ${value.costumeColors}. Emblem: ${value.emblem}.`,
    `Species: ${value.species ?? "not applicable"}. Size: ${value.size ?? "not applicable"}. Coat: ${value.coat ?? "not applicable"}.`,
    `Distinctive features: ${value.distinctiveFeatures}. Identity reference: ${value.reference}.`,
  ].join(" ")).join("\n");
}

function rectText(rect: PanelRect | null) {
  return rect ? `x=${rect.x}, y=${rect.y}, width=${rect.width}, height=${rect.height}` : "none";
}

function requireScript(input: PreviewInput) {
  if (!input.script) throw new Error("A validated ComicScript is required for image prompts");
  return input.script;
}

export function buildCoverPrompt(input: PreviewInput) {
  const script = requireScript(input);
  return [
    `Raw book cover artwork for a personal comic. Locale: ${script.locale}. Style: ${input.styleId}. Occasion: ${input.occasion}.`,
    `Cover visual: ${script.cover.visual}. Shot: ${script.cover.shot}. Composition: ${script.cover.composition}.`,
    designText(script.characterBible),
    ...script.cover.panels.map((panel) => `Text-free region ${rectText(panel.region)}; leave safeZone ${rectText(panel.safeZone)} empty for later typesetting.`),
    "Keep the photo-referenced identity unchanged. The title and dedication will be added later by deterministic typesetting.",
    NO_TEXT_SUFFIX,
  ].join("\n");
}

export function buildPagePrompt(input: PreviewInput, pageNumber: number) {
  const script = requireScript(input);
  const page = script.pages[pageNumber - 1];
  if (!page || page.pageNumber !== pageNumber) throw new Error(`Missing script page ${pageNumber}`);
  return [
    `Raw comic book page ${pageNumber} of ${script.pageCount}, ${input.styleId}.`,
    `Location: ${page.location}. Goal: ${page.goal}. Conflict: ${page.conflict}.`,
    `Page action: ${page.action}. Outcome: ${page.outcome}. Narrative beat: ${page.narrativeBeat}.`,
    `Continuity: previous ${page.previousPageId ?? "none"}, next ${page.nextPageId ?? "none"}.`,
    `Resolution: ${page.resolution ? "the single factual final resolution" : "story development without a final resolution"}.`,
    designText(script.characterBible, page.appearanceEvent),
    page.appearanceEvent
      ? `Approved story-driven appearance event: ${page.appearanceEvent}.`
      : "Do not change costume, hairstyle, age, identity, emblem or recurring character appearance.",
    ...page.panels.map((panel) => [
      `Panel ${panel.panelNumber}, region ${rectText(panel.region)}.`,
      `Visual: ${panel.visual}. Shot: ${panel.shot}. Composition: ${panel.composition}.`,
      `Action: ${panel.action}. Emotion: ${panel.emotion}.`,
      `Keep safeZone ${rectText(panel.safeZone)} completely empty for later text.`,
      `Critical areas that text must not cover: ${panel.criticalAreas.map(rectText).join("; ") || "none"}.`,
    ].join(" ")),
    "Draw the actual separate panels in their stated regions. Keep sequential storytelling and photo-referenced identities unchanged.",
    "Do not draw empty speech bubbles. All dialogue, captions, title and dedication will be added by deterministic typesetting.",
    NO_TEXT_SUFFIX,
  ].join("\n");
}
