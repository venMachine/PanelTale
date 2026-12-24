import { describe, expect, it, beforeAll, afterAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  normalizeComicScript,
  artisticProjection,
  ScriptNormalizationError,
} from "../src/lib/generation/script-normalize";

const TMP_RAW_PATH = path.resolve(__dirname, ".tmp/raw-script-normalize-test.json");

function makeObjectRect(x: number, y: number, w: number, h: number) {
  return { x, y, width: w, height: h };
}

function makeArrayRect(x: number, y: number, w: number, h: number) {
  return [x, y, w, h];
}

function makeArrayPoint(x: number, y: number) {
  return [x, y];
}

function makeObjectPoint(x: number, y: number) {
  return { x, y };
}

function makeBasePanel(overrides: Record<string, unknown> = {}) {
  return {
    pageNumber: 1,
    panelId: "p-1-1",
    panelNumber: 1,
    region: makeObjectRect(0.03, 0.03, 0.44, 0.44),
    visual: "A wide shot of a cafe interior with warm lighting",
    shot: "wide shot",
    composition: "Characters placed at the left third",
    action: "Two characters meet for the first time",
    emotion: "curious and warm",
    type: "dialogue",
    speaker: "Джесика",
    text: "Привет, это наша первая встреча",
    safeZone: makeObjectRect(0.05, 0.05, 0.2, 0.15),
    tailTarget: makeObjectPoint(0.3, 0.25),
    criticalAreas: [makeObjectRect(0.1, 0.1, 0.2, 0.2)],
    continuity: { previousPanelId: null, nextPanelId: "p-1-2" },
    ...overrides,
  };
}

function buildRawScript(): Record<string, unknown> {
  const characterBible: Record<string, unknown> = {};
  for (let i = 0; i < 41; i++) {
    characterBible[`char-${i}`] = {
      kind: "human",
      localizedName: `Герой ${i}`,
      age: 20 + i,
      appearance: `Appearance description for character ${i} with enough text`,
      hair: `Hair style ${i}`,
      clothing: `Clothing description ${i}`,
      speechStyle: `Speech style ${i}`,
      reference: `Photo reference ${i}`,
      baseCostume: `Base costume ${i}`,
      costumeColors: `Colors ${i}`,
      emblem: `Emblem ${i}`,
      species: null,
      size: null,
      coat: null,
      distinctiveFeatures: `Features ${i}`,
    };
  }

  const totalPanels = 82;
  const panelsPerRow = 8;
  const pageCount = 10;

  const allPanels: Record<string, unknown>[] = [];
  for (let i = 0; i < totalPanels; i++) {
    const pageIdx = Math.floor(i / panelsPerRow);
    const panelInPage = (i % panelsPerRow) + 1;
    const pageNum = pageIdx + 1;

    let region: unknown;
    let safeZone: unknown;
    let criticalAreas: unknown;
    let tailTarget: unknown;

    if (i < 19) {
      region = makeArrayRect(0.03, 0.03, 0.44, 0.44);
      safeZone = makeArrayRect(0.05, 0.05, 0.2, 0.15);
      criticalAreas = [makeArrayRect(0.1, 0.1, 0.2, 0.2)];
      tailTarget = makeArrayPoint(0.3, 0.25);
    } else if (i < 24) {
      region = makeArrayRect(0.03, 0.03, 0.44, 0.44);
      safeZone = makeArrayRect(0.05, 0.05, 0.2, 0.15);
      criticalAreas = [makeObjectRect(0.1, 0.1, 0.2, 0.2)];
      tailTarget = makeArrayPoint(0.3, 0.25);
    } else if (i < 75) {
      region = makeObjectRect(0.03, 0.03, 0.44, 0.44);
      safeZone = makeArrayRect(0.05, 0.05, 0.2, 0.15);
      criticalAreas = [makeObjectRect(0.1, 0.1, 0.2, 0.2)];
      tailTarget = null;
    } else {
      region = makeObjectRect(0.03, 0.03, 0.44, 0.44);
      safeZone = makeObjectRect(0.05, 0.05, 0.2, 0.15);
      criticalAreas = [makeObjectRect(0.1, 0.1, 0.2, 0.2)];
      tailTarget = null;
    }

    const isSilent = i % 12 === 7;
    const type = isSilent ? "silent" : i % 3 === 0 ? "dialogue" : "narration";

    allPanels.push({
      pageNumber: pageNum,
      panelId: `page-${pageNum}-panel-${panelInPage}`,
      panelNumber: panelInPage,
      region,
      visual: `Visual description for panel ${i} with enough detail`,
      shot: "wide shot",
      composition: `Composition for panel ${i}`,
      action: `Action in panel ${i}`,
      emotion: "engaged",
      type,
      speaker: isSilent ? null : "Джесика",
      text: isSilent ? null : `Text for panel ${i}`,
      safeZone,
      tailTarget: isSilent ? null : tailTarget,
      criticalAreas,
      continuity: { previousPanelId: null, nextPanelId: null },
    });
  }

  const pages: Record<string, unknown>[] = [];
  for (let p = 0; p < pageCount; p++) {
    const start = p * panelsPerRow;
    const end = Math.min(start + panelsPerRow, totalPanels);
    const pagePanels = allPanels.slice(start, end).map((panel) => ({
      ...panel,
      pageNumber: p + 1,
    }));
    pages.push({
      pageNumber: p + 1,
      pageId: `page-${p + 1}`,
      sourceSceneIndexes: [p % 8],
      location: `Location for page ${p + 1}`,
      goal: `Goal for page ${p + 1}`,
      conflict: `Conflict for page ${p + 1}`,
      action: `Action for page ${p + 1}`,
      outcome: `Outcome for page ${p + 1}`,
      narrativeBeat: `Beat for page ${p + 1}`,
      previousPageId: p > 0 ? `page-${p}` : null,
      nextPageId: p < pageCount - 1 ? `page-${p + 2}` : null,
      resolution: p === pageCount - 1,
      appearanceEvent: null,
      panels: pagePanels,
    });
  }

  const coverPanels = [
    makeBasePanel({
      pageNumber: 0,
      panelId: "cover-title",
      panelNumber: 1,
      region: makeObjectRect(0, 0, 1, 1),
      safeZone: makeObjectRect(0.06, 0.05, 0.72, 0.2),
      tailTarget: null,
      criticalAreas: [makeObjectRect(0.55, 0.35, 0.35, 0.45)],
      type: "caption",
      text: "Наша история",
    }),
    makeBasePanel({
      pageNumber: 0,
      panelId: "cover-dedication",
      panelNumber: 2,
      region: makeObjectRect(0, 0, 1, 1),
      safeZone: null,
      tailTarget: null,
      criticalAreas: [],
      type: "dedication",
      text: "С любовью",
    }),
  ];

  return {
    title: "Наша история",
    logline: "A story about love and memory",
    locale: "ru",
    pageCount,
    characterBible,
    arc: {
      setup: "Setup text with enough detail",
      development: "Development text with enough detail",
      climax: "Climax text with enough detail",
      resolution: "Resolution text with enough detail",
    },
    cover: {
      visual: "Cover visual description with enough detail",
      shot: "cover portrait",
      composition: "Cover composition",
      panels: coverPanels,
    },
    pages,
  };
}

describe("normalizeComicScript", () => {
  let rawScript: Record<string, unknown>;
  let rawSnapshot: string;

  beforeAll(() => {
    rawScript = buildRawScript();
    rawSnapshot = JSON.stringify(rawScript);
    const dir = path.dirname(TMP_RAW_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(TMP_RAW_PATH, JSON.stringify(rawScript), "utf-8");
  });

  afterAll(() => {
    fs.rmSync(TMP_RAW_PATH, { force: true });
  });

  it("reads a saved raw from disk without exposing its contents", () => {
    const onDisk = JSON.parse(fs.readFileSync(TMP_RAW_PATH, "utf-8"));
    expect(onDisk).toBeDefined();
    expect(typeof onDisk).toBe("object");
    expect(onDisk.title).toBe("Наша история");
  });

  it("transforms exactly 41 age fields from finite number to string", () => {
    const { value, changes } = normalizeComicScript(rawScript);
    const ageChanges = changes.filter((c) => c.kind === "age");
    expect(ageChanges).toHaveLength(41);

    const bible = (value as Record<string, unknown>).characterBible as Record<string, Record<string, unknown>>;
    for (const [, character] of Object.entries(bible)) {
      expect(typeof character.age).toBe("string");
      expect(Number.isFinite(Number(character.age))).toBe(true);
    }
  });

  it("transforms exactly 24 region arrays to rect objects", () => {
    const { value, changes } = normalizeComicScript(rawScript);
    const regionChanges = changes.filter((c) => c.kind === "region");
    expect(regionChanges).toHaveLength(24);

    const script = value as Record<string, unknown>;
    const cover = script.cover as Record<string, unknown>;
    const coverPanels = cover.panels as Record<string, unknown>[];
    expect(coverPanels[0].region).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(typeof coverPanels[0].region).toBe("object");
    expect(Array.isArray(coverPanels[0].region)).toBe(false);
  });

  it("transforms exactly 75 safeZone arrays to rect objects and preserves null", () => {
    const { value, changes } = normalizeComicScript(rawScript);
    const safeZoneChanges = changes.filter((c) => c.kind === "safeZone");
    expect(safeZoneChanges).toHaveLength(75);

    const script = value as Record<string, unknown>;
    const cover = script.cover as Record<string, unknown>;
    const coverPanels = cover.panels as Record<string, unknown>[];
    expect(coverPanels[1].safeZone).toBeNull();
  });

  it("transforms exactly 19 criticalAreas arrays to rect objects", () => {
    const { changes } = normalizeComicScript(rawScript);
    const criticalChanges = changes.filter((c) => c.kind === "criticalAreas");
    expect(criticalChanges).toHaveLength(19);
  });

  it("transforms tailTarget arrays to point objects", () => {
    const { changes } = normalizeComicScript(rawScript);
    const tailChanges = changes.filter((c) => c.kind === "tailTarget");
    expect(tailChanges.length).toBeGreaterThan(0);

    const { value } = normalizeComicScript(rawScript);
    const script = value as Record<string, unknown>;
    const pages = script.pages as Record<string, unknown>[];
    const firstPage = pages[0] as Record<string, unknown>;
    const panels = firstPage.panels as Record<string, unknown>[];
    const firstPanel = panels[0] as Record<string, unknown>;
    expect(firstPanel.tailTarget).toEqual({ x: 0.3, y: 0.25 });
    expect(Array.isArray(firstPanel.tailTarget)).toBe(false);
  });

  it("does not mutate the original input", () => {
    const before = JSON.stringify(rawScript);
    normalizeComicScript(rawScript);
    const after = JSON.stringify(rawScript);
    expect(after).toBe(before);
    expect(after).toBe(rawSnapshot);
  });

  it("preserves silent null for safeZone and tailTarget", () => {
    const { value } = normalizeComicScript(rawScript);
    const script = value as Record<string, unknown>;
    const cover = script.cover as Record<string, unknown>;
    const coverPanels = cover.panels as Record<string, unknown>[];
    expect(coverPanels[1].safeZone).toBeNull();
    expect(coverPanels[1].tailTarget).toBeNull();

    const pages = script.pages as Record<string, unknown>[];
    const silentPanel = pages
      .flatMap((p) => (p as Record<string, unknown>).panels as Record<string, unknown>[])
      .find((p) => p.type === "silent");
    if (silentPanel) {
      expect(silentPanel.tailTarget).toBeNull();
      expect(silentPanel.text).toBeNull();
      expect(silentPanel.speaker).toBeNull();
    }
  });

  it("rejects malformed rect arrays (wrong length)", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [0.1, 0.2, 0.3];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
    try {
      normalizeComicScript(bad);
    } catch (e) {
      const err = e as ScriptNormalizationError;
      expect(err.issues.length).toBeGreaterThan(0);
      expect(err.issues[0].code).toBe("INVALID_LENGTH");
    }
  });

  it("rejects NaN in rect arrays", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [NaN, 0.2, 0.3, 0.4];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
    try {
      normalizeComicScript(bad);
    } catch (e) {
      const err = e as ScriptNormalizationError;
      expect(err.issues[0].code).toBe("INVALID_NUMBER");
    }
  });

  it("rejects Infinity in rect arrays", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [Infinity, 0.2, 0.3, 0.4];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
  });

  it("rejects out-of-bounds coordinates", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [1.5, 0.2, 0.3, 0.4];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
    try {
      normalizeComicScript(bad);
    } catch (e) {
      const err = e as ScriptNormalizationError;
      expect(err.issues[0].code).toBe("OUT_OF_BOUNDS");
    }
  });

  it("rejects rect where x+width exceeds 1", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [0.8, 0.1, 0.3, 0.4];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
  });

  it("rejects rect where y+height exceeds 1", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [0.1, 0.8, 0.4, 0.3];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
  });

  it("rejects zero or negative width/height", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].region = [0.1, 0.1, 0, 0.4];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
    try {
      normalizeComicScript(bad);
    } catch (e) {
      const err = e as ScriptNormalizationError;
      expect(err.issues[0].code).toBe("INVALID_DIMENSION");
    }
  });

  it("rejects malformed point arrays (wrong length)", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    panels[0].tailTarget = [0.5];

    expect(() => normalizeComicScript(bad)).toThrow(ScriptNormalizationError);
    try {
      normalizeComicScript(bad);
    } catch (e) {
      const err = e as ScriptNormalizationError;
      expect(err.issues[0].code).toBe("INVALID_LENGTH");
    }
  });

  it("does not transform malformed elements but collects issues", () => {
    const bad = buildRawScript();
    const cover = bad.cover as Record<string, unknown>;
    const coverPanels = cover.panels as Record<string, unknown>[];
    coverPanels[0].region = [0.1, 0.2, 0.3];
    coverPanels[0].safeZone = makeArrayRect(0.05, 0.05, 0.2, 0.15);

    try {
      normalizeComicScript(bad);
      expect.unreachable("should have thrown");
    } catch (e) {
      const err = e as ScriptNormalizationError;
      const regionIssue = err.issues.find((i) => i.path.includes("region"));
      expect(regionIssue).toBeDefined();
      expect(regionIssue!.code).toBe("INVALID_LENGTH");
    }
  });

  it("does not call fetch or any network API", async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalled = false;
    globalThis.fetch = (() => {
      fetchCalled = true;
      return Promise.reject(new Error("fetch should not be called"));
    }) as typeof fetch;

    try {
      normalizeComicScript(rawScript);
      expect(fetchCalled).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("artisticProjection", () => {
  it("returns deep clone with normalizable fields excluded", () => {
    const raw = buildRawScript();
    const projection = artisticProjection(raw) as Record<string, unknown>;

    const bible = projection.characterBible as Record<string, Record<string, unknown>>;
    for (const [, character] of Object.entries(bible)) {
      expect(character.age).toBeUndefined();
    }

    const cover = projection.cover as Record<string, unknown>;
    const coverPanels = cover.panels as Record<string, unknown>[];
    expect(coverPanels[0].region).toBeUndefined();
    expect(coverPanels[0].safeZone).toBeUndefined();
    expect(coverPanels[0].criticalAreas).toBeUndefined();
    expect(coverPanels[0].tailTarget).toBeUndefined();
  });

  it("artisticProjection before and after normalization are equal", () => {
    const raw = buildRawScript();
    const beforeNormalize = artisticProjection(raw);
    const { value: normalized } = normalizeComicScript(raw);
    const afterNormalize = artisticProjection(normalized);

    expect(JSON.stringify(afterNormalize)).toBe(JSON.stringify(beforeNormalize));
  });

  it("does not mutate the input", () => {
    const raw = buildRawScript();
    const snapshot = JSON.stringify(raw);
    artisticProjection(raw);
    expect(JSON.stringify(raw)).toBe(snapshot);
  });

  it("preserves non-normalizable fields exactly", () => {
    const raw = buildRawScript();
    const projection = artisticProjection(raw) as Record<string, unknown>;

    expect(projection.title).toBe("Наша история");
    expect(projection.locale).toBe("ru");
    expect(projection.logline).toBe("A story about love and memory");

    const cover = projection.cover as Record<string, unknown>;
    expect(cover.visual).toBe("Cover visual description with enough detail");

    const pages = projection.pages as Record<string, unknown>[];
    expect(pages).toHaveLength(10);
    const firstPage = pages[0] as Record<string, unknown>;
    expect(firstPage.pageId).toBe("page-1");
    expect(firstPage.location).toBe("Location for page 1");
  });
});
