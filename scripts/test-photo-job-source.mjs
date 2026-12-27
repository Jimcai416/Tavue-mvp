// Run from the repository with Node 22.13+:
// node --disable-warning=ExperimentalWarning scripts/test-photo-job-source.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import vm from "node:vm";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const api = source("src/lib/api.ts");
const body = api.slice(api.indexOf("async function requestScan("), api.indexOf("\nasync function processQueuedJob"));
const photoPreview = source("src/lib/photoPreview.ts")
  .replace(/^import .*;\n/gm, "")
  .replace(/^export /gm, "");
const provider = source("src/components/GeneratedDishPhoto.tsx");
assert.ok(body.startsWith("async function requestScan("));
for (const connection of [
  "getPhotoJobStatus(id, controller.signal, source)",
  "previewImageUrl(assets[index], photoSource)",
  "prioritizeDishPhoto(status.id, index, status.source)",
]) assert.ok(provider.includes(connection), connection);

const old = "https://tavue-gemini-preview.jimcai416.workers.dev";
const configured = "https://tavue-fast-scan-photos.jimcai416.workers.dev";
const plain = "https://scan-only.invalid";
const fastOnly = "https://fast-without-photos.invalid";
const id = "b".repeat(64);
const asset = "00000000-0000-4000-a000-000000000001";
const dishNames = ["Pumpkin / Coffee / Almond oil", "AFFOGATO"];
const dishes = dishNames.map(original_name => ({original_name}));
const requests = [];
let optIn = true;
let fastFails = false;
let authToken = "mock-fast-token";
let producingOrigin;
const sandbox = {
  process: {env: {EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW: configured}},
  API_URL: plain, INTERNAL_SCAN_ORIGIN: fastOnly, TEXT_FIRST_PHOTO_PREVIEW: configured,
  PRODUCTION_SCAN_READY: true, FAST_SCAN_ACCOUNTS: true, TEXT_FIRST_SCAN: true,
  compactScanEnabled: true, accountConfigured: true, productionAccountChannel: true,
  API_CLIENT_HEADER: "x-tavue-client",
  AsyncStorage: {getItem: async () => optIn ? "accepted" : null},
  currentAccountSession: async () => authToken ? {access_token: authToken} : null,
  getClientId: async () => "client-for-photo-source-test",
  throwIfScanAborted: () => {},
  fetch: async (url, opts) => {
    const u = new URL(url);
    requests.push({url, auth: opts.headers?.Authorization, body: opts.body && JSON.parse(opts.body)});
    if (u.pathname === "/scan") {
      if (fastFails && u.origin === configured) {
        return Response.json({code:"fast_scan_auth_unavailable"}, {status:503});
      }
      producingOrigin = u.origin;
      return Response.json({dishes, photo_job:{id, images:[null,null], pending:2, unavailable:0, source:"https://untrusted.invalid"}});
    }
    if (u.pathname === "/photo-jobs/" + id) {
      return u.origin === producingOrigin
        ? Response.json({images:[asset, asset], pending:0, unavailable:0, states:["ready","ready"]})
        : Response.json({code:"photo_job_not_found"}, {status:404});
    }
    if (u.pathname === "/photo-jobs/" + id + "/priority/0") {
      assert.equal(u.origin, producingOrigin);
      assert.equal(opts.headers["x-tavue-client"], "client-for-photo-source-test");
      return Response.json({ok:true});
    }
    throw Error("Unexpected request " + url);
  },
};
const {requestScan, getPhotoJobStatus, previewImageUrl, prioritizeDishPhoto} = vm.runInNewContext(
  stripTypeScriptTypes(photoPreview + "\n" + body) +
  "\n({requestScan, getPhotoJobStatus, previewImageUrl, prioritizeDishPhoto})",
  sandbox,
);
const signal = new AbortController().signal;
const pages = [{base64:"synthetic", mediaType:"image/png"}];
const args = [pages, "English", "GBP", "scan-synthetic1", signal, undefined];

async function checkScan({name, crops, scans, expectedSource, origin, authenticated}) {
  const first = requests.length;
  const result = await requestScan(...args, crops);
  assert.deepEqual(result.dishes.map(d => d.original_name), dishNames);
  const used = requests.slice(first);
  assert.deepEqual(used.map(x => x.url), scans.map(x => x + "/scan"));
  assert.equal(used[0].auth, authenticated ? "Bearer mock-fast-token" : undefined);
  assert.equal(used[0].body.scanResultMode, authenticated ? "compact-first-v1" : undefined);
  if (scans.length > 1) {
    assert.equal(used[1].auth, undefined, "do not forward the token to the ordinary route");
    assert.equal(used[1].body.scanResultMode, undefined);
  }
  if (!expectedSource) {
    assert.equal(result.photo_job, undefined);
  } else {
    const saved = JSON.parse(JSON.stringify(result));
    assert.equal(saved.photo_job.source, expectedSource, "record a trusted source for saved scans");
    const ready = await getPhotoJobStatus(id, signal, saved.photo_job.source);
    assert.equal(ready?.images[0], asset);
    assert.equal(previewImageUrl(asset, saved.photo_job.source), origin + "/dish-photos/" + asset);
    await prioritizeDishPhoto(id, 0, saved.photo_job.source);
    assert.equal(requests.at(-1).url, origin + "/photo-jobs/" + id + "/priority/0");
  }
  console.log("PASS " + name);
}
await checkScan({name:"ordinary scan follows legacy photo queue", crops:[], scans:[old], expectedSource:"legacy", origin:old});
await checkScan({name:"qualified Fast Scan keeps compact mode and configured queue", crops:[{}], scans:[configured], expectedSource:"configured", origin:configured, authenticated:true});
fastFails = true;
await checkScan({name:"Fast Scan fallback records the successful ordinary photo route", crops:[{}], scans:[configured, old], expectedSource:"legacy", origin:old, authenticated:true});
fastFails = false;
authToken = null;
await checkScan({name:"guest scan without a Fast Scan token stays ordinary", crops:[{}], scans:[old], expectedSource:"legacy", origin:old});
optIn = false;
await checkScan({name:"no photo consent drops an unexpected job", crops:[], scans:[plain]});
assert.equal(previewImageUrl(asset), configured + "/dish-photos/" + asset, "older saved jobs keep their previous default");
assert.equal(previewImageUrl(asset, "https://untrusted.invalid"), configured + "/dish-photos/" + asset, "never accept an arbitrary origin");
assert.equal(previewImageUrl("bad-id", "legacy"), undefined);
assert.equal(await getPhotoJobStatus("bad-id", signal, "legacy"), null);
console.log("PASS saved-job default, fixed origins and identifier checks");
