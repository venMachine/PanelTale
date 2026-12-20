/**
 * Flow2 — backend для создания сюжета комикса (flowVersion=2).
 *
 * Экспортирует:
 * - runFlow2StoryJob: выполнение задания book.story с fallback по моделям
 * - readFlow2StoryState: чтение состояния для API
 * - readFlow2StoryScript: чтение скрипта для full-comic
 * - createFlow2Providers: создание провайдеров (fake для тестов, aitunnel для prod)
 * - Flow2StoryProvider, Flow2StoryInput, Flow2StoryJson: типы
 */

export {
  FLOW2_STORY_MODELS,
  FLOW2_MAX_ATTEMPTS,
  flow2StoryStatuses,
  flow2StoryJsonSchema,
  type Flow2ModelId,
  type Flow2StoryStatus,
  type Flow2StoryJson,
  type Flow2StoryInput,
  type Flow2StoryResult,
  type Flow2StoryProvider,
  type Flow2StoryProgress,
} from "./types";

export {
  runFlow2StoryJob,
  readFlow2StoryState,
  readFlow2StoryScript,
  type RunFlow2StoryOptions,
} from "./runner";

export {
  createFlow2Providers,
  FakeFlow2StoryProvider,
  AitunnelFlow2StoryProvider,
  type Flow2ProviderOptions,
} from "./providers";

export {
  buildFlow2StoryPrompt,
  assertPromptIsTextOnly,
} from "./prompts";

export {
  buildFlow2CoverPrompt,
  buildFlow2PagePrompt,
  assertImagePromptClean,
  type Flow2CoverPromptInput,
  type Flow2PagePromptInput,
  type TextMode,
} from "./image-prompts";

export {
  FLOW2_IMAGE_MODELS,
  type Flow2ImageModelId,
  type Flow2ImageProvider,
  type Flow2ImageArtifact,
  type Flow2ImageGenerateInput,
  type Flow2ImageQuality,
  AitunnelFlow2ImageProvider,
  FakeFlow2ImageProvider,
  createFlow2ImageProviders,
} from "./image-provider";

export {
  runFlow2CoverJob,
  type RunFlow2CoverJobOptions,
  type Flow2CoverJobResult,
} from "./cover-job";

export {
  runFlow2FullJob,
  type RunFlow2FullJobOptions,
  type Flow2FullJobResult,
} from "./full-job";

export {
  runFlow2PhotoCleanup,
  type PhotoCleanupResult,
} from "./photo-cleanup";

export {
  renderPageWithTypeset,
  storeRawPage,
  getPagePanels,
  type RenderPageResult,
} from "./render-page";

export {
  runVlmQa,
  annotateSafeZones,
  AitunnelVlmReviewer,
  type VlmStage,
  type VlmQaResult,
  type VlmQaCostEntry,
  type VlmQaOptions,
  type VlmReviewer,
} from "./vlm-qa";

export {
  ensureCharacterSheets,
  type EnsureCharacterSheetsResult,
  type CharacterSheetContext,
} from "./character-sheets";

export {
  generateWithVlmAndTypeset,
  type GenerateWithVlmOptions,
  type GenerateWithVlmResult,
} from "./generate-with-vlm";
