import { db } from "../db";
import { storage } from "../storage";

/**
 * Удаление фото героев и листов персонажей из storage после успешной генерации.
 *
 * Вызывается после assertComicRevisionComplete и до финального READY.
 * При interrupted НЕ вызывается.
 *
 * Для каждого Character:
 * - Удаляет все photoKeys из storage
 * - Удаляет sheetKey из storage (если есть)
 * - Очищает photoKeys=[] и sheetKey=null
 * - Выставляет photosDeletedAt=now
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
  let deletedSheets = 0;

  for (const character of characters) {
    if (character.photosDeletedAt) continue;

    for (const key of character.photoKeys) {
      await storage().delete(key);
      deletedPhotos++;
    }

    if (character.sheetKey) {
      await storage().delete(character.sheetKey);
      deletedSheets++;
    }

    await db.character.update({
      where: { id: character.id },
      data: {
        photoKeys: [],
        sheetKey: null,
        photosDeletedAt: new Date(),
      },
    });
  }

  return {
    deletedPhotos,
    deletedSheets,
    charactersProcessed: characters.filter((c) => !c.photosDeletedAt).length,
  };
}
