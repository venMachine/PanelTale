import { db } from "../db";
import { storage } from "../storage";
import { flushStorageDeletions, stageUnusedPhotoKeys } from "../storage-deletion";

/**
 * После успешной генерации DB сначала забывает raw photoKeys, затем storage
 * удаляет только неиспользуемые объекты через durable retry. sheetKey сохраняется.
 */
export interface PhotoCleanupResult {
  deletedPhotos: number;
  deletedSheets: number;
  charactersProcessed: number;
}

export async function runFlow2PhotoCleanup(orderId: string): Promise<PhotoCleanupResult> {
  const result = await db.$transaction(async (tx) => {
    const characters = await tx.character.findMany({
      where: { orderId },
      select: { id: true, photoKeys: true, photosDeletedAt: true },
    });
    const pending = characters.filter((character) => !character.photosDeletedAt);
    for (const character of pending) {
      await tx.character.update({
        where: { id: character.id },
        data: { photoKeys: [], photosDeletedAt: new Date() },
      });
    }
    const staged = await stageUnusedPhotoKeys(tx, pending.flatMap((character) => character.photoKeys));
    return {
      deletedPhotos: pending.reduce((sum, character) => sum + character.photoKeys.length, 0),
      deletedSheets: 0,
      charactersProcessed: pending.length,
      staged,
    };
  });

  await flushStorageDeletions(db, storage(), {
    keys: result.staged,
    onError: (key, error) => console.error("[flow2-photo-cleanup] storage deletion deferred", { key, error }),
  });
  return {
    deletedPhotos: result.deletedPhotos,
    deletedSheets: result.deletedSheets,
    charactersProcessed: result.charactersProcessed,
  };
}
