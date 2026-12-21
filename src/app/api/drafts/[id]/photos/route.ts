import { randomBytes } from "node:crypto";
import { db } from "../../../../../lib/db";
import { assertDraftContentEditable, corsHeaders, corsPreflight, DraftError, EDITABLE_STATUSES, json, requireDraft } from "../../../../../lib/draft";
import { fileUrl } from "../../../../../lib/filetoken";
import { IMAGE_CONTENT_TYPES, MAX_PHOTO_SIZE, MAX_PHOTOS_PER_HERO, sniffImage } from "../../../../../lib/image";
import { keys, storage } from "../../../../../lib/storage";

type Ctx = { params: Promise<{ id: string }> };

const MAX_SIZE = MAX_PHOTO_SIZE;
const MAX_PHOTOS = MAX_PHOTOS_PER_HERO;

/** Ключ версионируется при каждой загрузке: старый URL навсегда устаревает, кэш безопасен. */
function photoKey(orderId: string, position: number, slot: number, kind: string) {
  const ext = kind === "jpeg" ? "jpg" : kind;
  const version = randomBytes(4).toString("hex");
  return `${keys.heroPhoto(orderId, String(position), slot)}-v${version}.${ext}`;
}

async function getCharacter(orderId: string, position: number) {
  const character = await db.character.findUnique({ where: { orderId_position: { orderId, position } } });
  if (!character) throw new DraftError(409, "save heroes first");
  return character;
}

// Файл принимаем сырым телом (application/octet-stream), а не multipart:
// на Windows в Next dev req.formData() с бинарной частью зависает.
function uploadParams(req: Request) {
  const url = new URL(req.url);
  const slot = url.searchParams.get("slot");
  return {
    position: Number(url.searchParams.get("position")),
    slot: slot === null ? null : Number(slot),
    length: Number(req.headers.get("content-length") ?? 0),
  };
}

async function readAndValidate(req: Request, declaredLength: number) {
  if (declaredLength > MAX_SIZE) throw new DraftError(413, "file too large");
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length === 0) throw new DraftError(400, "file required");
  if (buf.length > MAX_SIZE) throw new DraftError(413, "file too large");
  const kind = sniffImage(buf);
  if (!kind) throw new DraftError(415, "unsupported or corrupted image");
  return { buf, kind };
}

async function deleteIfUnused(key: string) {
  const stillUsed = await db.character.count({ where: { photoKeys: { has: key } } });
  if (stillUsed === 0) await storage().delete(key);
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
    assertDraftContentEditable(order);
    const { position, length } = uploadParams(req);
    if (!Number.isInteger(position) || position < 0 || position > 3) throw new DraftError(400, "bad position");

    const character = await getCharacter(order.id, position);
    if (character.photoKeys.length >= MAX_PHOTOS) throw new DraftError(409, "photo limit reached");
    const { buf, kind } = await readAndValidate(req, length);

    const slot = character.photoKeys.length;
    const key = photoKey(order.id, position, slot, kind);
    await storage().put(key, buf, IMAGE_CONTENT_TYPES[kind]);
    await db.character.update({ where: { id: character.id }, data: { photoKeys: [...character.photoKeys, key] } });
    return json({ key, slot, url: fileUrl(order.id, key) }, 201, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
    assertDraftContentEditable(order);
    const { position, slot, length } = uploadParams(req);
    if (!Number.isInteger(position) || position < 0 || position > 3) throw new DraftError(400, "bad position");
    if (slot === null || !Number.isInteger(slot) || slot < 0 || slot >= MAX_PHOTOS) throw new DraftError(400, "bad slot");

    const character = await getCharacter(order.id, position);
    const oldKey = character.photoKeys[slot];
    if (!oldKey) throw new DraftError(404, "photo not found");
    const { buf, kind } = await readAndValidate(req, length);

    const key = photoKey(order.id, position, slot, kind);
    await storage().put(key, buf, IMAGE_CONTENT_TYPES[kind]);
    const next = [...character.photoKeys];
    next[slot] = key;
    await db.character.update({ where: { id: character.id }, data: { photoKeys: next } });
    await deleteIfUnused(oldKey);
    return json({ key, slot, url: fileUrl(order.id, key) }, 200, corsHeaders(req));
  } catch (err) {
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

    const character = await getCharacter(order.id, body.position!);
    const key = character.photoKeys[body.slot!];
    if (!key) throw new DraftError(404, "photo not found");

    const next = character.photoKeys.filter((_, index) => index !== body.slot);
    await db.character.update({ where: { id: character.id }, data: { photoKeys: next } });
    await deleteIfUnused(key);
    return json({ ok: true }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
