import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { DraftError } from "./draft";

export type RollingQuotaTable = "PreviewQuota" | "StoryQuota" | "GuestDraftQuota";
export type QuotaSubject = { subject: string; limit: number };
export type QuotaReservation = { id: string; subject: string };

export function ipSubject(ip: string): string {
  return `ip:${ip}`;
}

export function userSubject(userId: string): string {
  return `user:${userId}`;
}

export function readQuotaLimit(value: string | undefined, fallback: number): number {
  if (value === undefined || !/^(?:0|[1-9]\d*)$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : fallback;
}

export async function lockRollingSubject(
  tx: Prisma.TransactionClient,
  namespace: string,
  subject: string,
): Promise<void> {
  const lockKey = createHash("sha256").update(`${namespace}:${subject}`).digest().readInt32BE(0);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
}

/** Consume a rolling 30-day reservation atomically for every active subject. */
export async function consumeRollingQuota(
  tx: Prisma.TransactionClient,
  table: RollingQuotaTable,
  subjects: QuotaSubject[],
  now = new Date(),
  message = "preview_quota_exceeded",
): Promise<QuotaReservation[]> {
  const active = [...subjects].sort((a, b) => a.subject.localeCompare(b.subject));
  if (active.length === 0) return [];

  for (const { subject } of active) {
    await lockRollingSubject(tx, table, subject);
  }

  const windowStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const tableName = Prisma.raw(`"${table}"`);
  for (const { subject, limit } of active) {
    const rows = await tx.$queryRaw<Array<{ count: bigint }>>(
      Prisma.sql`SELECT COUNT(*)::bigint AS count FROM ${tableName} WHERE subject = ${subject} AND "createdAt" >= ${windowStart}`,
    );
    if (Number(rows[0]?.count ?? 0) >= limit) throw new DraftError(429, message);
  }

  const reservations = active.map(({ subject }) => ({ id: randomUUID(), subject }));
  for (const reservation of reservations) {
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO ${tableName} ("id", "subject", "createdAt") VALUES (${reservation.id}, ${reservation.subject}, ${now})`,
    );
  }
  return reservations;
}

/** Release exactly the reservations created by one committed state transition. */
export async function releaseRollingQuota(
  tx: Prisma.TransactionClient,
  table: RollingQuotaTable,
  reservations: QuotaReservation[],
): Promise<void> {
  const ordered = [...reservations].sort((a, b) =>
    a.subject.localeCompare(b.subject) || a.id.localeCompare(b.id));
  if (ordered.length === 0) return;

  const lockedSubjects = new Set<string>();
  for (const { subject } of ordered) {
    if (lockedSubjects.has(subject)) continue;
    lockedSubjects.add(subject);
    await lockRollingSubject(tx, table, subject);
  }

  const tableName = Prisma.raw(`"${table}"`);
  const ids = ordered.map(({ id }) => id);
  const released = await tx.$executeRaw(
    Prisma.sql`DELETE FROM ${tableName} WHERE "id" IN (${Prisma.join(ids)})`,
  );
  if (released !== ids.length) {
    throw new Error(`quota compensation released ${released} of ${ids.length} reservations`);
  }
}
