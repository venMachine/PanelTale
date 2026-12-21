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

  const lastPage = input.pageCount;
  const audience = input.occasion === "kids" ? "child" : "adult";

  return [
    `You are the literary author and storyboard artist for a personal comic book.`,
    ``,
    `ORDER DATA (text only, no photos):`,
    `  occasion: ${input.occasion}`,
    `  audience: ${audience} (only occasion=kids selects a child audience; every other occasion is adult)`,
    `  style: ${input.styleId}`,
    `  pageCount: ${input.pageCount}`,
    `  locale: ${input.locale}`,
    `  heroes: ${heroesText}`,
    `  wishes: ${input.wishes}`,
    ``,
    `OUTPUT FORMAT: Return ONE raw JSON object (no markdown fences, no commentary) that strictly matches this contract:`,
    `{`,
    `  "title": string (1..160 chars),`,
    `  "logline": string (1..1000 chars),`,
    `  "locale": "${input.locale}",`,
    `  "pageCount": ${input.pageCount},`,
    `  "characterBible": {`,
    `    "<character name>": {`,
    `      "kind": "human" | "animal",`,
    `      "localizedName": string,`,
    `      "age": string | null,`,
    `      "appearance": string | null (REQUIRED non-null for kind="human"),`,
    `      "hair": string | null,`,
    `      "clothing": string | null,`,
    `      "speechStyle": string | null,`,
    `      "reference": string | null,`,
    `      "baseCostume": string | null,`,
    `      "costumeColors": string | null (ONE single string, e.g. "navy blue and silver", NEVER an array),`,
    `      "emblem": string | null,`,
    `      "species": string | null (REQUIRED for kind="animal"),`,
    `      "size": string | null (REQUIRED for kind="animal"),`,
    `      "coat": string | null (REQUIRED for kind="animal"),`,
    `      "distinctiveFeatures": string | null (REQUIRED for kind="animal")`,
    `    }`,
    `  },`,
    `  "arc": {`,
    `    "setup": string (non-empty),`,
    `    "development": string (non-empty),`,
    `    "climax": string (non-empty),`,
    `    "resolution": string (non-empty)`,
    `  },`,
    `  "cover": {`,
    `    "visual": string,`,
    `    "shot": string,`,
    `    "composition": string,`,
    `    "panels": [ 1..3 panel objects, pageNumber=0 ]`,
    `  },`,
    `  "pages": [ exactly ${input.pageCount} page objects with ALL of these keys (none omitted): `,
    `    {`,
    `      "pageNumber": integer (1..${lastPage}),`,
    `      "pageId": string (unique, e.g. "page-1"),`,
    `      "sourceSceneIndexes": [0],`,
    `      "location": string (non-empty),`,
    `      "goal": string (non-empty),`,
    `      "conflict": string (non-empty),`,
    `      "action": string (non-empty),`,
    `      "outcome": string (non-empty, >= 10 chars on the final page),`,
    `      "narrativeBeat": string (non-empty, e.g. "setup", "development", "climax", "resolution"),`,
    `      "previousPageId": string | null (null on page 1),`,
    `      "nextPageId": string | null (null on page ${lastPage}),`,
    `      "resolution": boolean (true ONLY on page ${lastPage}),`,
    `      "appearanceEvent": string | null (REQUIRED key, e.g. null or a description of a costume/appearance change),`,
    `      "panels": [ 5..6 panel objects with ALL of these keys (none omitted): `,
    `        {`,
    `          "pageNumber": integer (0 for cover, 1..${lastPage} for story pages),`,
    `          "panelId": string (unique, e.g. "p1-panel-1"),`,
    `          "panelNumber": integer (1..N within the page),`,
    `          "region": { "x": 0..1, "y": 0..1, "width": >0, "height": >0 },`,
    `          "visual": string (>= 3 chars),`,
    `          "shot": string (non-empty),`,
    `          "composition": string (non-empty),`,
    `          "action": string (non-empty),`,
    `          "emotion": string (non-empty),`,
    `          "type": "dialogue" | "narration" | "caption" | "dedication" | "cover-title" | "silent",`,
    `          "speaker": string | null,`,
    `          "text": string | null (1..500 chars when non-null),`,
    `          "safeZone": { "x": 0..1, "y": 0..1, "width": >0, "height": >0 } | null,`,
    `          "tailTarget": { "x": 0..1, "y": 0..1 } | null,`,
    `          "criticalAreas": [ { "x": 0..1, "y": 0..1, "width": >0, "height": >0 } ],`,
    `          "continuity": { "previousPanelId": string | null, "nextPanelId": string | null }`,
    `        }`,
    `      ]`,
    `    }`,
    `  ]`,
    `}`,
    ``,
    `STRICT RULES:`,
    `- AUDIENCE: occasion=kids is the ONLY child mode. Every other occasion, including birthday, anniversary, newyear, christmas, valentines, feb23, march8 and other, is for an ADULT audience by default. Never infer a child audience from the occasion, visual style, hero age or missing data.`,
    audience === "child"
      ? `- Child mode is explicitly selected: write an age-appropriate children's story.`
      : `- Adult mode is active: write for adult readers. Preserve the requested style, tone and wishes, including monsters and fights when requested. Do NOT turn the story into a children's fairy tale, soften conflict for children or add child-focused moral lessons. Adult audience does not require explicit sexual content or gore.`,
    `- All reader-facing text (title, logline, dialogue/narration text, visual descriptions) in locale "${input.locale}".`,
    `- characterBible: baseCostume, costumeColors and emblem must be either ALL non-empty strings or ALL null for a character without a fixed costume.`,
    `- arc is MANDATORY at the top level with all four non-empty string fields.`,
    `- pages: include EVERY listed page and panel key in every object — missing keys (even nullable ones like appearanceEvent or safeZone) fail validation. Panel regions must not overlap with other panels on the same page.`,
    `- resolution is true ONLY on the last page (${lastPage}) and false on all other pages. The final page outcome must be concrete (>= 10 chars).`,
    `- Each page has 5..6 panels; cover has 1..3 panels. Panel regions on the same page MUST NOT overlap.`,
    `- Panel fields: pageNumber (0 for cover, 1..${lastPage} for pages), panelId (unique string, e.g. "p1-panel-1"), panelNumber (1..N within the page), region, visual, shot, composition, action, emotion, type, speaker, text, safeZone, tailTarget, criticalAreas, continuity.`,
    `- COORDINATES: region, safeZone, criticalAreas ({x,y,width,height}) and tailTarget ({x,y}) are normalized to the FULL PAGE size (0..1 of total page width/height), NEVER relative to the panel. x+width <= 1 and y+height <= 1. safeZone, every criticalArea and tailTarget MUST lie fully inside that panel's region. criticalAreas may be [] but is required.`,
    `- PANEL TYPES:`,
    `  * "dialogue": speaker (string, localized name) and tailTarget ({x,y} of the speaker's mouth/face) are REQUIRED; text non-null; safeZone required.`,
    `  * "narration" or "caption": speaker=null, tailTarget=null, text non-null, safeZone required. Every dialogue/narration line must be unique across the whole script.`,
    `  * "silent": speaker=null, text=null, safeZone=null, tailTarget=null (all four MUST be null).`,
    `  * Cover panels: only "cover-title" or "caption" allowed (NO dedication, NO dialogue, NO silent). Exactly ONE cover panel has type="cover-title" and text equal to the exact script title.`,
    `- CONTINUITY: order all panels linearly: cover panels, then page 1 panels, ..., page ${lastPage} panels. continuity.previousPanelId = previous panelId in this order (null for the very first cover panel); continuity.nextPanelId = next panelId in this order (null for the very last page panel).`,
    `- Include at least one "dialogue" and one "narration" panel across the story pages.`,
    `- Forbidden template filler: never use "Город встретил нас тёплым светом", "Саша стал задумчивым", "Continue toward", "source-N-page", or "Transition".`,
    `- No photo references, no URLs, no image data. Do NOT call typesetting. Vary shot/composition across panels.`,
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
