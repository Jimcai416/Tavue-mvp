import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate } from 'node:timers/promises';

const original = readFileSync(new URL('../worker/src/gemini-preview.ts', import.meta.url), 'utf8');
const head = `
class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
const normalizeDishName = s => s.trim().toLowerCase();
`;
const compiled = stripTypeScriptTypes(head + original.replace(/^import .*;$/gm, ''));
const { PhotoQueue, default: worker } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

const db = new DatabaseSync(':memory:');
let alarmAt = null;
function exec(query, ...args) {
  if (!args.length && query.trim().split(';').filter(s => s.trim()).length > 1) {
    db.exec(query);
    return { toArray: () => [] };
  }
  const statement = db.prepare(query);
  const rows = statement.columns().length ? statement.all(...args) : (statement.run(...args), []);
  return { [Symbol.iterator]: () => rows[Symbol.iterator](), toArray: () => rows, one: () => { assert.equal(rows.length, 1); return rows[0]; } };
}
const storage = {
  sql: { exec },
  transactionSync(fn) {
    db.exec('BEGIN');
    try {
      const value = fn();
      db.exec('COMMIT');
      return value;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  },
  async getAlarm() { return alarmAt; },
  async setAlarm(at) { alarmAt = at; },
  async deleteAlarm() { alarmAt = null; },
};
const env = { GEMINI_API_KEY: 'local-test', PHOTO_ASSETS: { async put() {} } };
const queue = new PhotoQueue({ storage }, env);
new PhotoQueue({ storage }, env); // database migration is safe to run twice
env.PHOTO_QUEUE = { getByName: () => queue };

let inFlight = 0;
let peak = 0;
const started = [];
const pending = new Map();
globalThis.fetch = async (_, init) => {
  const { name } = JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
  started.push(name);
  inFlight++;
  peak = Math.max(peak, inFlight);
  const status = await new Promise(resolve => pending.set(name, resolve));
  pending.delete(name);
  inFlight--;
  return status === 200 ? Response.json({ candidates: [{ content: { parts: [{ inlineData: {
    mimeType: 'image/png', data: 'YQ=='
  }}] }}] }) : new Response(null, { status });
};
const release = async (name, status = 200) => {
  assert.ok(pending.has(name), name + ' is running');
  pending.get(name)(status);
  await setImmediate();
};
const client = 'test-client-identifier';
const candidates = names => names.map(name => ({ name, query: name, ingredients: [] }));
const names = ['first', 'slow', 'third', 'fourth', 'opened'];
const job = await queue.enqueue(client, candidates(names), names);
assert.deepEqual(queue.status(job.id).states, names.map(() => "queued"));
const running = queue.alarm();
await setImmediate();
assert.deepEqual(started, names.slice(0, 3));
assert.deepEqual(queue.status(job.id).states, ["running", "running", "running", "queued", "queued"]);
const boost = clientId => worker.fetch(new Request('https://example.test/photo-jobs/' + job.id + '/priority/4', {
  method: 'POST', headers: { 'x-tavue-client': clientId }
}), env);
assert.equal((await boost('different-client-id')).status, 404);
assert.equal((await boost(client)).status, 200);
await release('first');
assert.ok(pending.has('slow'));
assert.deepEqual(started, ['first', 'slow', 'third', 'opened']);
assert.equal(queue.status(job.id).pending, 4);
await release('opened');
assert.equal(started.at(-1), 'fourth');
await release('third');
await release('fourth');
await release('slow');
await running;
assert.equal(peak, 3);
assert.equal(queue.status(job.id).pending, 0);
assert.equal(queue.status(job.id).images.filter(Boolean).length, 5);
assert.equal(alarmAt, null);
const reused = await queue.enqueue(client, candidates(names), names);
assert.deepEqual(reused.images, queue.status(job.id).images);
await queue.alarm();
assert.equal(started.length, 5);

const day = new Date().toISOString().slice(0,10);
const month = 'month:' + day.slice(0,7);
exec('UPDATE attempts SET count = 4999 WHERE id = ?', month);
const capped = await queue.enqueue(client, candidates(['budget-last', 'budget-blocked']), ['budget-last', 'budget-blocked']);
const cappedRun = queue.alarm();
await setImmediate();
assert.equal(started.at(-1), 'budget-last');
await release('budget-last');
await cappedRun;
assert.equal(started.length, 6);
assert.equal(queue.status(capped.id).pending, 1);
assert.equal(exec('SELECT count FROM attempts WHERE id = ?', month).one().count, 5000);
assert.ok(alarmAt > Date.now() + 1000);

exec('UPDATE attempts SET count = 399 WHERE id = ?', day);
exec('UPDATE attempts SET count = 0 WHERE id = ?', month);
const dayCap = queue.alarm();
await setImmediate();
await release('budget-blocked');
await dayCap;
assert.equal(exec('SELECT count FROM attempts WHERE id = ?', day).one().count, 400);
const retryJob = await queue.enqueue(client, candidates(['retry-once']), ['retry-once']);
const blockedRun = started.length;
await queue.alarm();
assert.equal(started.length, blockedRun);
exec('UPDATE attempts SET count = 0 WHERE id = ?', day);
const retryRun = queue.alarm();
await setImmediate();
await release('retry-once', 429);
await retryRun;
assert.equal(queue.status(retryJob.id).pending, 1);
assert.ok(alarmAt > Date.now() + 1000);
exec("UPDATE photos SET created = 0 WHERE status = 'queued'");
const retriedRun = queue.alarm();
await setImmediate();
await release('retry-once', 429);
await retriedRun;
assert.equal(queue.status(retryJob.id).unavailable, 1);
assert.deepEqual(queue.status(retryJob.id).states, ["failed"]);
const blankJob = await queue.enqueue(client, [candidates(["ready-again"])[0], null], ["ready-again", "generic"]);
assert.deepEqual(queue.status(blankJob.id).states, ["queued", "not_requested"]);
assert.equal(started.filter(x => x === 'retry-once').length, 2);
console.log('PASS: immediate refill, opened-dish priority, different-client rejection, cap of 3, cached reuse, daily/monthly limits and one retry');
