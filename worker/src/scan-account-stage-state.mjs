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
    this.sql.exec("CREATE TABLE IF NOT EXISTS unlimited_events (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS manual_grant (id TEXT PRIMARY KEY, amount INTEGER NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS manual_spend (session_id TEXT PRIMARY KEY)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS scan_recovery (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)");
  }

  currentAccess() {
    return this.sql.exec("SELECT * FROM unlimited_events ORDER BY rowid DESC LIMIT 1").toArray()[0];
  }

  setUnlimited({id, enabled, expected, reason, actor}) {
    if(typeof id!=="string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
       typeof enabled!=="boolean" || typeof actor!=="string" || !actor || actor.length>254 ||
       typeof reason!=="string" || !reason.trim() || reason.length>120) throw Error("Invalid change");
    const current=this.currentAccess();
    if(current?.id===id) return current.enabled===Number(enabled) && current.reason===reason && current.actor===actor ? current : null;
    if((current?.id??null)!==expected || !!current?.enabled===enabled) return null;
    return this.sql.exec("INSERT INTO unlimited_events VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING *",
      id, Number(enabled), reason, actor, Date.now()).toArray()[0]??null;
  }

  // The receipt is also the credit. Retrying the same operation cannot mint a second credit.
  grantScans({ id, amount, reason, actor }) {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
        !Number.isInteger(amount) || amount < 1 || amount > 100 ||
        typeof reason !== "string" || !reason.trim() || reason.length > 120 ||
        typeof actor !== "string" || !actor || actor.length > 254) throw Error("Invalid grant");
    if(this.currentAccess()?.enabled) return null;
    this.sql.exec("INSERT INTO manual_grant VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
      id, amount, reason, actor, Date.now());
    const receipt = this.sql.exec("SELECT * FROM manual_grant WHERE id=?", id).toArray()[0];
    return receipt.amount === amount && receipt.actor === actor && receipt.reason === reason ? receipt : null;
  }

  manualBalance() {
    return this.sql.exec("SELECT COALESCE(SUM(amount),0) - (SELECT COUNT(*) FROM manual_spend) AS balance FROM manual_grant").toArray()[0].balance;
  }

  inspectAllowance(approved, details) {
    const allowance = this.meteredAllowance(approved);
    const current=this.currentAccess();
    const manual = this.manualBalance();
    return { ...allowance, unlimited:!!current?.enabled, manual, photo: Number.isSafeInteger(approved) ? allowance.bonusRemaining - manual : null,
      ...(details ? { revision:current?.id??null, changes:this.sql.exec("SELECT * FROM unlimited_events ORDER BY rowid DESC LIMIT 30").toArray(), history: this.sql.exec("SELECT * FROM manual_grant ORDER BY created DESC, rowid DESC LIMIT 30").toArray() } : {}) };
  }

  async reserveForScan(sessionKey, approvedPhotoCount = 0) {
    const sessionId = canonicalScanSession(sessionKey);
    if (!sessionId) return "invalid";
    if (this.sql.exec("SELECT session_id FROM scan_bonus_use WHERE session_id = ?", sessionId).toArray()[0]) return "already_reserved";
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const expires = now + ADMISSION_TTL_MS;
    this.sql.exec("DELETE FROM scan_admission WHERE expires <= ?", now);

    // Keep replay protection but never debit a metered day or a bonus while unlimited.
    if(this.currentAccess()?.enabled) {
      const saved=this.sql.exec("INSERT INTO scan_admission VALUES (?,?,?) ON CONFLICT(session_id) DO NOTHING RETURNING session_id",sessionId,"unlimited",expires).toArray()[0];
      if(!saved)return "already_reserved";
      await this.ensureCleanupAlarm(expires);
      return "granted";
    }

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
    // Manual credits are spent after daily allowance and independently of photo rewards.
    if (this.manualBalance() > 0) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("INSERT INTO manual_spend VALUES (?)", sessionId);
        this.sql.exec("INSERT INTO scan_bonus_use VALUES (?)", sessionId);
        this.sql.exec("INSERT INTO scan_admission VALUES (?,?,?)", sessionId, day, expires);
      });
      await this.ensureCleanupAlarm(expires);
      return "granted";
    }
    if (!Number.isSafeInteger(approvedPhotoCount) || approvedPhotoCount < 1) return "quota";
    const spent = this.ctx.storage.transactionSync(() => {
      const bonus = this.sql.exec(
        "INSERT INTO scan_bonus_use (session_id) SELECT ? WHERE (SELECT COUNT(*) FROM scan_bonus_use WHERE session_id NOT IN (SELECT session_id FROM manual_spend)) < ? " +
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
    if(this.currentAccess()?.enabled) return {unlimited:true,dailyLimit:null,remaining:null,resetAt:null};
    return this.meteredAllowance(approvedPhotoCount);
  }

  meteredAllowance(approvedPhotoCount) {
    const now = Date.now();
    const utcDay = new Date(now).toISOString().slice(0, 10);
    const resetAt = new Date(Date.parse(utcDay + "T00:00:00Z") + 86_400_000).toISOString();
    const used = this.sql.exec(
      "SELECT COUNT(*) AS scans FROM scan_admission WHERE utc_day = ? AND expires > ? AND session_id NOT IN (SELECT session_id FROM scan_bonus_use)", utcDay, now
    ).toArray()[0]?.scans ?? 0;
    const result = { unlimited: false, dailyLimit: DAILY_DISTINCT_SCANS,
      remaining: Math.max(0, DAILY_DISTINCT_SCANS - used), resetAt };
    const manual = this.manualBalance();
    if (!Number.isSafeInteger(approvedPhotoCount) || approvedPhotoCount < 0)
      return manual ? { ...result, bonusRemaining: manual } : result;
    const spent = this.sql.exec("SELECT COUNT(*) AS used FROM scan_bonus_use WHERE session_id NOT IN (SELECT session_id FROM manual_spend)").toArray()[0]?.used ?? 0;
    return { ...result, bonusRemaining: manual + Math.max(0, approvedPhotoCount - spent) };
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
