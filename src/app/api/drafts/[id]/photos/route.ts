import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "../../../../../lib/db";
import { assertDraftContentEditable, corsHeaders, corsPreflight, DraftError, EDITABLE_STATUSES, json, requireDraft } from "../../../../../lib/draft";
import { fileUrl } from "../../../../../lib/filetoken";
import { IMAGE_CONTENT_TYPES, MAX_PHOTO_SIZE, MAX_PHOTOS_PER_HERO, sniffImage } from "../../../../../lib/image";
import { normalizePhoto, readBodyWithLimit } from "../../../../../lib/photo-upload";
import { withSerializableTransactionRetry } from "../../../../../lib/serializable-transaction";
import { keys, storage } from "../../../../../lib/storage";
import { flushStorageDeletions, stageUnusedPhotoKeys } from "../../../../../lib/storage-deletion";

type Ctx = { params: Promise<{ id: string }> };

const MAX_SIZE = MAX_PHOTO_SIZE;
const MAX_PHOTOS = MAX_PHOTOS_PER_HERO;

/** Ключ версионируется при каждой загрузке: старый URL навсегда устаревает, кэш безопасен. */
function photoKey(orderId: string, position: number, slot: number) {
  const version = randomBytes(16).toString("hex");
  return `${keys.heroPhoto(orderId, String(position), slot)}-v${version}.jpg`;
}

async function getCharacter(orderId: string, position: number, client: Pick<Prisma.TransactionClient, "character"> = db) {
  const character = await client.character.findUnique({ where: { orderId_position: { orderId, position } } });
  if (!character) throw new DraftError(409, "save heroes first");
  return character;
}

/** Serialize every photo mutation on its order and recheck editability after taking the lock. */
async function lockEditableOrder(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`;
  const order = await tx.order.findUnique({ where: { id }, select: { status: true, storyJson: true } });
  if (!order) throw new DraftError(404, "draft not found");
  if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
  assertDraftContentEditable(order);
}

// Файл принимаем сырым телом (application/octet-stream), а не multipart:
// на Windows в Next dev req.formData() с бинарной частью зависает.
function uploadParams(req: Request) {
  const url = new URL(req.url);
  const slot = url.searchParams.get("slot");
  return {
    position: Number(url.searchParams.get("position")),
    slot: slot === null ? null : Number(slot),
  };
}

async function readAndValidate(req: Request) {
  const raw = await readBodyWithLimit(req, MAX_SIZE);
  if (raw.length === 0) throw new DraftError(400, "file required");
  if (!sniffImage(raw)) throw new DraftError(415, "unsupported or corrupted image");
  // Re-encode to JPEG: applies orientation and drops EXIF/GPS/XMP and other source metadata.
  const normalized = await normalizePhoto(raw);
  return { buf: normalized.buffer, kind: "jpeg" as const };
}

async function flushStagedDeletions(staged: string[]) {
  try {
    await flushStorageDeletions(db, storage(), {
      keys: staged,
      onError: (failedKey, error) => console.error("[photos] storage deletion deferred", { key: failedKey, error }),
    });
  } catch (error) {
    console.error("[photos] failed to flush photo deletion", { staged, error });
  }
}

async function deleteIfUnused(key: string) {
  try {
    // Only for an uncommitted upload: a committed mutation stages old keys in its own transaction.
    const staged = await db.$transaction((tx) => stageUnusedPhotoKeys(tx, [key]));
    await flushStagedDeletions(staged);
  } catch (error) {
    console.error("[photos] failed to stage photo deletion", { key, error });
  }
}

async function removeUncommitted(key: string) {
  await deleteIfUnused(key);
}

export async function POST(req: Request, ctx: Ctx) {
  let newKey: string | null = null;
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
    assertDraftContentEditable(order);
    const { position } = uploadParams(req);
    if (!Number.isInteger(position) || position < 0 || position > 2) throw new DraftError(400, "bad position");

    const character = await getCharacter(order.id, position);
    if (character.photoKeys.length >= MAX_PHOTOS) throw new DraftError(409, "photo limit reached");
    const { buf, kind } = await readAndValidate(req);

    const key = photoKey(order.id, position, character.photoKeys.length);
    newKey = key;
    await storage().put(key, buf, IMAGE_CONTENT_TYPES[kind]);
    const slot = await withSerializableTransactionRetry(async (tx) => {
      await lockEditableOrder(tx, id);
      const fresh = await getCharacter(id, position, tx);
      if (fresh.photoKeys.length >= MAX_PHOTOS) throw new DraftError(409, "photo limit reached");
      const nextSlot = fresh.photoKeys.length;
      await tx.character.update({ where: { id: fresh.id }, data: { photoKeys: [...fresh.photoKeys, key] } });
      await tx.order.update({ where: { id }, data: { updatedAt: new Date() } });
      return nextSlot;
    });
    newKey = null;
    return json({ key, slot, url: fileUrl(order.id, key) }, 201, corsHeaders(req));
  } catch (err) {
    if (newKey) await removeUncommitted(newKey);
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export async function PUT(req: Request, ctx: Ctx) {
  let newKey: string | null = null;
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
    assertDraftContentEditable(order);
    const { position, slot } = uploadParams(req);
    if (!Number.isInteger(position) || position < 0 || position > 2) throw new DraftError(400, "bad position");
    if (slot === null || !Number.isInteger(slot) || slot < 0 || slot >= MAX_PHOTOS) throw new DraftError(400, "bad slot");

    const character = await getCharacter(order.id, position);
    if (!character.photoKeys[slot]) throw new DraftError(404, "photo not found");
    const { buf, kind } = await readAndValidate(req);

    const key = photoKey(order.id, position, slot);
    newKey = key;
    await storage().put(key, buf, IMAGE_CONTENT_TYPES[kind]);
    const replaced = await withSerializableTransactionRetry(async (tx) => {
      await lockEditableOrder(tx, id);
      const fresh = await getCharacter(id, position, tx);
      const previous = fresh.photoKeys[slot];
      if (!previous) throw new DraftError(404, "photo not found");
      const next = [...fresh.photoKeys];
      next[slot] = key;
      await tx.character.update({ where: { id: fresh.id }, data: { photoKeys: next } });
      await tx.order.update({ where: { id }, data: { updatedAt: new Date() } });
      const staged = await stageUnusedPhotoKeys(tx, [previous]);
      return { previous, staged };
    });
    newKey = null;
    await flushStagedDeletions(replaced.staged);
    return json({ key, slot, url: fileUrl(order.id, key) }, 200, corsHeaders(req));
  } catch (err) {
    if (newKey) await removeUncommitted(newKey);
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
    assertDraftContentEditable(order);
    const body = (await req.json()) as { position?: number; slot?: number };
    if (!Number.isInteger(body.position) || !Number.isInteger(body.slot)) throw new DraftError(400, "bad position or slot");

    const removed = await withSerializableTransactionRetry(async (tx) => {
      await lockEditableOrder(tx, id);
      const character = await getCharacter(id, body.position!, tx);
      const removedKey = character.photoKeys[body.slot!];
      if (!removedKey) throw new DraftError(404, "photo not found");
      const next = character.photoKeys.filter((_, index) => index !== body.slot);
      await tx.character.update({ where: { id: character.id }, data: { photoKeys: next } });
      await tx.order.update({ where: { id }, data: { updatedAt: new Date() } });
      return stageUnusedPhotoKeys(tx, [removedKey]);
    });
    await flushStagedDeletions(removed);
    return json({ ok: true }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
