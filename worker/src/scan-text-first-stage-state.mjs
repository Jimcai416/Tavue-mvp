import { DurableObject } from "cloudflare:workers";

const DAILY_MODEL_ATTEMPTS = 12;
const SCAN_RESULT_KEY = /^scan-result:[a-f0-9]{32}:scan-[a-z0-9-]{8,64}:text-first-v1$/i;
const MAX_REPLAY_SIZE = 900_000;
const REPLAY_AGE_MS = 15 * 60_000;

export class ScanTextFirstStageState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS model_budget (day TEXT PRIMARY KEY, used INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS recovery (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL)");
  }

  reserve() {
    const day = new Date().toISOString().slice(0, 10);
    this.sql.exec("DELETE FROM model_budget WHERE day < ?", day);
    // SQLite executes this read-modify-write atomically inside a single DO.
    const rows = this.sql.exec(
      "INSERT INTO model_budget (day, used) VALUES (?, 1) " +
      "ON CONFLICT(day) DO UPDATE SET used = used + 1 WHERE used < ? RETURNING used",
      day, DAILY_MODEL_ATTEMPTS,
    ).toArray();
    return rows.length === 1;
  }

  get(key) {
    if (typeof key !== "string" || !SCAN_RESULT_KEY.test(key)) return null;
    return this.sql.exec("SELECT value FROM recovery WHERE key = ? AND expires > ?", key, Date.now()).toArray()[0]?.value ?? null;
  }

  async put(key, value) {
    if (typeof key !== "string" || !SCAN_RESULT_KEY.test(key) ||
        typeof value !== "string" || value.length > MAX_REPLAY_SIZE) return;
    const now = Date.now();
    this.sql.exec("DELETE FROM recovery WHERE expires <= ?", now);
    this.sql.exec(
      "INSERT OR REPLACE INTO recovery (key, value, expires) VALUES (?, ?, ?)",
      key, value, now + REPLAY_AGE_MS,
    );
    // Durable deletion even on an idle account; a single alarm maintains the
    // floor without re-arming one alarm per request.
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) await this.ctx.storage.setAlarm(now + REPLAY_AGE_MS);
  }

  async alarm() {
    const now = Date.now();
    this.sql.exec("DELETE FROM recovery WHERE expires <= ?", now);
    const next = this.sql.exec("SELECT MIN(expires) AS next FROM recovery").one()?.next;
    if (typeof next === "number") await this.ctx.storage.setAlarm(next);
  }
}

export default {
  fetch: () => new Response("Not found", { status: 404 }),
};
