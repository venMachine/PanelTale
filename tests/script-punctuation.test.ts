import { describe, expect, it } from "vitest";
import {
  normalizeComicScript,
  hashComicScript,
  NORMALIZATION_VERSION,
} from "../src/lib/generation/script-normalize";

function makePanel(overrides: Record<string, unknown> = {}) {
  return {
    pageNumber: 1,
    panelId: "p-1",
    panelNumber: 1,
    region: { x: 0, y: 0, width: 0.5, height: 0.5 },
    visual: "Visual description",
    action: "Action",
    emotion: "neutral",
    type: "dialogue",
    speaker: "Hero",
    text: "Some text",
    safeZone: null,
    tailTarget: null,
    criticalAreas: [],
    continuity: { previousPanelId: null, nextPanelId: null },
    ...overrides,
  };
}

function makeScript(overrides: Record<string, unknown> = {}) {
  return {
    title: "Test",
    locale: "ru",
    pageCount: 1,
    characterBible: {},
    arc: { setup: "", development: "", climax: "", resolution: "" },
    cover: { visual: "", panels: [] },
    pages: [
      {
        pageNumber: 1,
        pageId: "page-1",
        panels: [makePanel()],
      },
    ],
    ...overrides,
  };
}

describe("final-punctuation normalization", () => {
  it("adds '.' to RU/EN dialogue without terminal punctuation", () => {
    const script = makeScript({
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text: "Привет мир" })] }],
    });
    const { value, changes } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const pages = result.pages as Record<string, unknown>[];
    const panels = pages[0].panels as Record<string, unknown>[];
    expect(panels[0].text).toBe("Привет мир.");
    expect(changes).toHaveLength(1);
    expect(changes[0].kind).toBe("final-punctuation");
    expect(changes[0].path).toBe("pages[0].panels[0].text");
  });

  it("adds '。' to ZH dialogue without terminal punctuation", () => {
    const script = makeScript({
      locale: "zh",
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text: "你好世界" })] }],
    });
    const { value } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const pages = result.pages as Record<string, unknown>[];
    const panels = pages[0].panels as Record<string, unknown>[];
    expect(panels[0].text).toBe("你好世界。");
  });

  it("preserves existing ! ? … terminal punctuation", () => {
    const cases = ["Привет!", "Что?", "Стоп…"];
    for (const text of cases) {
      const script = makeScript({
        pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text })] }],
      });
      const { value, changes } = normalizeComicScript(script);
      const result = value as Record<string, unknown>;
      const pages = result.pages as Record<string, unknown>[];
      const panels = pages[0].panels as Record<string, unknown>[];
      expect(panels[0].text).toBe(text);
      expect(changes.filter((c) => c.kind === "final-punctuation")).toHaveLength(0);
    }
  });

  it("preserves terminal punctuation before closing quotes and brackets", () => {
    const cases = [
      'Он сказал "Привет."',
      "Она ответила «Что?»",
      "Текст (важно)…",
      "Слова [точно]!",
    ];
    for (const text of cases) {
      const script = makeScript({
        pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text })] }],
      });
      const { value, changes } = normalizeComicScript(script);
      const result = value as Record<string, unknown>;
      const pages = result.pages as Record<string, unknown>[];
      const panels = pages[0].panels as Record<string, unknown>[];
      expect(panels[0].text).toBe(text);
      expect(changes.filter((c) => c.kind === "final-punctuation")).toHaveLength(0);
    }
  });

  it("adds punctuation before closing quotes when terminal mark is missing", () => {
    const script = makeScript({
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text: 'Он сказал "Привет"' })] }],
    });
    const { value } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const pages = result.pages as Record<string, unknown>[];
    const panels = pages[0].panels as Record<string, unknown>[];
    expect(panels[0].text).toBe('Он сказал "Привет."');
  });

  it("is idempotent — second call produces no final-punctuation changes", () => {
    const script = makeScript({
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text: "Привет мир" })] }],
    });
    const first = normalizeComicScript(script);
    const second = normalizeComicScript(first.value);
    const fpChanges = second.changes.filter((c) => c.kind === "final-punctuation");
    expect(fpChanges).toHaveLength(0);
    expect(JSON.stringify(first.value)).toBe(JSON.stringify(second.value));
  });

  it("does not produce double dots", () => {
    const script = makeScript({
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text: "Текст." })] }],
    });
    const { value } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const pages = result.pages as Record<string, unknown>[];
    const panels = pages[0].panels as Record<string, unknown>[];
    expect(panels[0].text).toBe("Текст.");
    expect(panels[0].text).not.toContain("..");
  });

  it("does not change cover-title panels", () => {
    const script = makeScript({
      pages: [],
      cover: {
        visual: "",
        panels: [makePanel({ panelId: "c-1", type: "cover-title", text: "Название" })],
      },
    });
    const { value, changes } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const cover = result.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    expect(panels[0].text).toBe("Название");
    expect(changes.filter((c) => c.kind === "final-punctuation")).toHaveLength(0);
  });

  it("does not change silent panels", () => {
    const script = makeScript({
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ type: "silent", text: null })] }],
    });
    const { value, changes } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const pages = result.pages as Record<string, unknown>[];
    const panels = pages[0].panels as Record<string, unknown>[];
    expect(panels[0].text).toBeNull();
    expect(changes.filter((c) => c.kind === "final-punctuation")).toHaveLength(0);
  });

  it("does not change dedication panels", () => {
    const script = makeScript({
      pages: [],
      cover: {
        visual: "",
        panels: [makePanel({ panelId: "c-ded", type: "dedication", text: "С любовью" })],
      },
    });
    const { value, changes } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const cover = result.cover as Record<string, unknown>;
    const panels = cover.panels as Record<string, unknown>[];
    expect(panels[0].text).toBe("С любовью");
    expect(changes.filter((c) => c.kind === "final-punctuation")).toHaveLength(0);
  });

  it("does not change story/dedication custom types", () => {
    const script = makeScript({
      pages: [
        {
          pageNumber: 1,
          pageId: "page-1",
          panels: [
            makePanel({ type: "story", text: "История" }),
            makePanel({ type: "dedication", text: "Посвящение" }),
          ],
        },
      ],
    });
    const { value, changes } = normalizeComicScript(script);
    const result = value as Record<string, unknown>;
    const pages = result.pages as Record<string, unknown>[];
    const panels = pages[0].panels as Record<string, unknown>[];
    expect(panels[0].text).toBe("История");
    expect(panels[1].text).toBe("Посвящение");
    expect(changes.filter((c) => c.kind === "final-punctuation")).toHaveLength(0);
  });

  it("changes do not contain text field", () => {
    const script = makeScript({
      pages: [{ pageNumber: 1, pageId: "page-1", panels: [makePanel({ text: "Без знака" })] }],
    });
    const { changes } = normalizeComicScript(script);
    const fpChanges = changes.filter((c) => c.kind === "final-punctuation");
    expect(fpChanges).toHaveLength(1);
    expect(fpChanges[0]).not.toHaveProperty("text");
    expect(fpChanges[0]).toEqual({ kind: "final-punctuation", path: "pages[0].panels[0].text" });
  });

  it("does not add punctuation to a legacy caption when it is the cover title", () => {
    const input = {
      locale: "ru",
      title: "На одной высоте",
      cover: { panels: [{ type: "caption", text: "На одной высоте" }] },
      pages: [],
    };
    const { value, changes } = normalizeComicScript(input);
    expect((value as typeof input).cover.panels[0].text).toBe("На одной высоте");
    expect(changes).toHaveLength(0);
  });
});

describe("NORMALIZATION_VERSION and hashComicScript", () => {
  it("exports NORMALIZATION_VERSION as script-normalize-v2", () => {
    expect(NORMALIZATION_VERSION).toBe("script-normalize-v2");
  });

  it("hashComicScript returns sha256 hex of JSON.stringify", () => {
    const value = { a: 1, b: "test" };
    const hash = hashComicScript(value);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashComicScript(value));
  });

  it("hashComicScript produces different hashes for different values", () => {
    const h1 = hashComicScript({ a: 1 });
    const h2 = hashComicScript({ a: 2 });
    expect(h1).not.toBe(h2);
  });
});
