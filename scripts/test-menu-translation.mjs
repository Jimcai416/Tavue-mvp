import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker/src/menu-translation.mjs";

const origin = "https://menu-test.example/translate-menu";
const first = { id: 0, original_name: "Soupe", translated_name: "Soup", category: "Entrées", description: "Hot broth", ingredients: ["carrot"], worth_it: null };
const second = { id: 1, original_name: "Tarte", translated_name: "Tart", category: "", description: "", ingredients: [], worth_it: null };
const request = (body, headers = {}) => new Request(origin, {
  method: "POST", headers: { "x-tavue-client": "test-client", ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const env = { ANTHROPIC_API_KEY: "mock-only", TRANSLATION_LIMITER: { limit: async () => ({ success: true }) } };
const activeFetch = globalThis.fetch;
function mockOutput(t, rows, inspect = () => {}) {
  globalThis.fetch = async (_, options) => {
    inspect(JSON.parse(options.body));
    return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ rows }) }] });
  };
  t.after(() => { globalThis.fetch = activeFetch; });
}

test("reorders by saved dish identity, exposes only copy, and preserves unavailable fields", async t => {
  mockOutput(t, [
    { id: 1, translated_name: "Tarta", description: "invented", category: "invented", worth_it: "invented", ingredients: [] },
    { id: 0, translated_name: "Sopa", description: "Caldo caliente", category: "Entradas", worth_it: "invented", ingredients: ["zanahoria"] },
  ], payload => {
    const upstream = JSON.parse(payload.messages[0].content);
    assert.deepEqual(upstream.rows, [first, second]);
    assert.ok(!JSON.stringify(payload).includes("Must never send"));
  });
  const res = await worker.fetch(request({ language: "Spanish", rows: [{ ...first, price: "17", image_url: "Must never send", flags: ["contains_nuts"] }, second], profile: "Must never send" }), env);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).rows, [
    { id: 0, translated_name: "Sopa", description: "Caldo caliente", category: "Entradas", worth_it: null, ingredients: ["zanahoria"] },
    { id: 1, translated_name: "Tarta", description: "", category: null, worth_it: null, ingredients: [] },
  ]);
});

test("rejects missing identities or invented ingredients instead of applying a partial translation", async t => {
  mockOutput(t, [{ id: 0, translated_name: "Sopa", description: "", category: "", worth_it: null, ingredients: ["zanahoria", "invented"] }]);
  assert.equal((await worker.fetch(request({ language: "Spanish", rows: [first] }), env)).status, 502);
});

test("requires client and rate binding and rejects invalid language and oversized bodies", async () => {
  const payload = { language: "Spanish", rows: [first] };
  assert.equal((await worker.fetch(request(payload, { "x-tavue-client": "" }), env)).status, 401);
  assert.equal((await worker.fetch(request(payload), { ...env, TRANSLATION_LIMITER: { limit: async () => ({ success: false }) } })).status, 429);
  assert.equal((await worker.fetch(request({ ...payload, language: "invalid" }), env)).status, 400);
  assert.equal((await worker.fetch(request("x".repeat(66_000)), env)).status, 413);
  assert.equal((await worker.fetch(request(payload), {})).status, 503);
});

test("legacy Original uses the printed name but does not invent headings or descriptions", async () => {
  const { originalMenuCopy } = await import("../src/lib/savedMenuCopy.ts");
  const legacy = { original_name: "Soupe", category: "Starters", description: "Soup from saved English scan", flags: ["contains_nuts"], price: "17" };
  const shown = { ...legacy, ...originalMenuCopy(legacy) };
  assert.equal(shown.translated_name, "Soupe");
  assert.equal(shown.category, null);
  assert.equal(shown.description, "");
  assert.deepEqual(shown.flags, legacy.flags);
  assert.equal(shown.price, "17");
  assert.equal(originalMenuCopy({ ...legacy, original_category: "Entrées" }).category, "Entrées");
});
test("saved language display never takes an identity, price, metadata or photo from translated copy", async () => {
  const { pickDishCopy } = await import("../src/lib/savedMenuCopy.ts");
  const dish = { original_name: "Soupe", price: "17", image_url: "https://example.com/asset", menu_allergens: ["nuts"] };
  const display = { ...dish, ...pickDishCopy({ translated_name: "Sopa", original_name: "Other", price: "2", image_url: "evil", menu_allergens: [] }) };
  assert.equal(display.translated_name, "Sopa");
  assert.equal(display.original_name, "Soupe");
  assert.equal(display.price, "17");
  assert.equal(display.image_url, dish.image_url);
  assert.deepEqual(display.menu_allergens, ["nuts"]);
});


test("Workers AI is called only after the isolated daily budget accepts a request", async () => {
  let calls = 0;
  let accept = false;
  const scoped = {
    TRANSLATION_LIMITER: env.TRANSLATION_LIMITER,
    TRANSLATION_BUDGET: { getByName: () => ({ reserve: async () => accept }) },
    AI: { run: async (_model, message) => {
      calls++;
      assert.equal(message.response_format.type, "json_schema");
      assert.deepEqual(JSON.parse(message.messages[1].content).rows, [{ ...first, worth_it: "" }]);
      return { response: { rows: [
        { id: 0, translated_name: "蔬菜汤", description: "热汤", category: "前菜", worth_it: null, ingredients: ["胡萝卜"] },
      ] } };
    } },
  };
  const payload = { language: "Chinese (Simplified)", rows: [{ ...first, photo: "do not send" }] };
  const denied = await worker.fetch(request(payload), scoped);
  assert.equal(denied.status, 429);
  assert.equal(calls, 0);
  accept = true;
  const ok = await worker.fetch(request(payload), scoped);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).rows[0].translated_name, "蔬菜汤");
  assert.equal(calls, 1);
});

test("long menus use at most two overlapping batches, show progress, and keep input order", async () => {
  const { runMenuTranslationBatches } = await import("../src/lib/menuTranslationBatches.ts");
  const pending = new Map();
  const progress = [];
  const signal = new AbortController().signal;
  const translating = runMenuTranslationBatches(45, 20, signal, start => new Promise(resolve => {
    pending.set(start, resolve);
  }), update => progress.push(update));
  assert.deepEqual([...pending.keys()], [0, 20]);
  assert.deepEqual(progress, [{ completed: 0, total: 3 }]);
  pending.get(20)([20]);
  await Promise.resolve();
  assert.deepEqual([...pending.keys()], [0, 20, 40]);
  pending.get(40)([40]);
  pending.get(0)([0]);
  assert.deepEqual(await translating, [0, 20, 40]);
  assert.deepEqual(progress.map(x => x.completed), [0, 1, 2, 3]);
});

test("cancelling leaves partial batches unpublished and stops further work", async () => {
  const { runMenuTranslationBatches } = await import("../src/lib/menuTranslationBatches.ts");
  const pending = new Map();
  const progress = [];
  const controller = new AbortController();
  const translating = runMenuTranslationBatches(45, 20, controller.signal, start => new Promise(resolve => {
    pending.set(start, resolve);
  }), update => progress.push(update));
  controller.abort();
  pending.get(0)([0]);
  pending.get(20)([20]);
  await assert.rejects(translating, /cancelled/);
  assert.deepEqual([...pending.keys()], [0, 20]);
  assert.deepEqual(progress, [{ completed: 0, total: 3 }]);
});

