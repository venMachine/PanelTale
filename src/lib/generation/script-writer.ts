import { randomUUID } from "node:crypto";
import path from "node:path";
import { AITunnelError, type ChatMessage } from "../aitunnel";
import { chatJsonStreamOnce, type AITunnelStreamResult, type AITunnelStreamSink } from "../aitunnel-stream";
import { parseComicScript, type ComicScript, type ComicScriptExpectation } from "./script";
import { hashComicScript, normalizeComicScript, NORMALIZATION_VERSION, type NormalizationChange } from "./script-normalize";
import { createFileScriptStreamSink } from "./script-stream-store";
import type { PreviewInput } from "./provider";

export const COMIC_SCRIPT_MODEL = "gpt-6.2-sol" as const;

export type ComicScriptCharacterInput = {
  name: string;
  role: string;
  appearance: string;
  hasPhotoReference: boolean;
};

export type ComicScriptWriterInput = {
  title?: string;
  occasion: string;
  styleId: string;
  locale: "ru" | "en" | "zh";
  pageCount: number;
  characters: ComicScriptCharacterInput[];
  story: { meeting: string; likes: string; funny: string };
  sourceScenes: Array<{ index: number; text: string }>;
  dedication: { to: string; from: string; text: string };
};

export type ComicScriptWriterResult = {
  script: ComicScript;
  modelId: string;
  costRub: number | null;
  requestId?: string;
  normalizationVersion: string;
  scriptHash: string;
  normalizationChanges: NormalizationChange[];
};

export type ComicScriptWriteOptions = { sink?: AITunnelStreamSink };

export interface ComicScriptWriter {
  write(input: ComicScriptWriterInput, options?: ComicScriptWriteOptions): Promise<ComicScriptWriterResult>;
}

export function scriptWriterInputFromPreview(input: PreviewInput, pageCount: number): ComicScriptWriterInput {
  if (!["ru", "en", "zh"].includes(input.locale)) throw new Error(`Unsupported script locale ${input.locale}`);
  return {
    title: input.title,
    occasion: input.occasion,
    styleId: input.styleId,
    locale: input.locale as ComicScriptWriterInput["locale"],
    pageCount,
    characters: input.heroes.map((hero) => ({
      name: hero.name,
      role: hero.role,
      appearance: hero.appearance,
      hasPhotoReference: hero.photoKeys.length > 0,
    })),
    story: { ...input.story },
    sourceScenes: [input.story.meeting, ...input.scenes]
      .map((text, index) => ({ index, text: text.trim() }))
      .filter((scene) => scene.text),
    dedication: { ...input.dedication },
  };
}

export function expectationFromWriterInput(input: ComicScriptWriterInput): ComicScriptExpectation {
  return {
    locale: input.locale,
    pageCount: input.pageCount,
    sourceSceneCount: input.sourceScenes.length,
    title: input.title,
    dedication: input.dedication.text,
  };
}

export function buildComicScriptMessages(input: ComicScriptWriterInput): ChatMessage[] {
  const requirements = `Write one complete literary comic script in ${input.locale}. Return one JSON object only, never Markdown.
The JSON must contain: title, logline, locale, pageCount, characterBible, arc, cover, pages.
arc: setup, development, climax, resolution.
characterBible: an object keyed by stable character ID. Each value must contain kind (human|animal), localizedName, age, appearance, hair, clothing, speechStyle, reference, baseCostume, costumeColors, emblem, species, size, coat, distinctiveFeatures. Use null for fields that do not apply. Never give a human animal fields. Describe Jessica's photo as identity reference, pink hair, glasses and other confirmed traits when Jessica is present. Give Sasha concrete age, face, hair, clothes and speech style. Give Busya concrete animal species, size, coat and distinctive features when present. Fix one superhero costume, exact colors and one emblem for Jessica. Photo references are textual facts only; no image is supplied.
cover: visual, shot, composition, panels. Include one cover-title panel whose text is exactly title. Include one dedication panel only when dedication text is supplied. Raw artwork will contain no text.
pages: exactly ${input.pageCount} pages. Every page contains pageNumber, pageId, sourceSceneIndexes, location, goal, conflict, action, outcome, narrativeBeat, previousPageId, nextPageId, resolution, appearanceEvent, panels. Preserve every source scene index and its order. Location is only the actual place. Goal and conflict belong to this page. Outcome states what changed. Each page adds a new action or circumstance. Only the last page has resolution=true and shows the single concrete surprise and Jessica's emotional reaction. If the surprise is unspecified, use a handmade album connecting earlier scenes. appearanceEvent is null unless a story event explicitly changes appearance.
Every page has 2 to 4 actual visual panels. Include at least one dialogue panel and one narration panel across the full script. Never put a sequence of shots into one full-page panel. Each panel contains pageNumber, panelId, panelNumber, region, visual, shot, composition, action, emotion, type, speaker, text, safeZone, tailTarget, criticalAreas, continuity. continuity contains previousPanelId and nextPanelId, including across page boundaries. Region, safeZone, criticalAreas and tailTarget use normalized page coordinates from 0 to 1. safeZone and criticalAreas must be inside region; allocate enough safeZone area for the exact short text without overlap. tailTarget for dialogue identifies the speaker inside region. Vary compositions and critical areas to fit each shot. For silent set type=silent, text=null, speaker=null, safeZone=null, tailTarget=null. Narration and caption have tailTarget=null. Use dedication only on the cover.
Dialogue must be short, natural, distinct for each speaker and must advance the story instead of describing visible action. Use silent panels where the image is stronger. No repeated lines, repeated resolutions, filler transitions, references to conversations that did not happen, or generic superhero substitution for the personal story. Localize every speaker name and all text into ${input.locale}. No template phrases such as «Город встретил нас тёплым светом», «Саша стал задумчивым», «Transition» or «Continue toward». Do not create decorative pseudo-text.
The exact order title and dedication must not be changed when supplied.`;
  return [
    { role: "system", content: "You are the sole literary author and storyboard artist for a personal comic. Follow the JSON contract exactly." },
    { role: "user", content: `${requirements}\n\nTEXT-ONLY ORDER DATA:\n${JSON.stringify(input)}` },
  ];
}

function streamFailure(result: AITunnelStreamResult<unknown> | null, error: unknown) {
  const value = error as { code?: string; requestId?: string; diagnostics?: unknown };
  return {
    requestId: result?.requestId ?? value.requestId ?? null,
    errorCode: value.code ?? "validation_failed",
    message: "Script validation failed",
    diagnostics: value.diagnostics,
    finishReason: result?.finishReason ?? null,
    usage: result?.usage ?? null,
    costRub: result?.costRub ?? null,
    firstChunkAt: result?.firstChunkAt ?? null,
    lastChunkAt: result?.lastChunkAt ?? null,
    chunkCount: result?.chunkCount ?? 0,
    bytes: result?.bytes ?? 0,
  };
}

export class AitunnelComicScriptWriter implements ComicScriptWriter {
  constructor(options: { explicitStart?: boolean } = {}) {
    if (!options.explicitStart) throw new AITunnelError("Explicit server start is required for script writing", 0, "explicit_start_required", undefined, false);
    if (process.env.AITUNNEL_LIVE !== "1") throw new AITunnelError("AITUNNEL_LIVE is not set: real script writing is disabled", 0, "live_disabled", undefined, false);
  }

  async write(input: ComicScriptWriterInput, options: ComicScriptWriteOptions = {}): Promise<ComicScriptWriterResult> {
    const sink = options.sink ?? createFileScriptStreamSink(path.resolve(".data/script-attempts", COMIC_SCRIPT_MODEL, randomUUID()));
    let streamed: AITunnelStreamResult<unknown> | null = null;
    try {
      streamed = await chatJsonStreamOnce<unknown>(buildComicScriptMessages(input), {
        model: COMIC_SCRIPT_MODEL,
        maxTokens: 65_536,
        timeoutMs: 10 * 60_000,
        sink,
      });
      const normalized = normalizeComicScript(streamed.data);
      const script = parseComicScript(normalized.value, expectationFromWriterInput(input));
      await sink.complete({
        requestId: streamed.requestId ?? null,
        finishReason: streamed.finishReason,
        usage: streamed.usage,
        costRub: streamed.costRub,
        firstChunkAt: streamed.firstChunkAt,
        lastChunkAt: streamed.lastChunkAt,
        chunkCount: streamed.chunkCount,
        bytes: streamed.bytes,
      });
      return {
        script,
        modelId: COMIC_SCRIPT_MODEL,
        costRub: streamed.costRub,
        requestId: streamed.requestId,
        normalizationVersion: NORMALIZATION_VERSION,
        scriptHash: hashComicScript(script),
        normalizationChanges: normalized.changes,
      };
    } catch (error) {
      if (streamed) await sink.fail(streamFailure(streamed, error)).catch(() => {});
      throw error;
    }
  }
}
