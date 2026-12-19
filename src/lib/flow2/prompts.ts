import type { Flow2StoryInput } from "./types";

/**
 * Prompt для flow2 story: только текстовые данные.
 * Никаких photoKeys, signed URL или фото — только описание героев текстом.
 * Не вызывает typesetting.
 */
export function buildFlow2StoryPrompt(input: Flow2StoryInput): string {
  const heroesText = input.heroes.length
    ? input.heroes
        .map((h, i) => {
          const parts = [`Hero ${i + 1}: ${h.name}`];
          if (h.role) parts.push(`role: ${h.role}`);
          if (h.description) parts.push(`appearance: ${h.description}`);
          return parts.join(", ");
        })
        .join("; ")
    : "No heroes specified";

  return [
    `You are the literary author and storyboard artist for a personal comic book.`,
    ``,
    `ORDER DATA (text only, no photos):`,
    `  occasion: ${input.occasion}`,
    `  style: ${input.styleId}`,
    `  pageCount: ${input.pageCount}`,
    `  locale: ${input.locale}`,
    `  heroes: ${heroesText}`,
    `  wishes: ${input.wishes}`,
    ``,
    `Return one JSON object with: title, logline, locale, pageCount, characterBible, cover, pages.`,
    ``,
    `characterBible: object keyed by character name. Each value has kind (human|animal), localizedName, age, appearance, hair, clothing, speechStyle, reference, baseCostume, costumeColors, emblem, species, size, coat, distinctiveFeatures. Use null for fields that do not apply.`,
    ``,
    `cover: visual, shot, composition, panels (1-3 panels). Include one cover-title panel with text = title.`,
    ``,
    `pages: exactly ${input.pageCount} pages. Each page has pageNumber, pageId, sourceSceneIndexes, location, goal, conflict, action, outcome, narrativeBeat, previousPageId, nextPageId, resolution, appearanceEvent, panels (2-8 panels).`,
    ``,
    `Each panel has: pageNumber, panelId, panelNumber, region {x,y,width,height in 0..1}, visual, shot, composition, action, emotion, type (dialogue|narration|caption|silent), speaker (null for silent/narration), text (null for silent), safeZone {x,y,width,height} (null for silent), tailTarget {x,y} (null except dialogue), criticalAreas [{x,y,width,height}], continuity {previousPanelId, nextPanelId}.`,
    ``,
    `Rules:`,
    `- All text in locale "${input.locale}".`,
    `- visual field describes the image content for each panel (what the artist draws).`,
    `- No photo references, no signed URLs, no image data.`,
    `- Do NOT call typesetting.`,
    `- Vary compositions across panels.`,
    `- Maintain panel continuity across pages.`,
    `- Only the last page has resolution=true.`,
    `- Include at least one dialogue and one narration panel.`,
  ].join("\n");
}

/**
 * Проверка что в промпте нет приватных данных (фото, URL, секреты).
 */
export function assertPromptIsTextOnly(prompt: string): void {
  const forbidden = [
    /https?:\/\//i,
    /photoKeys/i,
    /signedUrl/i,
    /presign/i,
    /s3\.amazonaws/i,
    /x-draft-token/i,
    /guestToken/i,
    /api[_-]?key/i,
  ];
  for (const pattern of forbidden) {
    if (pattern.test(prompt)) {
      throw new Error(`Flow2 prompt contains forbidden data: ${pattern.source}`);
    }
  }
}
