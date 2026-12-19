import type { CharacterDesign, ComicScript, PanelRect, PanelScript } from "../generation/script";

/**
 * Промпты для image-генерации flow2.
 *
 * Все тексты (русский, облачка, title) рисует сама image-модель внутри изображения.
 * NO_TEXT_SUFFIX НЕ используется — модель должна сама разместить текст в safeZone.
 * PhotoKeys — только server-side references, не попадают в текст промпта.
 */

function rectText(rect: PanelRect | null): string {
  return rect ? `x=${rect.x}, y=${rect.y}, w=${rect.width}, h=${rect.height}` : "none";
}

function designBlock(bible: Record<string, CharacterDesign>): string {
  return Object.entries(bible)
    .map(([id, d]) => {
      const parts = [
        `${id} (${d.localizedName}): ${d.appearance ?? "no appearance"}`,
        `age=${d.age ?? "n/a"}, hair=${d.hair ?? "n/a"}, clothing=${d.clothing ?? "n/a"}`,
        `costume=${d.baseCostume ?? "n/a"}, colors=${d.costumeColors ?? "n/a"}, emblem=${d.emblem ?? "n/a"}`,
        `species=${d.species ?? "n/a"}, size=${d.size ?? "n/a"}, coat=${d.coat ?? "n/a"}`,
        `distinctive=${d.distinctiveFeatures ?? "n/a"}, reference=${d.reference ?? "n/a"}`,
        `speech=${d.speechStyle ?? "n/a"}`,
      ];
      return parts.join(". ");
    })
    .join("\n");
}

function panelBlock(panel: PanelScript): string {
  const lines = [
    `Panel ${panel.panelNumber} (id=${panel.panelId}), type=${panel.type}, region=${rectText(panel.region)}.`,
    `visual: ${panel.visual}`,
    `shot: ${panel.shot}. composition: ${panel.composition}`,
    `action: ${panel.action}. emotion: ${panel.emotion}`,
  ];
  if (panel.safeZone) {
    lines.push(`safeZone=${rectText(panel.safeZone)} — render the exact text "${panel.text ?? ""}" by ${panel.speaker ?? "narrator"} inside this area`);
  }
  if (panel.criticalAreas.length) {
    lines.push(`criticalAreas: ${panel.criticalAreas.map(rectText).join("; ")}`);
  }
  lines.push(`continuity: prev=${panel.continuity.previousPanelId ?? "none"}, next=${panel.continuity.nextPanelId ?? "none"}`);
  return lines.join("\n");
}

export interface Flow2CoverPromptInput {
  script: ComicScript;
  styleId: string;
  occasion: string;
}

export function buildFlow2CoverPrompt(input: Flow2CoverPromptInput): string {
  const { script, styleId, occasion } = input;
  const sections = [
    `Cover artwork for a personal comic book. Locale: ${script.locale}. Style: ${styleId}. Occasion: ${occasion}.`,
    `Title: "${script.title}"`,
    `Cover visual: ${script.cover.visual}`,
    `Shot: ${script.cover.shot}. Composition: ${script.cover.composition}.`,
    "",
    "Characters:",
    designBlock(script.characterBible),
    "",
    "Cover panels (render text directly inside each safeZone):",
    ...script.cover.panels.map(panelBlock),
    "",
    "IMPORTANT: All text shown in the panels — including the title and any captions — must be rendered directly inside the image by the image model. Place each text string inside its corresponding safeZone area. Use the exact locale language for all text.",
  ];
  return sections.join("\n");
}

export interface Flow2PagePromptInput {
  script: ComicScript;
  styleId: string;
  pageNumber: number;
}

export function buildFlow2PagePrompt(input: Flow2PagePromptInput): string {
  const { script, styleId, pageNumber } = input;
  const page = script.pages[pageNumber - 1];
  if (!page || page.pageNumber !== pageNumber) {
    throw new Error(`Missing script page ${pageNumber}`);
  }

  const sections = [
    `Comic page ${pageNumber} of ${script.pageCount}. Locale: ${script.locale}. Style: ${styleId}.`,
    `Location: ${page.location}. Goal: ${page.goal}. Conflict: ${page.conflict}.`,
    `Action: ${page.action}. Outcome: ${page.outcome}. Beat: ${page.narrativeBeat}.`,
    `Resolution: ${page.resolution ? "final resolution page" : "story development"}.`,
    page.appearanceEvent
      ? `Appearance event: ${page.appearanceEvent}`
      : "Do not change costume, hairstyle, age, identity, emblem or recurring character appearance.",
    "",
    "Characters:",
    designBlock(script.characterBible),
    "",
    "Panels (render all text directly inside each safeZone):",
    ...page.panels.map(panelBlock),
    "",
    "IMPORTANT: All dialogue, narration, caption text must be rendered directly inside the image by the image model. Place each text string inside its corresponding safeZone area. Use the exact locale language for all text. Draw each panel in its stated region with sequential storytelling.",
  ];
  return sections.join("\n");
}

/**
 * Проверка что в промпте нет photoKeys/sheetKey/URL как текста.
 * PhotoKeys используются только как server-side references (input_references), не в промпте.
 */
export function assertImagePromptClean(prompt: string): void {
  const forbidden = [
    /photoKeys/i,
    /sheetKey/i,
    /orders\/\d+\/photos\//i,
    /orders\/\d+\/sheets\//i,
  ];
  for (const pattern of forbidden) {
    if (pattern.test(prompt)) {
      throw new Error(`Flow2 image prompt contains forbidden server reference: ${pattern.source}`);
    }
  }
}
