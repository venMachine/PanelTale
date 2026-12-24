import { createHash } from "node:crypto";

export const NORMALIZATION_VERSION = "script-normalize-v2";

export interface NormalizationChange {
  kind: "age" | "region" | "safeZone" | "criticalAreas" | "tailTarget" | "final-punctuation";
  path: string;
}

export interface ScriptNormalizationIssue {
  path: string;
  code: string;
  message: string;
}

export class ScriptNormalizationError extends Error {
  readonly issues: ScriptNormalizationIssue[];

  constructor(issues: ScriptNormalizationIssue[]) {
    super(`Script normalization failed with ${issues.length} issue(s)`);
    this.name = "ScriptNormalizationError";
    this.issues = issues;
  }
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function deepClone<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => deepClone(item)) as unknown as T;
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    result[key] = deepClone(val);
  }
  return result as T;
}

function validateRectArray(arr: unknown[]): { valid: boolean; issue?: ScriptNormalizationIssue; path: string } {
  const path = "";
  if (arr.length !== 4) {
    return { valid: false, path, issue: { path, code: "INVALID_LENGTH", message: "Rect array must have exactly 4 elements" } };
  }
  for (let i = 0; i < 4; i++) {
    if (!isFiniteNumber(arr[i])) {
      return { valid: false, path, issue: { path, code: "INVALID_NUMBER", message: `Rect element [${i}] is not a finite number` } };
    }
  }
  const [x, y, width, height] = arr as number[];
  if (x < 0 || x > 1) return { valid: false, path, issue: { path, code: "OUT_OF_BOUNDS", message: `x=${x} is outside [0,1]` } };
  if (y < 0 || y > 1) return { valid: false, path, issue: { path, code: "OUT_OF_BOUNDS", message: `y=${y} is outside [0,1]` } };
  if (width <= 0) return { valid: false, path, issue: { path, code: "INVALID_DIMENSION", message: `width=${width} must be > 0` } };
  if (height <= 0) return { valid: false, path, issue: { path, code: "INVALID_DIMENSION", message: `height=${height} must be > 0` } };
  if (x + width > 1) return { valid: false, path, issue: { path, code: "OUT_OF_BOUNDS", message: `x+width=${x + width} exceeds 1` } };
  if (y + height > 1) return { valid: false, path, issue: { path, code: "OUT_OF_BOUNDS", message: `y+height=${y + height} exceeds 1` } };
  return { valid: true, path };
}

function validatePointArray(arr: unknown[]): { valid: boolean; issue?: ScriptNormalizationIssue; path: string } {
  const path = "";
  if (arr.length !== 2) {
    return { valid: false, path, issue: { path, code: "INVALID_LENGTH", message: "Point array must have exactly 2 elements" } };
  }
  for (let i = 0; i < 2; i++) {
    if (!isFiniteNumber(arr[i])) {
      return { valid: false, path, issue: { path, code: "INVALID_NUMBER", message: `Point element [${i}] is not a finite number` } };
    }
  }
  const [x, y] = arr as number[];
  if (x < 0 || x > 1) return { valid: false, path, issue: { path, code: "OUT_OF_BOUNDS", message: `x=${x} is outside [0,1]` } };
  if (y < 0 || y > 1) return { valid: false, path, issue: { path, code: "OUT_OF_BOUNDS", message: `y=${y} is outside [0,1]` } };
  return { valid: true, path };
}

function rectFromArray(arr: number[]): Rect {
  return { x: arr[0], y: arr[1], width: arr[2], height: arr[3] };
}

function pointFromArray(arr: number[]): Point {
  return { x: arr[0], y: arr[1] };
}

function normalizeAge(value: unknown, path: string, changes: NormalizationChange[]): unknown {
  if (isFiniteNumber(value)) {
    changes.push({ kind: "age", path });
    return String(value);
  }
  return value;
}

function normalizePanelGeometry(
  panel: Record<string, unknown>,
  basePath: string,
  changes: NormalizationChange[],
  issues: ScriptNormalizationIssue[],
): Record<string, unknown> {
  const result = { ...panel };

  if (Array.isArray(panel.region)) {
    const validation = validateRectArray(panel.region);
    if (validation.valid) {
      result.region = rectFromArray(panel.region as number[]);
      changes.push({ kind: "region", path: `${basePath}.region` });
    } else {
      issues.push({ ...validation.issue!, path: `${basePath}.region` });
    }
  }

  if (panel.safeZone === null) {
    // preserve null
  } else if (Array.isArray(panel.safeZone)) {
    const validation = validateRectArray(panel.safeZone);
    if (validation.valid) {
      result.safeZone = rectFromArray(panel.safeZone as number[]);
      changes.push({ kind: "safeZone", path: `${basePath}.safeZone` });
    } else {
      issues.push({ ...validation.issue!, path: `${basePath}.safeZone` });
    }
  }

  if (Array.isArray(panel.criticalAreas)) {
    const normalizedAreas: unknown[] = [];
    let allValid = true;
    let anyConverted = false;
    const localIssues: ScriptNormalizationIssue[] = [];

    for (let i = 0; i < panel.criticalAreas.length; i++) {
      const area = panel.criticalAreas[i];
      if (Array.isArray(area)) {
        anyConverted = true;
        const validation = validateRectArray(area);
        if (validation.valid) {
          normalizedAreas.push(rectFromArray(area as number[]));
          changes.push({ kind: "criticalAreas", path: `${basePath}.criticalAreas[${i}]` });
        } else {
          allValid = false;
          localIssues.push({ ...validation.issue!, path: `${basePath}.criticalAreas[${i}]` });
        }
      } else {
        normalizedAreas.push(area);
      }
    }

    if (anyConverted && allValid && normalizedAreas.length === panel.criticalAreas.length) {
      result.criticalAreas = normalizedAreas;
    } else if (!allValid) {
      issues.push(...localIssues);
    }
  }

  if (panel.tailTarget === null) {
    // preserve null
  } else if (Array.isArray(panel.tailTarget)) {
    const validation = validatePointArray(panel.tailTarget);
    if (validation.valid) {
      result.tailTarget = pointFromArray(panel.tailTarget as number[]);
      changes.push({ kind: "tailTarget", path: `${basePath}.tailTarget` });
    } else {
      issues.push({ ...validation.issue!, path: `${basePath}.tailTarget` });
    }
  }

  return result;
}

function normalizePanels(
  panels: unknown,
  basePath: string,
  changes: NormalizationChange[],
  issues: ScriptNormalizationIssue[],
): unknown {
  if (!Array.isArray(panels)) return panels;

  return panels.map((panel, index) => {
    if (!isPlainObject(panel)) return panel;
    return normalizePanelGeometry(panel, `${basePath}[${index}]`, changes, issues);
  });
}

function normalizeCharacterBible(
  bible: unknown,
  changes: NormalizationChange[],
): unknown {
  if (!isPlainObject(bible)) return bible;

  const result: Record<string, unknown> = {};
  for (const [key, character] of Object.entries(bible)) {
    if (!isPlainObject(character)) {
      result[key] = character;
      continue;
    }
    const normalizedChar = { ...character };
    if ("age" in normalizedChar) {
      normalizedChar.age = normalizeAge(normalizedChar.age, `characterBible.${key}.age`, changes);
    }
    result[key] = normalizedChar;
  }
  return result;
}

const TERMINAL_PUNCTUATION = new Set([".", "!", "?", "…", "。", "！", "？"]);
const CLOSING_CHARS = new Set(['"', '"', '"', "'", "'", "'", ")", "]", "}", "》", "」", "』", "】", "〉", "›", "»"]);

const PUNCTUATION_TARGET_TYPES = new Set(["dialogue", "narration", "caption"]);
const PUNCTUATION_SKIP_TYPES = new Set(["cover-title", "silent", "dedication", "story"]);

function detectLocalePunctuation(locale: unknown): string {
  if (typeof locale === "string" && locale.toLowerCase().startsWith("zh")) return "。";
  return ".";
}

function addFinalPunctuation(text: string, mark: string): string {
  let trailingCount = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    if (CLOSING_CHARS.has(text[i]!)) {
      trailingCount++;
    } else {
      break;
    }
  }

  const coreEnd = text.length - trailingCount;
  if (coreEnd <= 0) return text;

  const lastCoreChar = text[coreEnd - 1]!;
  if (TERMINAL_PUNCTUATION.has(lastCoreChar)) return text;

  return text.slice(0, coreEnd) + mark + text.slice(coreEnd);
}

function normalizeFinalPunctuation(
  panels: unknown,
  basePath: string,
  mark: string,
  changes: NormalizationChange[],
  coverTitle?: string,
): unknown {
  if (!Array.isArray(panels)) return panels;

  return panels.map((panel, index) => {
    if (!isPlainObject(panel)) return panel;
    const type = panel.type;
    if (typeof type !== "string") return panel;
    if (PUNCTUATION_SKIP_TYPES.has(type)) return panel;
    if (!PUNCTUATION_TARGET_TYPES.has(type)) return panel;

    const text = panel.text;
    if (typeof text !== "string" || text.length === 0) return panel;
    if ((type === "caption" || type === "cover-title") && text === coverTitle) return panel;

    const updated = addFinalPunctuation(text, mark);
    if (updated === text) return panel;

    changes.push({ kind: "final-punctuation", path: `${basePath}[${index}].text` });
    return { ...panel, text: updated };
  });
}

export function normalizeComicScript(value: unknown): { value: unknown; changes: NormalizationChange[] } {
  const issues: ScriptNormalizationIssue[] = [];
  const changes: NormalizationChange[] = [];

  if (!isPlainObject(value)) {
    return { value: deepClone(value), changes };
  }

  const cloned = deepClone(value) as Record<string, unknown>;
  const result: Record<string, unknown> = { ...cloned };

  const mark = detectLocalePunctuation(result.locale);

  if ("characterBible" in result) {
    result.characterBible = normalizeCharacterBible(result.characterBible, changes);
  }

  if (isPlainObject(result.cover) && "panels" in result.cover) {
    result.cover = {
      ...result.cover,
      panels: normalizeFinalPunctuation(
        normalizePanels(result.cover.panels, "cover.panels", changes, issues),
        "cover.panels",
        mark,
        changes,
        typeof result.title === "string" ? result.title : undefined,
      ),
    };
  }

  if (Array.isArray(result.pages)) {
    result.pages = result.pages.map((page, pageIndex) => {
      if (!isPlainObject(page)) return page;
      const normalizedPage = { ...page };
      if ("panels" in normalizedPage) {
        normalizedPage.panels = normalizeFinalPunctuation(
          normalizePanels(
            normalizedPage.panels,
            `pages[${pageIndex}].panels`,
            changes,
            issues,
          ),
          `pages[${pageIndex}].panels`,
          mark,
          changes,
        );
      }
      return normalizedPage;
    });
  }

  if (issues.length > 0) {
    throw new ScriptNormalizationError(issues);
  }

  return { value: result, changes };
}

function stripFinalPunctuationForProjection(text: string): string {
  let end = text.length;
  while (end > 0 && CLOSING_CHARS.has(text[end - 1]!)) end -= 1;
  if (end > 0 && TERMINAL_PUNCTUATION.has(text[end - 1]!)) return text.slice(0, end - 1) + text.slice(end);
  return text;
}

function stripNormalizableFields(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;

  if (Array.isArray(value)) {
    return value.map((item) => stripNormalizableFields(item));
  }

  const obj = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(obj)) {
    if (key === "text" && typeof obj.type === "string" && PUNCTUATION_TARGET_TYPES.has(obj.type) && typeof val === "string") {
      result[key] = stripFinalPunctuationForProjection(val);
      continue;
    }
    if (key === "age" && (isFiniteNumber(val) || typeof val === "string")) {
      continue;
    }
    if ((key === "region" || key === "safeZone") && (Array.isArray(val) || (val !== null && typeof val === "object" && !Array.isArray(val)))) {
      continue;
    }
    if (key === "criticalAreas" && Array.isArray(val)) {
      continue;
    }
    if (key === "tailTarget" && (Array.isArray(val) || val === null || (val !== null && typeof val === "object"))) {
      continue;
    }
    result[key] = stripNormalizableFields(val);
  }

  return result;
}

export function artisticProjection(value: unknown): unknown {
  return stripNormalizableFields(deepClone(value));
}

function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalizeJsonValue(item));
  if (typeof value === "number") return Number(value.toPrecision(15));
  if (value === null || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(source).sort().map((key) => [key, canonicalizeJsonValue(source[key])]),
  );
}

export function hashComicScript(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError("Comic script must be JSON-serializable");
  const canonical = canonicalizeJsonValue(JSON.parse(serialized));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
