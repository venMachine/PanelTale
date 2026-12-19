import { z } from "zod";

export const comicLocales = ["ru", "en", "zh"] as const;
export const panelTypes = ["dialogue", "narration", "caption", "dedication", "cover-title", "silent"] as const;

const normalized = z.number().min(0).max(1);
const rectFields = {
  x: normalized,
  y: normalized,
  width: normalized.positive(),
  height: normalized.positive(),
};

export const panelRectSchema = z.object(rectFields).strict().superRefine((rect, context) => {
  if (rect.x + rect.width > 1.000001 || rect.y + rect.height > 1.000001) {
    context.addIssue({ code: "custom", message: "Rectangle exceeds normalized page bounds" });
  }
});
export const panelPointSchema = z.object({ x: normalized, y: normalized }).strict();

export const characterDesignSchema = z.object({
  kind: z.enum(["human", "animal"]),
  localizedName: z.string().trim().min(1).max(100),
  age: z.string().trim().min(1).max(160).nullable(),
  appearance: z.string().trim().min(3).max(2000).nullable(),
  hair: z.string().trim().min(1).max(500).nullable(),
  clothing: z.string().trim().min(1).max(1000).nullable(),
  speechStyle: z.string().trim().min(1).max(1000).nullable(),
  reference: z.string().trim().min(1).max(1000).nullable(),
  baseCostume: z.string().trim().min(1).max(1000).nullable(),
  costumeColors: z.string().trim().min(1).max(500).nullable(),
  emblem: z.string().trim().min(1).max(500).nullable(),
  species: z.string().trim().min(1).max(300).nullable(),
  size: z.string().trim().min(1).max(300).nullable(),
  coat: z.string().trim().min(1).max(500).nullable(),
  distinctiveFeatures: z.string().trim().min(1).max(1000).nullable(),
}).strict().superRefine((character, context) => {
  if (character.kind === "human" && !character.appearance) {
    context.addIssue({ code: "custom", path: ["appearance"], message: "Human appearance is required" });
  }
  if (character.kind === "animal") {
    for (const field of ["species", "size", "coat", "distinctiveFeatures"] as const) {
      if (!character[field]) context.addIssue({ code: "custom", path: [field], message: `Animal ${field} is required` });
    }
  }
  const costume = [character.baseCostume, character.costumeColors, character.emblem];
  if (costume.some(Boolean) && !costume.every(Boolean)) {
    context.addIssue({ code: "custom", message: "baseCostume, costumeColors and emblem must be complete together or null for a character without a fixed costume" });
  }
});

export const panelContinuitySchema = z.object({
  previousPanelId: z.string().min(1).nullable(),
  nextPanelId: z.string().min(1).nullable(),
}).strict();

export const panelScriptSchema = z.object({
  pageNumber: z.number().int().min(0),
  panelId: z.string().trim().min(1).max(120),
  panelNumber: z.number().int().min(1),
  region: panelRectSchema,
  visual: z.string().trim().min(3).max(4000),
  shot: z.string().trim().min(1).max(500),
  composition: z.string().trim().min(1).max(1000),
  action: z.string().trim().min(1).max(2000),
  emotion: z.string().trim().min(1).max(1000),
  type: z.enum(panelTypes),
  speaker: z.string().trim().min(1).max(100).nullable(),
  text: z.string().trim().min(1).max(500).nullable(),
  safeZone: panelRectSchema.nullable(),
  tailTarget: panelPointSchema.nullable(),
  criticalAreas: z.array(panelRectSchema).max(12),
  continuity: panelContinuitySchema,
}).strict().superRefine((panel, context) => {
  if (panel.type === "silent" && panel.safeZone !== null) {
    context.addIssue({ code: "custom", path: ["safeZone"], message: "Silent panel requires null safeZone" });
  }
  if (panel.type !== "silent" && !panel.safeZone) {
    context.addIssue({ code: "custom", path: ["safeZone"], message: "Text panel requires safeZone" });
  }
  if (panel.safeZone && !containsRect(panel.region, panel.safeZone)) {
    context.addIssue({ code: "custom", path: ["safeZone"], message: "safeZone must be inside panel region" });
  }
  for (const [index, area] of panel.criticalAreas.entries()) {
    if (!containsRect(panel.region, area)) {
      context.addIssue({ code: "custom", path: ["criticalAreas", index], message: "criticalArea must be inside panel region" });
    }
  }
  if (panel.tailTarget && !containsPoint(panel.region, panel.tailTarget)) {
    context.addIssue({ code: "custom", path: ["tailTarget"], message: "tailTarget must be inside panel region" });
  }
  if (panel.type === "silent") {
    if (panel.text !== null || panel.speaker !== null || panel.tailTarget !== null || panel.safeZone !== null) {
      context.addIssue({ code: "custom", message: "Silent panel requires null text, speaker, tailTarget and safeZone" });
    }
    return;
  }
  if (!panel.text) {
    context.addIssue({ code: "custom", message: "Text panel requires exact text" });
  }
  if (panel.type === "dialogue" && !panel.speaker) {
    context.addIssue({ code: "custom", message: "Dialogue requires localized speaker" });
  }
  if (panel.type === "dialogue" && !panel.tailTarget) {
    context.addIssue({ code: "custom", path: ["tailTarget"], message: "Dialogue requires tailTarget" });
  }
  if (panel.type !== "dialogue" && panel.tailTarget !== null) {
    context.addIssue({ code: "custom", path: ["tailTarget"], message: "Only dialogue may have tailTarget" });
  }
});

export const comicPageSchema = z.object({
  pageNumber: z.number().int().min(1),
  pageId: z.string().trim().min(1).max(120),
  sourceSceneIndexes: z.array(z.number().int().min(0)).min(1),
  location: z.string().trim().min(1).max(500),
  goal: z.string().trim().min(1).max(1000),
  conflict: z.string().trim().min(1).max(1000),
  action: z.string().trim().min(1).max(3000),
  outcome: z.string().trim().min(1).max(2000),
  narrativeBeat: z.string().trim().min(1).max(500),
  previousPageId: z.string().min(1).nullable(),
  nextPageId: z.string().min(1).nullable(),
  resolution: z.boolean(),
  appearanceEvent: z.string().trim().min(1).max(1000).nullable(),
  panels: z.array(panelScriptSchema).min(2).max(8),
}).strict();

export const comicCoverSchema = z.object({
  visual: z.string().trim().min(3).max(4000),
  shot: z.string().trim().min(1).max(500),
  composition: z.string().trim().min(1).max(1000),
  panels: z.array(panelScriptSchema).min(1).max(3),
}).strict();

export const storyArcSchema = z.object({
  setup: z.string().trim().min(1).max(3000),
  development: z.string().trim().min(1).max(3000),
  climax: z.string().trim().min(1).max(3000),
  resolution: z.string().trim().min(1).max(3000),
}).strict();

export const comicScriptSchema = z.object({
  title: z.string().trim().min(1).max(160),
  logline: z.string().trim().min(1).max(1000),
  locale: z.enum(comicLocales),
  pageCount: z.number().int().min(1).max(300),
  characterBible: z.record(z.string().trim().min(1), characterDesignSchema).refine((value) => Object.keys(value).length > 0),
  arc: storyArcSchema,
  cover: comicCoverSchema,
  pages: z.array(comicPageSchema).min(1).max(300),
}).strict();

export type PanelRect = z.infer<typeof panelRectSchema>;
export type PanelPoint = z.infer<typeof panelPointSchema>;
export type CharacterDesign = z.infer<typeof characterDesignSchema>;
export type PanelType = z.infer<typeof panelScriptSchema>["type"];
export type PanelScript = z.infer<typeof panelScriptSchema>;
export type ComicPage = z.infer<typeof comicPageSchema>;
export type ComicScript = z.infer<typeof comicScriptSchema>;

export type ComicScriptExpectation = {
  locale: string;
  pageCount: number;
  sourceSceneCount: number;
  title?: string;
  dedication?: string;
};

export function containsRect(outer: PanelRect, inner: PanelRect) {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width + 0.000001
    && inner.y + inner.height <= outer.y + outer.height + 0.000001;
}

export function containsPoint(outer: PanelRect, point: PanelPoint) {
  return point.x >= outer.x && point.x <= outer.x + outer.width
    && point.y >= outer.y && point.y <= outer.y + outer.height;
}

function overlaps(a: PanelRect, b: PanelRect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function allScriptPanels(script: ComicScript) {
  return [...script.cover.panels, ...script.pages.flatMap((page) => page.panels)];
}

export function parseComicScript(value: unknown, expected?: ComicScriptExpectation): ComicScript {
  const script = comicScriptSchema.parse(value);
  if (expected) {
    if (script.locale !== expected.locale) throw new Error(`Script locale must be ${expected.locale}`);
    if (script.pageCount !== expected.pageCount || script.pages.length !== expected.pageCount) {
      throw new Error(`Script must contain exactly ${expected.pageCount} pages`);
    }
    if (expected.title?.trim() && script.title !== expected.title.trim()) throw new Error("Script changed the exact order title");
    const dedication = script.cover.panels.find((panel) => panel.type === "dedication")?.text ?? null;
    if ((expected.dedication?.trim() || null) !== dedication) throw new Error("Script changed or omitted the exact dedication");
  }
  if (script.pages.length !== script.pageCount) throw new Error("pageCount does not match pages");

  const pageIds = new Set<string>();
  const panelIds = new Set<string>();
  const texts = new Set<string>();
  const sourceIndexes: number[] = [];
  const forbidden = /Город встретил нас тёплым светом|Саша стал задумчивым|Continue toward|source-\d+-page|\bTransition\b/i;

  script.pages.forEach((page, pageIndex) => {
    if (page.pageNumber !== pageIndex + 1) throw new Error(`Unexpected page number at index ${pageIndex}`);
    if (pageIds.has(page.pageId)) throw new Error(`Duplicate pageId ${page.pageId}`);
    pageIds.add(page.pageId);
    const previous = script.pages[pageIndex - 1];
    const next = script.pages[pageIndex + 1];
    if (page.previousPageId !== (previous?.pageId ?? null) || page.nextPageId !== (next?.pageId ?? null)) {
      throw new Error(`Page continuity is broken on page ${page.pageNumber}`);
    }
    if (page.resolution !== (pageIndex === script.pages.length - 1)) {
      throw new Error("Exactly the final page must contain the factual resolution");
    }
    if (page.resolution && page.outcome.length < 10) throw new Error("Final resolution outcome is not concrete");
    const semantic = [page.location, page.goal, page.conflict, page.action, page.outcome, page.narrativeBeat, ...page.panels.flatMap((panel) => [panel.visual, panel.action, panel.text ?? ""])];
    if (semantic.some((text) => forbidden.test(text))) throw new Error(`Template filler is forbidden on page ${page.pageNumber}`);
    sourceIndexes.push(...page.sourceSceneIndexes);
    page.panels.forEach((panel, panelIndex) => {
      if (panel.pageNumber !== page.pageNumber || panel.panelNumber !== panelIndex + 1) throw new Error(`Panel numbering is broken on page ${page.pageNumber}`);
      if (panelIds.has(panel.panelId)) throw new Error(`Duplicate panelId ${panel.panelId}`);
      panelIds.add(panel.panelId);
      const previousPanel = page.panels[panelIndex - 1];
      const nextPanel = page.panels[panelIndex + 1];
      const expectedPrevious = previousPanel?.panelId ?? previous?.panels.at(-1)?.panelId ?? (pageIndex === 0 ? script.cover.panels.at(-1)?.panelId ?? null : null);
      const expectedNext = nextPanel?.panelId ?? next?.panels[0]?.panelId ?? null;
      if (panel.continuity.previousPanelId !== expectedPrevious || panel.continuity.nextPanelId !== expectedNext) {
        throw new Error(`Panel continuity is broken at ${panel.panelId}`);
      }
      if (panel.text && ["dialogue", "narration"].includes(panel.type)) {
        const normalizedText = panel.text.toLocaleLowerCase().replace(/\s+/g, " ").trim();
        if (texts.has(normalizedText)) throw new Error(`Duplicate script line at ${panel.panelId}`);
        texts.add(normalizedText);
      }
      for (const other of page.panels.slice(panelIndex + 1)) {
        if (overlaps(panel.region, other.region)) throw new Error(`Panel regions overlap on page ${page.pageNumber}`);
      }
    });
  });

  script.cover.panels.forEach((panel, index) => {
    if (panel.pageNumber !== 0 || panel.panelNumber !== index + 1) throw new Error("Cover panel numbering is broken");
    if (panelIds.has(panel.panelId)) throw new Error(`Duplicate panelId ${panel.panelId}`);
    panelIds.add(panel.panelId);
    if (panel.continuity.previousPanelId !== (script.cover.panels[index - 1]?.panelId ?? null)
      || panel.continuity.nextPanelId !== (script.cover.panels[index + 1]?.panelId ?? script.pages[0]?.panels[0]?.panelId ?? null)) {
      throw new Error(`Cover panel continuity is broken at ${panel.panelId}`);
    }
  });
  const titlePanels = script.cover.panels.filter((panel) => ["caption", "cover-title"].includes(panel.type) && panel.text === script.title);
  if (titlePanels.length !== 1) throw new Error("Cover must contain exactly one exact title panel");
  if (script.cover.panels.some((panel) => panel.type === "dialogue" || panel.type === "silent")) {
    throw new Error("Cover text panels must be caption, cover-title or dedication");
  }
  const storyPanels = script.pages.flatMap((page) => page.panels);
  if (script.pageCount > 1 && (!storyPanels.some((panel) => panel.type === "dialogue") || !storyPanels.some((panel) => panel.type === "narration"))) {
    throw new Error("Full script requires at least one dialogue and one narration panel");
  }

  if (expected) {
    const uniqueSources = [...new Set(sourceIndexes)].sort((a, b) => a - b);
    const requiredSources = Array.from({ length: expected.sourceSceneCount }, (_, index) => index);
    if (JSON.stringify(uniqueSources) !== JSON.stringify(requiredSources)) throw new Error("Not all ordered source scenes are preserved");
    if (sourceIndexes.some((index, arrayIndex) => index < (sourceIndexes[arrayIndex - 1] ?? 0))) {
      throw new Error("Source scene order is not preserved");
    }
  }
  return script;
}
