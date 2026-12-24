import sharp from "sharp";
import { db } from "../db";
import { storage } from "../storage";
import { createAdminEvent } from "../admin-events";
import { isGenerationLedgerPersistenceError, isOrderSpendLimitError, runOrderGenerationAttempt } from "../generation/generation-ledger";
import type { Flow2ImageProvider } from "./image-provider";
import { assertImagePromptClean } from "./image-prompts";

/**
 * Character sheets — генерация листа персонажа из фото-референсов.
 *
 * Для каждого Character: photoKeys nonempty + sheetKey empty → генерируем sheet.
 * 3 вида: front, 3/4, profile. Neutral background, styleId, no text.
 * Raw photos как references (лимит 4).
 * Сохраняем PNG orders/{id}/sheets/char-{characterId}.png → Character.sheetKey.
 *
 * Ошибка → AdminEvent character_sheet_failed, fallback на raw photos.
 */

export interface CharacterSheetContext {
  revision?: number;
}

export interface EnsureCharacterSheetsResult {
  sheetsGenerated: number;
  sheetsFailed: number;
  charactersProcessed: number;
}

function buildSheetPrompt(input: {
  characterName: string;
  appearance: string;
  styleId: string;
}): string {
  return [
    `Character reference sheet for "${input.characterName}" in ${input.styleId} art style.`,
    `Appearance: ${input.appearance}`,
    "Show 3 views side by side: front view, 3/4 view, profile view.",
    "Neutral solid background (light gray).",
    "Consistent appearance across all 3 views.",
    "Do NOT add any text, labels, letters, words, or captions anywhere in the image.",
    "Clean character design reference sheet.",
  ].join("\n");
}

export async function ensureCharacterSheets(
  order: { id: string; styleId: string },
  provider: Flow2ImageProvider,
  context: CharacterSheetContext = {},
): Promise<EnsureCharacterSheetsResult> {
  const characters = await db.character.findMany({
    where: { orderId: order.id },
    select: { id: true, name: true, description: true, photoKeys: true, sheetKey: true },
  });

  let sheetsGenerated = 0;
  let sheetsFailed = 0;
  let charactersProcessed = 0;

  for (const character of characters) {
    if (character.sheetKey) continue;
    if (!character.photoKeys.length) continue;

    charactersProcessed++;

    try {
      const refs: Buffer[] = [];
      for (const key of character.photoKeys) {
        if (refs.length >= 4) break;
        const img = await storage().get(key);
        if (img) refs.push(img);
      }
      if (!refs.length) throw new Error("No readable character photos");

      const prompt = buildSheetPrompt({
        characterName: character.name,
        appearance: character.description ?? "no description",
        styleId: order.styleId,
      });

      assertImagePromptClean(prompt);
      const artifact = await runOrderGenerationAttempt({
        orderId: order.id,
        kind: "CHARACTER_SHEET",
        model: provider.modelId,
        revision: context.revision ?? 0,
        pageNumber: -1,
        targetId: character.id,
      }, () => provider.generate({
        prompt,
        modelId: provider.modelId,
        resolution: "2K",
        aspectRatio: "3:2",
        pageNumber: -1,
        references: refs,
      }));

      const normalizedImage = await sharp(artifact.image).png().toBuffer();
      const sheetKey = `orders/${order.id}/sheets/char-${character.id}.png`;
      await storage().put(sheetKey, normalizedImage, "image/png");

      await db.character.update({
        where: { id: character.id },
        data: { sheetKey },
      });

      sheetsGenerated++;
    } catch (err) {
      if (isOrderSpendLimitError(err) || isGenerationLedgerPersistenceError(err)) throw err;
      sheetsFailed++;
      const reason = err instanceof Error ? err.message.slice(0, 200) : "unknown";
      await createAdminEvent({
        orderId: order.id,
        revision: context.revision ?? 0,
        eventType: "character_sheet_failed",
        reason: `Character ${character.id}: ${reason}`,
      });
    }
  }

  return { sheetsGenerated, sheetsFailed, charactersProcessed };
}
