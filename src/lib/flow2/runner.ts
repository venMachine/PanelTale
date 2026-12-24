import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { storage } from "../storage";
import { normalizeComicScript, hashComicScript } from "../generation/script-normalize";
import { parseComicScript, type ComicScript } from "../generation/script";
import { availabilityFromError } from "../generation/availability";
import { isGenerationLedgerPersistenceError, isOrderSpendLimitError, runOrderGenerationAttempt } from "../generation/generation-ledger";
import {
  FLOW2_STORY_MODELS,
  type Flow2StoryInput,
  type Flow2StoryJson,
  type Flow2StoryProgress,
  type Flow2StoryProvider,
} from "./types";

/**
 * runFlow2StoryJob — основная функция выполнения задания book.story.
 *
 * Последовательность моделей: gemini-helium → qwen4-max → deepseek-v4.1-flash-1214.
 * При unavailable или ошибке одной модели — одна попытка следующей, без retry внутри.
 * После успеха оставшиеся модели не вызываются; весь сюжет создаётся одной моделью.
 * Если все модели дали ошибку — статус story_error, wishes сохранены.
 */

export interface RunFlow2StoryOptions {
  providers: Flow2StoryProvider[];
  onProgress?: (progress: Flow2StoryProgress) => Promise<void>;
}

export async function runFlow2StoryJob(
  orderId: string,
  revision: number,
  input: Flow2StoryInput,
  options: RunFlow2StoryOptions,
): Promise<Flow2StoryJson> {
  const { providers, onProgress } = options;

  async function updateStatus(status: Flow2StoryJson["status"], extra: Partial<Flow2StoryJson> = {}) {
    const current = await loadStoryJson(orderId);
    const updated: Flow2StoryJson = {
      ...current,
      status,
      ...extra,
    };
    await db.order.update({
      where: { id: orderId },
      data: { storyJson: updated as unknown as Prisma.InputJsonValue },
    });
    return updated;
  }

  async function progress(p: Flow2StoryProgress) {
    await updateStatus(mapProgressToStatus(p));
    await onProgress?.(p);
  }

  await progress("checking_model");

  let lastError: Error | null = null;

  for (const [modelIndex, provider] of providers.slice(0, FLOW2_STORY_MODELS.length).entries()) {
    let paidAttemptRecorded = false;
    try {
      await progress("checking_model");
      await provider.checkAvailability?.();

      // Попытка написать скрипт через текущего провайдера
      await progress("writing_story");
      const result = await runOrderGenerationAttempt({
        orderId,
        kind: "TEXT_STORY",
        model: provider.modelId,
        revision,
        attempt: modelIndex + 1,
      }, () => provider.write(input));
      paidAttemptRecorded = true;

      // Нормализация и валидация
      await progress("building_panels");
      const normalized = normalizeComicScript(result.script);
      const script = parseComicScript(normalized.value, {
        locale: input.locale,
        pageCount: input.pageCount,
        sourceSceneCount: 1,
      });
      const scriptHash = hashComicScript(script);

      // Сохранение
      await progress("saving");

      // Сохраняем raw в storage
      const rawKey = `orders/${orderId}/story/v${revision}/raw.json`;
      const rawBuffer = Buffer.from(JSON.stringify(script, null, 2), "utf-8");
      await storage().put(rawKey, rawBuffer, "application/json");

      const storyJson: Flow2StoryJson = {
        flowVersion: 2,
        status: "story_ready",
        attempts: revision,
        revision,
        title: script.title,
        logline: script.logline,
        script,
        scriptHash,
        modelId: provider.modelId,
        requestId: result.requestId,
        costRub: result.costRub,
        error: null,
      };

      await db.order.update({
        where: { id: orderId },
        data: {
          storyJson: storyJson as unknown as Prisma.InputJsonValue,
          storyText: script.title,
        },
      });

      await progress("story_ready");
      return storyJson;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (paidAttemptRecorded || isOrderSpendLimitError(err) || isGenerationLedgerPersistenceError(err)) break;

      // Проверяем доступность: если unavailable — идём к следующей модели
      const availability = availabilityFromError(err);
      if (availability.status === "unavailable") {
        // Продолжаем к следующей модели
        continue;
      }

      // Для других ошибок — тоже идём к следующей модели (одна попытка без retry)
      continue;
    }
  }

  // Все модели дали ошибку
  const errorMessage = lastError?.message.slice(0, 500) ?? "unknown error";
  const storyJson: Flow2StoryJson = {
    flowVersion: 2,
    status: "story_error",
    attempts: revision,
    revision,
    title: null,
    logline: null,
    script: null,
    scriptHash: null,
    modelId: null,
    requestId: null,
    costRub: null,
    error: errorMessage,
  };

  await db.order.update({
    where: { id: orderId },
    data: { storyJson: storyJson as unknown as Prisma.InputJsonValue },
  });

  await progress("story_error");
  return storyJson;
}

function mapProgressToStatus(progress: Flow2StoryProgress): Flow2StoryJson["status"] {
  switch (progress) {
    case "checking_model":
      return "checking_model";
    case "writing_story":
      return "writing_story";
    case "building_panels":
      return "building_panels";
    case "saving":
      return "saving";
    case "story_ready":
      return "story_ready";
    case "story_error":
      return "story_error";
  }
}

async function loadStoryJson(orderId: string): Promise<Flow2StoryJson> {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { storyJson: true } });
  if (order.storyJson && typeof order.storyJson === "object") {
    return order.storyJson as unknown as Flow2StoryJson;
  }
  return {
    flowVersion: 2,
    status: "idle",
    attempts: 0,
    revision: 1,
    title: null,
    logline: null,
    script: null,
    scriptHash: null,
    modelId: null,
    requestId: null,
    costRub: null,
    error: null,
  };
}

/**
 * Читает текущее состояние story для API.
 */
export async function readFlow2StoryState(orderId: string): Promise<{
  status: Flow2StoryJson["status"];
  progress: Flow2StoryProgress | null;
  attempts: number;
  title: string | null;
  logline: string | null;
  modelId: string | null;
  error: string | null;
} | null> {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { storyJson: true } });
  if (!order?.storyJson) return null;

  const json = order.storyJson as unknown as Flow2StoryJson;
  if (json.flowVersion !== 2) return null;

  return {
    status: json.status,
    progress: mapStatusToProgress(json.status),
    attempts: json.attempts,
    title: json.title,
    logline: json.logline,
    modelId: json.modelId,
    error: json.error,
  };
}

/**
 * Читает скрипт для последующего full-comic.
 */
export async function readFlow2StoryScript(orderId: string): Promise<ComicScript | null> {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { storyJson: true } });
  if (!order?.storyJson) return null;

  const json = order.storyJson as unknown as Flow2StoryJson;
  if (json.flowVersion !== 2 || !json.script) return null;

  return json.script;
}

function mapStatusToProgress(status: Flow2StoryJson["status"]): Flow2StoryProgress | null {
  switch (status) {
    case "idle":
    case "story_stale":
      return null;
    case "queued":
      return "checking_model";
    case "checking_model":
      return "checking_model";
    case "writing_story":
      return "writing_story";
    case "building_panels":
      return "building_panels";
    case "saving":
      return "saving";
    case "story_ready":
      return "story_ready";
    case "story_error":
      return "story_error";
  }
}
