import assert from "node:assert/strict";
import worker from "../worker/src/index.js";

const job = "scan-synthetic0001";
const client = "syntheticclient01";
const rows = Array.from({ length: 20 }, (_, index) => ({
  original_name: index === 15 ? "Extra mustard for Steak" : `Menu row ${index + 1}`,
  translated_name: `译文 ${index + 1}`,
  original_category: index < 15 ? "Main dishes" : "Sides",
  category: index < 15 ? "主菜" : "配菜",
  price: index === 15 ? "+ £1.50" : `£${index + 3}.00`,
  converted_price: index === 15 ? "+ £1.50" : `£${index + 3}.00`,
  description: "Synthetic fixture",
  ingredients: [],
  flags: [],
  image_query: `synthetic dish ${index + 1}`,
}));
const menu = { menu_language: "English", currency: "GBP", dishes: rows };
const values = new Map();
let parses = 0;
let rejectCompact = false;
let cropProviderCalls = 0;
let photoCalls = 0;
let allowPhotos;
const blockedPhotos = new Promise(resolve => { allowPhotos = resolve; });
globalThis.fetch = async (url, request) => {
  if (url.endsWith("/v1/messages")) {
    parses++;
    const body = JSON.parse(request.body);
    if (body.output_config) {
      assert.equal(body.output_config.format.type, "json_schema");
      const content = body.messages[0].content;
      assert.equal(content[0].type, "image", "compact first call retains original image");
      if (content.length > 2) {
        cropProviderCalls++;
        assert.equal(content[1].type, "text");
        assert.match(content[1].text, /crop from full menu page 1/);
        assert.equal(content[2].type, "image");
        assert.match(body.system,/not an extra menu page/);
      }
      const compact = { l: "English", c: "GBP", s: [{
        o: "Lunch", t: "午餐", r: rows.map((dish, index) => ({
          o: dish.original_name, t: dish.translated_name, p: dish.price,
          a: index === 0 ? [{o:"Pepper sauce",t:"黑椒汁",p:"+£1.50"}] : [], f: [], d: [],
          n: index === 0 ? "Served with salad" : "",
        })),
      }] };
      return Response.json({
        stop_reason: rejectCompact ? "max_tokens" : "end_turn",
        usage: { output_tokens: 97 },
        content: [{ type: "text", text: JSON.stringify(compact) }],
      });
    }
    const stagePrompt = body.system.includes('"menu_addons"');
    const report = stagePrompt ? { ...menu, dishes: menu.dishes.map((dish, index) => index === 0 ? {
      ...dish, menu_addons: [{ original_name: "Pepper sauce", translated_name: "黑椒汁", price: "+£1.50" }],
    } : dish) } : menu;
    return Response.json({ content: [{ type: "text", text: JSON.stringify(report) }] });
  }
  assert.match(url, /search.brave.com/);
  const query = new URL(url).searchParams.get("q");
  const index = /synthetic dish (\d+)/.exec(query)[1];
  photoCalls++;
  await blockedPhotos;
  return Response.json({ results: [{ url: "https://example.org", properties: { url: `https://example.org/food/${index}.jpg` } }] });
};
const env = {
  SCAN_TEXT_FIRST: "true",
  REQUIRE_CLIENT_ID: "true",
  ANTHROPIC_API_KEY: "mock",
  BRAVE_API_KEY: "mock",
  SCAN_LIMITS: {
    get: async key => values.get(key),
    put: async (key, value) => values.set(key, value),
  },
  SCAN_BURST_LIMITER: { limit: async () => ({ success: true }) },
};
const make = (path, data, id = client) => new Request(`https://staging.invalid${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-tavue-client": id },
  body: JSON.stringify(data),
});
const scan = {
  images: [{ base64: "bW9jaw==", mediaType: "image/jpeg" }],
  targetLanguage: "Chinese (Simplified)",
  targetCurrency: "GBP",
  scanSessionId: job,
  menuDietaryVersion: 1,
  scanResultMode: "text-first-v1",
};

const response = await worker.fetch(make("/scan", scan), env);
assert.equal(response.status, 200);
assert.match(response.headers.get("Server-Timing"), /parse;dur=\d+, reference;dur=\d+, recovery;dur=\d+/);
const actual = await response.json();
assert.equal(parses, 1);
assert.equal(photoCalls, 0, "the scan returns while all artificial image requests are blocked");
assert.deepEqual(actual.dishes.map(({ original_name, original_category, price, translated_name }) => (
  { original_name, original_category, price, translated_name }
)), rows.map(({ original_name, original_category, price, translated_name }) => (
  { original_name, original_category, price, translated_name }
)));
assert.ok(actual.dishes.every(d => d.image_url === null));
const replay = await worker.fetch(make("/scan", scan), env);
assert.equal(replay.headers.get("X-Tavue-Scan-Resume"), "hit");
assert.deepEqual(await replay.json(), actual);

const other = await worker.fetch(make("/scan", scan, "differentclient1"), env);
assert.equal(other.headers.get("X-Tavue-Scan-Resume"), null, "another client cannot hit the first client’s cached scan");
assert.equal(parses, 2);
assert.equal(photoCalls, 0);
assert.equal((await worker.fetch(make("/scan-reference-photos", { job }), env)).status, 404);
allowPhotos();
const legacy = await (await worker.fetch(make("/scan", scan), { ...env, SCAN_TEXT_FIRST: "false" })).json();
assert.equal(legacy.dishes.length, 20);
assert.equal(legacy.dishes[0].image_url, "https://example.org/food/1.jpg");
assert.equal(photoCalls, 20, "legacy image lookup is unchanged and is off only in opt-in scans");
assert.equal((await worker.fetch(make("/scan-reference-photos", { job }), { ...env, SCAN_TEXT_FIRST: "false" })).status, 404);
console.log("Text first returns all canonical rows and prices before blocked photo requests; separate same-client recovery, ordering and legacy behavior pass.");

const stage = (await import("../worker/src/scan-text-first-stage-entry.mjs")).default;
let permitted = false;
let burstOK = true;
let attempts = 0;
const state = { ...env.SCAN_LIMITS, reserve: async () => { attempts++; return permitted; } };
const stageEnv = {
  ANTHROPIC_API_KEY: "mock",
  SCAN_STAGE_STATE: { getByName: () => state },
  SCAN_STAGE_RATE: { limit: async () => {
    if (!burstOK) throw Error("rate limiter unavailable");
    return { success: true };
  } },
  get FEEDBACK() { throw Error("must never access production feedback"); },
  get ANALYTICS() { throw Error("must never access production analytics"); },
  get BRAVE_API_KEY() { throw Error("must never access production Brave"); },
  get GOOGLE_CSE_KEY() { throw Error("must never access production Google"); },
};
const newScan = { ...scan, scanSessionId: "scan-synthetic0002" };
const parsesBeforeStage = parses;
assert.equal((await stage.fetch(make("/scan", newScan), {})).status, 503);
assert.equal((await stage.fetch(make("/scan-reference-photos", { job }), stageEnv)).status, 404);
assert.equal((await stage.fetch(make("/scan", { ...newScan, scanResultMode: undefined }), stageEnv)).status, 400);
assert.equal(attempts, 0, "invalid stage requests do not reserve model calls");
const denied = await stage.fetch(make("/scan", newScan), stageEnv);
assert.equal(denied.status, 429);
assert.equal((await denied.json()).code, "staging_model_budget");
assert.equal(attempts, 1);
assert.equal(parses, parsesBeforeStage, "exhausted budget cannot trigger the provider");
permitted = true;
const success = await stage.fetch(make("/scan", newScan), stageEnv);
assert.equal(success.status, 200);
assert.equal(attempts, 2);
assert.equal(parses, parsesBeforeStage + 1);
const stageMenu = await success.json();
assert.equal(stageMenu.dishes.length, 20);
assert.equal(stageMenu.dishes[0].price, rows[0].price);
assert.equal(stageMenu.dishes[0].menu_addons[0].price, "+£1.50");
assert.match(stageMenu.dishes[0].description, /黑椒汁 · \+£1\.50/);
permitted = false;
assert.equal((await stage.fetch(make("/scan", newScan), stageEnv)).headers.get("X-Tavue-Scan-Resume"), "hit");
assert.equal(attempts, 2, "stage can resume after allowance is exhausted without calling model");
burstOK = false;
assert.equal((await stage.fetch(make("/scan", { ...newScan, scanSessionId: "scan-synthetic0003" }), stageEnv)).status, 429);
assert.equal(attempts, 2, "rate limiter fails closed");
console.log("Isolated stage requires its bindings and mode, denies photos, meters provider calls, recovers cached text, and fails closed on rate limiter errors.");

permitted = true;
burstOK = true;
const compactScan = { ...newScan, scanResultMode: "compact-first-v1" };
const compactResponse = await stage.fetch(make("/scan", compactScan), stageEnv);
const compact = await compactResponse.json();
assert.equal(compactResponse.headers.get("X-Tavue-Scan-Mode"), "compact-first-v1");
assert.equal(compactResponse.headers.get("X-Tavue-Model-Output-Tokens"), "97");
assert.equal(compact.details_pending, true);
assert.equal(compact.dishes.length, 20);
assert.equal(compact.dishes[0].price, rows[0].price);
assert.equal(compact.dishes[0].menu_addons[0].price, "+£1.50");
assert.equal(compact.dishes[0].printed_note, "Served with salad");
assert.ok(compact.dishes.every(dish => dish.description === "" && dish.worth_it === null && !dish.ingredients.length));
assert.equal(attempts, 3, "compact makes one metered model call");
const cachedCompact = await stage.fetch(make("/scan", compactScan), stageEnv);
assert.equal(cachedCompact.headers.get("X-Tavue-Scan-Resume"), "hit");
assert.equal(cachedCompact.headers.get("X-Tavue-Scan-Mode"), "compact-first-v1");
assert.deepEqual(await cachedCompact.json(), compact);
assert.equal(attempts, 3);
rejectCompact = true;
const fallback = await stage.fetch(make("/scan", { ...compactScan, scanSessionId: "scan-synthetic0004" }), stageEnv);
assert.equal(fallback.headers.get("X-Tavue-Scan-Mode"), "compact-fallback");
assert.equal((await fallback.json()).details_pending, undefined);
assert.equal(attempts, 5, "one metered retry uses original full vision");
console.log("Compact scanner uses constrained full images, expands exact rows, defers optional detail, isolates cache mode, and labels fallback.");

const crops = [{pageIndex:0,base64:"Y3JvcA==",mediaType:"image/jpeg"}];
rejectCompact = false;
const scanWithCrops = { ...compactScan, menuDetailCrops: crops };
const invalidCrops = await stage.fetch(make("/scan", { ...scanWithCrops, menuDetailCrops: [{...crops[0],pageIndex:1}] }), stageEnv);
assert.equal(invalidCrops.status, 400);
assert.equal((await invalidCrops.json()).code, "invalid_verification_crops");
assert.equal(attempts, 5);
const croppedResponse = await stage.fetch(make("/scan", scanWithCrops), stageEnv);
assert.equal(croppedResponse.headers.get("X-Tavue-Scan-Mode"), "compact-first-crops-v1");
assert.equal((await croppedResponse.json()).page_count, 1);
assert.equal(attempts, 6, "marked crops add no model call and have separate recovery");
assert.equal(cropProviderCalls, 1);
const cachedCrop = await stage.fetch(make("/scan", scanWithCrops), stageEnv);
assert.equal(cachedCrop.headers.get("X-Tavue-Scan-Resume"), "hit");
assert.equal(cachedCrop.headers.get("X-Tavue-Scan-Mode"), "compact-first-crops-v1");
assert.equal(attempts, 6);
console.log("Verification crops are validated and sent after the full image in one charge; not counted as additional pages or shared with cache of non-cropped scans.");
