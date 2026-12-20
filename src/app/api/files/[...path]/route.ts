import { db } from "../../../../lib/db";
import { verifyFileToken } from "../../../../lib/filetoken";
import { storage } from "../../../../lib/storage";

type Ctx = { params: Promise<{ path: string[] }> };

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

/**
 * Отдача приватных файлов по короткоживущей подписи (?e=&s=) на конкретный файл.
 * Постоянный guestToken в URL не используется; чужой файл/черновик — 404 без раскрытия.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  const key = path.join("/");
  const imageMatch = key.match(/^orders\/([^/]+)\/(?:photos\/[^/]+\/[^/]+-v[0-9a-z]+|preview\/[^/]+-v[0-9a-z]+|(?:full|typesetting)\/r[0-9]+\/page-[0-9]+)\.(jpg|jpeg|png|webp)$/);
  const fileMatch = imageMatch ?? key.match(/^orders\/([^/]+)\/pdf\/(block|cover|digital)\.pdf$/);
  if (!fileMatch) return Response.json({ error: "not found" }, { status: 404 });
  const orderId = fileMatch[1]!;

  const url = new URL(req.url);
  const expires = Number(url.searchParams.get("e"));
  const signature = url.searchParams.get("s") ?? "";
  if (!verifyFileToken(orderId, key, expires, signature)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!order) return Response.json({ error: "not found" }, { status: 404 });

  const body = await storage().get(key);
  if (!body) return Response.json({ error: "not found" }, { status: 404 });

  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "cache-control": "private, max-age=3600",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}
