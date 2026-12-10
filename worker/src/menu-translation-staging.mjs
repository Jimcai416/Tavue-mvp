import { DurableObject } from "cloudflare:workers";
export { default } from "./menu-translation.mjs";

export class MenuTranslationBudget extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS budget (id INTEGER PRIMARY KEY, day TEXT NOT NULL, used INTEGER NOT NULL)");
  }

  reserve() {
    const day = new Date().toISOString().slice(0, 10);
    // This budget is only for the isolated TestFlight translation worker.
    // The atomic statement keeps a strict account-wide limit across edge regions.
    return this.sql.exec(`
      INSERT INTO budget (id, day, used) VALUES (1, ?, 1)
      ON CONFLICT(id) DO UPDATE SET
        used = CASE WHEN budget.day = excluded.day THEN budget.used + 1 ELSE 1 END,
        day = excluded.day
      WHERE budget.day != excluded.day OR budget.used < 24
      RETURNING used`, day).toArray().length === 1;
  }
}
