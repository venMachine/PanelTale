import { z } from "zod";
import { comicScriptSchema, type ComicScript } from "../generation/script";

export const FLOW2_STORY_MODELS = ["gemini-helium", "qwen4-max", "deepseek-v4.1-flash-1214"] as const;
export type Flow2ModelId = (typeof FLOW2_STORY_MODELS)[number];

export const FLOW2_MAX_ATTEMPTS = 1;

export const flow2StoryStatuses = [
  "idle",
  "queued",
  "checking_model",
  "writing_story",
  "building_panels",
  "saving",
  "story_ready",
  "story_error",
  "story_stale",
] as const;
export type Flow2StoryStatus = (typeof flow2StoryStatuses)[number];

export const flow2StoryJsonSchema = z.object({
  flowVersion: z.literal(2),
  status: z.enum(flow2StoryStatuses),
  attempts: z.number().int().min(0),
  revision: z.number().int().min(1),
  title: z.string().nullable(),
  logline: z.string().nullable(),
  script: comicScriptSchema.nullable(),
  scriptHash: z.string().nullable(),
  modelId: z.string().nullable(),
  requestId: z.string().nullable(),
  costRub: z.number().nullable(),
  error: z.string().nullable(),
});

export type Flow2StoryJson = z.infer<typeof flow2StoryJsonSchema>;

export interface Flow2StoryInput {
  occasion: string;
  styleId: string;
  pageCount: number;
  locale: "ru" | "en" | "zh";
  heroes: Array<{ name: string; role: string; description: string }>;
  wishes: string;
}

export interface Flow2StoryResult {
  script: ComicScript;
  modelId: Flow2ModelId;
  costRub: number | null;
  requestId: string | null;
  scriptHash: string;
  attempts: number;
}

export interface Flow2StoryProvider {
  readonly modelId: Flow2ModelId;
  checkAvailability?(): Promise<void>;
  write(input: Flow2StoryInput): Promise<{
    script: ComicScript;
    costRub: number | null;
    requestId: string | null;
  }>;
}

export type Flow2StoryProgress =
  | "checking_model"
  | "writing_story"
  | "building_panels"
  | "saving"
  | "story_ready"
  | "story_error";
