import { DurableObject } from "cloudflare:workers";

const DAILY_DISTINCT_SCANS = 3;
const SESSION_KEY = /^scan-[a-z0-9-]{8,64}$/i;
const REPLAY_KEY = /^scan-result:[a-f0-9]{32}:(scan-[a-z0-9-]{8,64}):text-first-v1$/i;
const ADMISSION_TTL_MS = 48 * 60 * 60_000;
const REPLAY_TTL_MS = 15 * 60_000;
const MAX_REPLAY_SIZE = 900_000;

function canonicalScanSession(value) {
  if (typeof value !== "string" || value.length > 160) return null;
  const id = SESSION_KEY.test(value) ? value : REPLAY_KEY.exec(value)?.[1];
  return id?.toLowerCase() ?? null;
}

export class ScanAccountStageState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS scan_admission (session_id TEXT PRIMARY KEY, utc_day TEXT NOT NULL, expires INTEGER NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS scan_admission_utc_day ON scan_admission (utc_day)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS scan_bonus_use (session_id TEXT PRIMARY KEY)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS scan_recovery (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)");
  }

  async reserveForScan(sessionKey, approvedPhotoCount = 0) {
    const sessionId = canonicalScanSession(sessionKey);
    if (!sessionId) return "invalid";
    if (this.sql.exec("SELECT session_id FROM scan_bonus_use WHERE session_id = ?", sessionId).toArray()[0]) return "already_reserved";
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const expires = now + ADMISSION_TTL_MS;
    this.sql.exec("DELETE FROM scan_admission WHERE expires <= ?", now);

    // A single INSERT ... RETURNING is the admission decision. Only the
    // request that creates the row may start model work. A concurrent or late
    // duplicate may replay cached text but can never reserve the same slot.
    const inserted = this.sql.exec(
      "INSERT INTO scan_admission (session_id, utc_day, expires) " +
      "SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM scan_admission WHERE utc_day = ? AND session_id NOT IN (SELECT session_id FROM scan_bonus_use)) < ? " +
      "ON CONFLICT(session_id) DO NOTHING RETURNING session_id",
      sessionId, day, expires, day, DAILY_DISTINCT_SCANS,
    ).toArray()[0];
    if (inserted) {
      await this.ensureCleanupAlarm(expires);
      return "granted";
    }
    const existing = this.sql.exec("SELECT session_id FROM scan_admission WHERE session_id = ?", sessionId).toArray()[0];
    if (existing) return "already_reserved";
    if (!Number.isSafeInteger(approvedPhotoCount) || approvedPhotoCount < 1) return "quota";
    const spent = this.ctx.storage.transactionSync(() => {
      const bonus = this.sql.exec(
        "INSERT INTO scan_bonus_use (session_id) SELECT ? WHERE (SELECT COUNT(*) FROM scan_bonus_use) < ? " +
        "ON CONFLICT(session_id) DO NOTHING RETURNING session_id", sessionId, approvedPhotoCount,
      ).toArray()[0];
      if (!bonus) return false;
      this.sql.exec("INSERT INTO scan_admission (session_id,utc_day,expires) VALUES (?,?,?)", sessionId, day, expires);
      return true;
    });
    if (!spent) return "quota";
    await this.ensureCleanupAlarm(expires);
    return "granted";
  }

  getAllowance(approvedPhotoCount) {
    const now = Date.now();
    const utcDay = new Date(now).toISOString().slice(0, 10);
    const resetAt = new Date(Date.parse(utcDay + "T00:00:00Z") + 86_400_000).toISOString();
    const used = this.sql.exec(
      "SELECT COUNT(*) AS scans FROM scan_admission WHERE utc_day = ? AND expires > ? AND session_id NOT IN (SELECT session_id FROM scan_bonus_use)", utcDay, now
    ).toArray()[0]?.scans ?? 0;
    const result = { unlimited: false, dailyLimit: DAILY_DISTINCT_SCANS,
      remaining: Math.max(0, DAILY_DISTINCT_SCANS - used), resetAt };
    if (!Number.isSafeInteger(approvedPhotoCount) || approvedPhotoCount < 0) return result;
    const spent = this.sql.exec("SELECT COUNT(*) AS used FROM scan_bonus_use").toArray()[0]?.used ?? 0;
    return { ...result, bonusRemaining: Math.max(0, approvedPhotoCount - spent) };
  }

  get(key) {
    if (typeof key !== "string" || !REPLAY_KEY.test(key)) return null;
    return this.sql.exec("SELECT value FROM scan_recovery WHERE key = ? AND expires > ?", key, Date.now()).toArray()[0]?.value ?? null;
  }

  async put(key, value) {
    if (typeof key !== "string" || !REPLAY_KEY.test(key) ||
        typeof value !== "string" || value.length > MAX_REPLAY_SIZE) return;
    const now = Date.now();
    const expires = now + REPLAY_TTL_MS;
    this.sql.exec("DELETE FROM scan_recovery WHERE expires <= ?", now);
    this.sql.exec("INSERT OR REPLACE INTO scan_recovery (key, value, expires) VALUES (?, ?, ?)", key, value, expires);
    await this.ensureCleanupAlarm(expires);
  }

  async ensureCleanupAlarm(expires) {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > expires) await this.ctx.storage.setAlarm(expires);
  }

  async alarm() {
    const now = Date.now();
    this.sql.exec("DELETE FROM scan_admission WHERE expires <= ?", now);
    this.sql.exec("DELETE FROM scan_recovery WHERE expires <= ?", now);
    const next = this.sql.exec(
      "SELECT MIN(expires) AS next FROM (" +
      "SELECT MIN(expires) AS expires FROM scan_admission UNION ALL SELECT MIN(expires) FROM scan_recovery)",
    ).toArray()[0]?.next;
    if (typeof next === "number") await this.ctx.storage.setAlarm(next);
  }
}

// Stub is only reachable by an explicit DO binding. Do not add public routes.
export default {
  fetch: () => new Response("Not found", { status: 404 }),
};
