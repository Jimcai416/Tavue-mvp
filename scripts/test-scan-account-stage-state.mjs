import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Script, createContext } from "node:vm";
import { pathToFileURL } from "node:url";

let now = Date.parse("2026-12-10T23:55:00Z");
class MeterClock extends Date {
  static now() { return now; }
}

const source = readFileSync(new URL("../worker/src/scan-account-stage-state.mjs", import.meta.url), "utf8")
  .replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject { constructor(ctx) { this.ctx = ctx; } }')
  .replace("export class ScanAccountStageState", "class ScanAccountStageState")
  .replace("export default {", "globalThis.worker = {");
const stateModule = createContext({ Date: MeterClock, Response });
new Script(source + "\nglobalThis.StageState = ScanAccountStageState;").runInContext(stateModule);
const StageState = stateModule.StageState;
function setup() {
  const db = new DatabaseSync(":memory:");
  let alarmTime = null;
  const storage = {
    sql: {
      exec(query, ...parameters) {
        const returnsRows = query.startsWith("SELECT") || query.includes(" RETURNING ");
        const prepared = db.prepare(query);
        const rows = returnsRows ? prepared.all(...parameters) : (prepared.run(...parameters), []);
        return { toArray: () => rows };
      },
    },
    transactionSync(fn) { db.exec("BEGIN"); try { const result = fn(); db.exec("COMMIT"); return result; } catch(e) { db.exec("ROLLBACK"); throw e; } },
    getAlarm: async () => alarmTime,
    setAlarm: async (ms) => { alarmTime = ms; },
  };
  return { box: new StageState({ storage }, {}), db, storage, getAlarmTime: () => alarmTime };
}

const root = setup();
const meter = root.box;
const key = (session) => "scan-result:83a77e763d57930d4e5a94b5439c28d8:" + session + ":text-first-v1";
const sessions = Array.from({length:24},(_,i)=>"scan-account-session-"+String(i).padStart(2,"0"));
const concurrent = await Promise.all(sessions.flatMap(id=>[meter.reserveForScan(id), meter.reserveForScan(key(id))]));
assert.equal(concurrent.filter(result => result === "granted").length, 3, "exactly three provider admissions");
assert.equal(concurrent.filter(result => result === "already_reserved").length, 3, "duplicate client keys never rerun provider");
assert.equal(concurrent.filter(result => result === "quota").length, 42);
assert.equal(root.db.prepare("SELECT COUNT(*) AS n FROM scan_admission").get().n, 3);
assert.equal(meter.getAllowance().remaining, 0);
assert.equal(meter.getAllowance().dailyLimit, 3);
assert.match(meter.getAllowance().resetAt, /T00:00:00.000Z$/);
assert.equal(await meter.reserveForScan(sessions[0]), "already_reserved", "an admitted retry cannot start a second provider run at the cap");
assert.equal(await meter.reserveForScan(sessions[12]), "quota");
assert.equal(await meter.reserveForScan("please-skip-quota"), "invalid");
assert.equal(await meter.reserveForScan({ id: sessions[0], bypass: true }), "invalid");
const otherAccount = setup();
assert.equal(await otherAccount.box.reserveForScan(sessions[12]), "granted", "a separate account's store has its own allowance");
assert.equal(otherAccount.box.getAllowance().remaining, 2);
assert.equal(meter.getAllowance().remaining, 0);
assert.equal(meter.get(key(sessions[0])), null);
await meter.put(key(sessions[0]), '{"dishes":[]}');
assert.equal(meter.get(key(sessions[0])), '{"dishes":[]}');
assert.equal(otherAccount.box.get(key(sessions[0])), null, "another account cannot see stored replay");
assert.equal(root.getAlarmTime(), now + 15 * 60_000);
assert.equal((await stateModule.worker.fetch(new Request("https://invalid.example/health"))).status, 404);

now += 6 * 60_000;
assert.equal(await meter.reserveForScan(sessions[0]), "already_reserved", "retry cannot rerun provider even across midnight");
assert.deepEqual(await Promise.all(sessions.slice(16,21).map(id=>meter.reserveForScan(id))), ["granted","granted","granted","quota","quota"]);
assert.equal(root.db.prepare("SELECT COUNT(*) AS n FROM scan_admission WHERE utc_day = ?").get("2026-12-11").n,3);
now += 10 * 60_000;
assert.equal(meter.get(key(sessions[0])), null);
assert.equal(await meter.reserveForScan(sessions[0]), "already_reserved", "expired recovery cannot re-run provider");
await meter.alarm();
assert.equal(root.db.prepare("SELECT COUNT(*) AS n FROM scan_recovery").get().n,0);
assert.equal(root.db.prepare("SELECT COUNT(*) AS n FROM scan_admission").get().n,6);
now += 48 * 60 * 60_000;
await meter.alarm();
assert.equal(root.db.prepare("SELECT COUNT(*) AS n FROM scan_admission").get().n,0);
console.log("SQLite admission: 48 concurrent calls accept only 3 distinct sessions; retry cannot rerun provider after expiry or UTC midnight; isolation and TTL cleanup pass.");

const rewarded = setup();
const rewardCalls = await Promise.all(sessions.flatMap(id => [rewarded.box.reserveForScan(id, 2), rewarded.box.reserveForScan(key(id), 2)]));
assert.equal(rewardCalls.filter(r => r === "granted").length, 5, "three daily and two bonus slots");
assert.equal(rewardCalls.filter(r => r === "already_reserved").length, 5);
assert.equal(rewarded.box.getAllowance(2).dailyLimit, 3);
assert.equal(rewarded.box.getAllowance(2).remaining, 0);
assert.equal(rewarded.box.getAllowance(2).bonusRemaining, 0);
assert.equal(rewarded.box.getAllowance(3).bonusRemaining, 1, "new approval shows one extra");
assert.equal(otherAccount.box.getAllowance(0).bonusRemaining, 0);
now += 49 * 60 * 60_000;
await rewarded.box.alarm();
assert.equal(rewarded.box.getAllowance(2).remaining, 3);
assert.equal(rewarded.box.getAllowance(2).bonusRemaining, 0, "spent bonus does not reset or get purged");
assert.equal(await rewarded.box.reserveForScan(sessions[4], 2), "already_reserved");
console.log("Bonus credits: daily scans are spent first, bonus admissions are atomic and do not reset at midnight.");
// Optional integration against Wrangler's local workerd runtime. No remote
// bindings or deployment are used for these synthetic verified-subject ids.
if (process.env.TAVUE_MINIFLARE) {
  const { Miniflare, convertV4MiniflareOptions } = await import(pathToFileURL(process.env.TAVUE_MINIFLARE).href);
  const options = {
    modules: true,
    script: readFileSync(new URL("../worker/src/scan-account-stage-state.mjs", import.meta.url), "utf8"),
    compatibilityDate: "2026-10-13",
    durableObjects: { ACCOUNT_METER: { className: "ScanAccountStageState", useSQLite: true } },
  };
  const runtime = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options);
  try {
    const ns = await runtime.getDurableObjectNamespace("ACCOUNT_METER");
    const account = ns.getByName("synthetic-verified-subject-1");
    const other = ns.getByName("synthetic-verified-subject-2");
    const concurrent = await Promise.all(sessions.flatMap(id => [
      account.reserveForScan(id),
      account.reserveForScan(key(id)),
    ]));
    assert.equal(concurrent.filter(x => x === "granted").length, 3);
    assert.equal(concurrent.filter(x => x === "already_reserved").length, 3);
    assert.equal(concurrent.filter(x => x === "quota").length, 42);
    assert.equal(await other.reserveForScan(sessions[0]), "granted");
    const withBonus = ns.getByName("synthetic-verified-bonus-subject");
    const burst = await Promise.all(sessions.flatMap(id => [withBonus.reserveForScan(id,2), withBonus.reserveForScan(key(id),2)]));
    assert.equal(burst.filter(r => r === "granted").length, 5);
    assert.equal(burst.filter(r => r === "already_reserved").length, 5);
    const balance = await withBonus.getAllowance(3);
    assert.equal(balance.remaining, 0);
    assert.equal(balance.bonusRemaining, 1);
    const admitted = sessions.find((_, index) => concurrent[index * 2] === "granted" || concurrent[index * 2 + 1] === "granted");
    await account.put(key(admitted), '{"dishes":[]}');
    assert.equal(await account.get(key(admitted)), '{"dishes":[]}');
    assert.equal(await other.get(key(admitted)), null);
    const response = await runtime.dispatchFetch("http://localhost/health");
    assert.equal(response.status, 404);
    console.log("workerd RPC: 48 parallel real Durable Object reservations admitted 3 distinct sessions, with private replay.");
  } finally {
    await runtime.dispose();
  }
}
