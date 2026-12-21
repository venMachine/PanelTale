import type { CharacterDesign, ComicScript, PanelRect, PanelScript } from "../generation/script";
import { getStyle } from "../../styles/registry";

/**
 * Промпты для image-генерации flow2.
 *
 * textMode:
 *   - "art-only" (default): модель рисует ТОЛЬКО арт. Текст/пузыри/подписи НЕ рисуются.
 *     safeZone описывается как спокойный малодетализированный фон без лиц/рук/важных объектов —
 *     место для последующей серверной вёрстки текста.
 *   - "in-image": модель рисует текст внутри изображения (старое поведение).
 *
 * retryInstruction — дополнительная инструкция, добавляемая в конец промпта при retry.
 * PhotoKeys — только server-side references, не попадают в текст промпта.
 */

export type TextMode = "art-only" | "in-image";

function rectText(rect: PanelRect | null): string {
  return rect ? `x=${rect.x}, y=${rect.y}, w=${rect.width}, h=${rect.height}` : "none";
}

function stylePromptBlock(styleId: string, target: "cover" | "page"): string {
  const style = getStyle(styleId);
  const preset = target === "cover"
    ? style.coverPromptPreset ?? style.promptPreset
    : style.promptPreset;
  return [
    `SELECTED VISUAL STYLE — ${target === "cover" ? "COVER" : "INTERIOR PAGE"}: ${preset}`,
    `STYLE RESTRICTIONS — avoid: ${style.negative}`,
    "The selected style rules override any generic comic composition, lighting, palette or rendering expectations.",
  ].join("\n");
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

function panelBlock(panel: PanelScript, textMode: TextMode): string {
  const lines = [
    `Panel ${panel.panelNumber} (id=${panel.panelId}), type=${panel.type}, region=${rectText(panel.region)}.`,
    `visual: ${panel.visual}`,
    `shot: ${panel.shot}. composition: ${panel.composition}`,
    `action: ${panel.action}. emotion: ${panel.emotion}`,
  ];
  if (panel.safeZone) {
    if (textMode === "art-only") {
      lines.push(`safeZone=${rectText(panel.safeZone)} — this area must be a calm, low-detail background without faces, hands, or important objects; it will be used later for text overlay`);
      if (panel.type === "dialogue") {
        lines.push(`framing: use a medium or medium-close shot (not an extreme face close-up); keep all faces and hands fully inside the panel and outside the safeZone rectangle; the speaking character must face the viewer (front or three-quarter view) with eyes, nose and mouth clearly visible — never show their back to the viewer or hide their face behind another character unless the visual explicitly requests a back view or silhouette`);
      }
    } else {
      lines.push(`safeZone=${rectText(panel.safeZone)} — render the exact text "${panel.text ?? ""}" by ${panel.speaker ?? "narrator"} inside this area`);
    }
  }
  if (panel.criticalAreas.length) {
    lines.push(`criticalAreas: ${panel.criticalAreas.map(rectText).join("; ")}`);
  }
  lines.push(`continuity: prev=${panel.continuity.previousPanelId ?? "none"}, next=${panel.continuity.nextPanelId ?? "none"}`);
  return lines.join("\n");
}

function artOnlySuffix(): string {
  return "IMPORTANT: Do NOT draw any text, letters, words, speech bubbles, captions, labels, signs with writing, or subtitles anywhere in the image. The image must contain only artwork. Safe zones must remain as calm, uncluttered background areas suitable for later text overlay.";
}

function comicCoverSuffix(): string {
  return "Professional comic cover composition with a clear focal hierarchy, expressive character poses and an atmospheric background. Rendering, palette and lighting must follow the selected visual style rules below. Keep every character's head, hair, and face strictly below the top 24% of the image; leave the top 24% as clean atmospheric negative space for a bold full-width title.";
}

function comicPageSuffix(): string {
  return "Render a true multi-panel comic page following the exact normalized panel regions. NEVER make a uniform slideshow of identical stacked rectangles: use varied panel widths and heights, a wide establishing shot, dynamic diagonal action with foreshortening, medium or medium-close reaction shots for dialogue (faces fully visible, not cropped or filling the whole frame), and a wide final panel. For any panel whose main subject is a character action or emotion, show that featured character facing the viewer (front or three-quarter view) with facial features clearly visible — never draw the featured character from behind or with their face buried in another character unless the visual explicitly asks for a back view or silhouette. Keep calm low-detail background areas reserved for speech balloons. Lighting, palette, line work and rendering must follow the selected visual style rules below; character anatomy and rendering must fit that style and the target audience.";
}

function inImageSuffix(locale: string): string {
  return `IMPORTANT: All text shown in the panels — including the title and any captions — must be rendered directly inside the image by the image model. Place each text string inside its corresponding safeZone area. Use the exact locale language (${locale}) for all text.`;
}

export interface Flow2CoverPromptInput {
  script: ComicScript;
  styleId: string;
  occasion: string;
  textMode?: TextMode;
  retryInstruction?: string;
}

export function buildFlow2CoverPrompt(input: Flow2CoverPromptInput): string {
  const { script, styleId, occasion } = input;
  const textMode = input.textMode ?? "in-image";
  const sections = [
    `Cover artwork for a personal comic book. Locale: ${script.locale}. Style: ${styleId}. Occasion: ${occasion}.`,
    textMode === "art-only" ? `Story title for narrative context only; never render it: "${script.title}"` : `Title: "${script.title}"`,
    `Cover visual: ${script.cover.visual}`,
    `Shot: ${script.cover.shot}. Composition: ${script.cover.composition}.`,
    "",
    "Characters:",
    designBlock(script.characterBible),
    "",
    textMode === "art-only"
      ? "Cover panels (safeZone is a calm background area for later text overlay):"
      : "Cover panels (render text directly inside each safeZone):",
    ...script.cover.panels.map((p) => panelBlock(p, textMode)),
    "",
    comicCoverSuffix(),
    "",
    stylePromptBlock(styleId, "cover"),
    "",
    textMode === "art-only" ? artOnlySuffix() : inImageSuffix(script.locale),
  ];
  if (input.retryInstruction) {
    sections.push("", `RETRY INSTRUCTION: ${input.retryInstruction}`);
  }
  return sections.join("\n");
}

export interface Flow2PagePromptInput {
  script: ComicScript;
  styleId: string;
  pageNumber: number;
  textMode?: TextMode;
  retryInstruction?: string;
}

export function buildFlow2PagePrompt(input: Flow2PagePromptInput): string {
  const { script, styleId, pageNumber } = input;
  const textMode = input.textMode ?? "in-image";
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
    textMode === "art-only"
      ? "Panels (safeZone is a calm background area for later text overlay):"
      : "Panels (render all text directly inside each safeZone):",
    ...page.panels.map((p) => panelBlock(p, textMode)),
    "",
    comicPageSuffix(),
    "",
    stylePromptBlock(styleId, "page"),
    "",
    textMode === "art-only" ? artOnlySuffix() : inImageSuffix(script.locale),
  ];
  if (input.retryInstruction) {
    sections.push("", `RETRY INSTRUCTION: ${input.retryInstruction}`);
  }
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
    /orders\/[^/\s]+\/photos\//i,
    /orders\/[^/\s]+\/sheets\//i,
  ];
  for (const pattern of forbidden) {
    if (pattern.test(prompt)) {
      throw new Error(`Flow2 image prompt contains forbidden server reference: ${pattern.source}`);
    }
  }
}
