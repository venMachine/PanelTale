import { db } from "../db";
import { storage } from "../storage";

/**
 * Удаление только raw photoKeys из storage после успешной генерации.
 *
 * Вызывается после assertComicRevisionComplete и до финального READY.
 * При interrupted НЕ вызывается.
 *
 * Для каждого Character:
 * - Удаляет все photoKeys из storage
 * - Очищает photoKeys=[]
 * - Выставляет photosDeletedAt=now
 * - sheetKey НЕ удаляется (ни из storage, ни из БД) — он нужен для references
 *
 * deletedSheets всегда 0 для совместимости с существующими тестами.
 */

export interface PhotoCleanupResult {
  deletedPhotos: number;
  deletedSheets: number;
  charactersProcessed: number;
}

export async function runFlow2PhotoCleanup(orderId: string): Promise<PhotoCleanupResult> {
  const characters = await db.character.findMany({
    where: { orderId },
    select: { id: true, photoKeys: true, sheetKey: true, photosDeletedAt: true },
  });

  let deletedPhotos = 0;

  for (const character of characters) {
    if (character.photosDeletedAt) continue;

    for (const key of character.photoKeys) {
      await storage().delete(key);
      deletedPhotos++;
    }

    await db.character.update({
      where: { id: character.id },
      data: {
        photoKeys: [],
        photosDeletedAt: new Date(),
      },
    });
  }

  return {
    deletedPhotos,
    deletedSheets: 0,
    charactersProcessed: characters.filter((c) => !c.photosDeletedAt).length,
  };
}
