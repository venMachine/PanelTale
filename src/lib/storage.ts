import { promises as fs } from "node:fs";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "./env";

/**
 * Приватное хранилище. Бакет закрыт; наружу картинки идут только через
 * API с проверкой доступа (см. /api/files) — так закрытые страницы не утекут.
 */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** List every object below a directory-like key prefix. */
  list(prefix: string): Promise<string[]>;
  /** Временная ссылка на загрузку (фото героев напрямую из браузера). */
  presignUpload(key: string, contentType: string, expiresSec?: number): Promise<string | null>;
}

function safeKey(key: string) {
  if (key.includes("..") || path.isAbsolute(key)) throw new Error("Bad storage key");
  return key;
}

class LocalStorage implements Storage {
  constructor(private root: string) {}
  private p(key: string) {
    return path.join(this.root, safeKey(key));
  }
  async put(key: string, body: Buffer) {
    await fs.mkdir(path.dirname(this.p(key)), { recursive: true });
    await fs.writeFile(this.p(key), body);
  }
  async get(key: string) {
    try {
      return await fs.readFile(this.p(key));
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    await fs.rm(this.p(key), { force: true });
  }
  async list(prefix: string) {
    const result: string[] = [];
    const visit = async (directory: string, relative: string): Promise<void> => {
      let entries;
      try {
        entries = await fs.readdir(directory, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      for (const entry of entries) {
        const child = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await visit(path.join(directory, entry.name), child);
        else if (entry.isFile()) result.push(`${prefix}${child}`);
      }
    };
    await visit(this.p(prefix), "");
    return result;
  }
  async presignUpload() {
    return null; // локально загрузка идёт через API-роут
  }
}

class S3Storage implements Storage {
  private client: S3Client;
  constructor(private bucket: string) {
    const e = env();
    this.client = new S3Client({
      endpoint: e.S3_ENDPOINT || undefined,
      region: e.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY },
    });
  }
  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: safeKey(key), Body: body, ContentType: contentType }),
    );
  }
  async get(key: string) {
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
      const bytes = await r.Body?.transformToByteArray();
      return bytes ? Buffer.from(bytes) : null;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "NoSuchKey") return null;
      throw err;
    }
  }
  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
  }
  async list(prefix: string) {
    const result: string[] = [];
    let continuationToken: string | undefined;
    do {
      const response = await this.client.send(new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: safeKey(prefix),
        ContinuationToken: continuationToken,
      }));
      for (const object of response.Contents ?? []) {
        if (object.Key) result.push(object.Key);
      }
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);
    return result;
  }
  async presignUpload(key: string, contentType: string, expiresSec = 600) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: safeKey(key), ContentType: contentType }),
      { expiresIn: expiresSec },
    );
  }
}

let instance: Storage | null = null;

export function storage(): Storage {
  if (!instance) {
    const e = env();
    instance =
      e.STORAGE_DRIVER === "s3" ? new S3Storage(e.S3_BUCKET) : new LocalStorage(path.resolve(e.STORAGE_LOCAL_DIR));
  }
  return instance;
}

/** Единая схема ключей. Фото героев — отдельный префикс для удаления по сроку. */
export const keys = {
  heroPhoto: (orderId: string, charId: string, n: number) => `orders/${orderId}/photos/${charId}/${n}`,
  sheet: (orderId: string, charId: string, v: number) => `orders/${orderId}/sheets/${charId}-v${v}.png`,
  panel: (orderId: string, panelId: string, v: number) => `orders/${orderId}/panels/${panelId}-v${v}.png`,
  pageRender: (orderId: string, page: number) => `orders/${orderId}/pages/${page}.webp`,
  pdf: (orderId: string, kind: "block" | "cover" | "digital") => `orders/${orderId}/pdf/${kind}.pdf`,
  siteVisual: (name: string) => `site/${name}`,
};
