// One SQLite Durable Object per authenticated account. Never store an image,
// a token or an intermediate dish. A completed scan is the only replayable value.
const RUN_LIMIT = 5 * 60_000;
const RESULT_TTL = 15 * 60_000;
const ID_TTL = 48 * 60 * 60_000;
const headers = { "cache-control": "no-store", "content-type": "application/json" };
const error = (code, status) => Response.json({ code }, { status, headers });
const valid = id => typeof id === "string" && /^scan-[a-z0-9-]{8,64}$/i.test(id);

export class ScanJobs {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, phase TEXT, deadline INTEGER, purge INTEGER, result TEXT)");
  }

  lookup(session, polling = true) {
    if (!valid(session)) return error("invalid_session", 400);
    const row = this.sql.exec("SELECT * FROM jobs WHERE id=?", session.toLowerCase()).toArray()[0];
    if (!row) return polling ? error("scan_unknown", 404) : null;
    if (row.deadline <= Date.now() || row.phase === "expired") return error("scan_expired", 410);
    if (row.phase === "failed") return error("scan_failed", 422);
    if (row.phase === "complete") return new Response(row.result, {
      headers: { ...headers, "X-Tavue-Scan-Resume": "hit", "X-Tavue-Scan-Mode": "fast-recovered" }
    });
    return Response.json({ code: "scan_retry_pending" }, {
      status: polling ? 202 : 409, headers: { ...headers, "Retry-After": "3" }
    });
  }

  // No await between lookup and INSERT. This guard also covers unlimited users.
  async claim(session) {
    const prior = this.lookup(session, false);
    if (prior) return prior;
    const now = Date.now();
    this.sql.exec("INSERT INTO jobs VALUES (?, 'running', ?, ?, NULL)", session.toLowerCase(), now + RUN_LIMIT, now + ID_TTL);
    await this.schedule();
    return null;
  }

  complete(session, result) {
    const body = JSON.stringify(result);
    if (new TextEncoder().encode(body).length > 1_900_000) throw new Error("scan_result_too_large");
    this.sql.exec("UPDATE jobs SET phase='complete', result=?, deadline=? WHERE id=? AND phase='running'",
      body, Date.now() + RESULT_TTL, session.toLowerCase());
  }

  fail(session) {
    this.sql.exec("UPDATE jobs SET phase='failed' WHERE id=? AND phase='running'", session.toLowerCase());
  }

  async schedule() {
    // Serialize alarm updates so concurrent completions cannot postpone cleanup.
    const current = this.scheduling ?? Promise.resolve();
    this.scheduling = current.catch(() => {}).then(async () => {
      const next = this.sql.exec("SELECT MIN(CASE WHEN phase='expired' THEN purge ELSE deadline END) AS wake FROM jobs").toArray()[0]?.wake;
      if (typeof next === "number") await this.ctx.storage.setAlarm(next);
    });
    await this.scheduling;
  }

  async alarm() {
    const now = Date.now();
    this.sql.exec("DELETE FROM jobs WHERE purge<=?", now);
    this.sql.exec("UPDATE jobs SET phase='expired', result=NULL WHERE deadline<=? AND phase!='expired'", now);
    await this.schedule();
  }
}
