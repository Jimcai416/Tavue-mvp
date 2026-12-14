const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, imports, extra = {}) {
  const source = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, process, setTimeout, AbortController, ...extra,
    require(name) {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
  });
  return exports;
}

(async () => {
  const page = { base64: "ZmFrZQ==", mediaType: "image/jpeg" };
  const payload = { dishes: [] };
  const phases = [];
  const calls = [];
  let respond, parse;
  const response = new Promise(resolve => { respond = resolve; });
  const body = new Promise(resolve => { parse = resolve; });
  const api = load("src/lib/api.ts", {
    "./accountChannel": { testAccountChannel: false, productionAccountChannel: false },
    "@react-native-async-storage/async-storage": { getItem: async () => null },
    "react-native": { Platform: { OS: "web" } },
    "expo-file-system/legacy": {},
    "./identity": { getClientId: async () => "test-client" },
    "./accountAuth": {},
    "./history": {},
    "../config": { API_CLIENT_HEADER: "x-tavue-client" },
    "./photoPreview": {},
    "./compactScanCrops": { compactScanEnabled: false, compactScanCrops: async () => [] },
  }, { fetch(url, request) { calls.push(JSON.parse(request.body)); return response; } });

  const scanning = api.scanMenuPages([page], "English", "GBP", undefined, phase => phases.push(phase));
  await new Promise(setImmediate);
  assert.deepEqual(phases, ["request"], "show the network step while the response is still pending");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].images, [page]);
  respond({ ok: true, json: () => body });
  await new Promise(setImmediate);
  assert.deepEqual(phases, ["request", "finish"], "only show finishing after the server replies");
  parse(payload);
  assert.equal(await scanning, payload);

  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(api.scanMenuPages([page], "English", "GBP", cancelled.signal), { name: "AbortError" });
  assert.equal(calls.length, 1, "already-cancelled work must not upload");

  // Exercise the same native entry point as TestFlight, without uploading images.
  const stage = "https://15eb4220-dishlens-api.jimcai416.workers.dev";
  const photoBeta = "https://tavue-scan-copy-photo-beta.jimcai416.workers.dev";
  const prod = "https://dishlens-api.jimcai416.workers.dev";
  const photoLegacy = "https://tavue-gemini-preview.jimcai416.workers.dev";
  const mockScan = (replies, consent = false, accounts = false, token, crops = [{...page, pageIndex:0}]) => {
    const calls = [];
    const api = load("src/lib/api.ts", {
      "./accountChannel": { testAccountChannel: true, productionAccountChannel: false },
      "@react-native-async-storage/async-storage": { default: { getItem: async () => consent ? "accepted" : null } },
      "react-native": { Platform: { OS: "ios" } },
      "expo-file-system/legacy": {},
      "./identity": { getClientId: async () => "test-client" },
      "./accountAuth": { accountConfigured: true, currentAccountSession: async () => typeof token === "function" ? token() : token ? { access_token: token } : null },
      "./history": {},
      "../config": { API_CLIENT_HEADER: "x-tavue-client" },
      "./photoPreview": { photoPreviewOrigin: accounts ? "https://tavue-scan-account-photo-beta.jimcai416.workers.dev" : photoBeta, PHOTO_PROCESSING_CONSENT_KEY: "test" },
      "./compactScanCrops": { compactScanEnabled: true, compactScanCrops: async () => crops },
    }, { process: {env: {
      EXPO_PUBLIC_APP_ENV:"testflight-accounts", EXPO_PUBLIC_TAVUE_SCAN_TEXT_FIRST:"1",
      EXPO_PUBLIC_TAVUE_INTERNAL_SCAN_ORIGIN:stage,
      EXPO_PUBLIC_TAVUE_FAST_SCAN_ACCOUNTS: accounts ? "1" : "0",
    }}, setTimeout: fn => { fn(); return 0; }, setInterval: () => 0,
    fetch(url, request) {
      calls.push({url, body: JSON.parse(request.body), headers: request.headers});
      const reply = replies.shift();
      if (!reply) throw new Error("Unexpected additional scan call");
      if (typeof reply === "function") return reply();
      return new Response(JSON.stringify(reply.body), {status:reply.status});
    } });
    return {api,calls};
  };
  const budget = {status:429, body:{code:"staging_model_budget"}};
  const good = {status:200, body:{dishes:[{original_name:"Roast pumpkin"}]}};
  for (const consent of [false,true]) {
    const ctx = mockScan([budget,good],consent);
    const result = await ctx.api.scanMenuPages([page]);
    assert.equal(result.dishes[0].original_name, "Roast pumpkin");
    assert.deepEqual(ctx.calls.map(c=>c.url), consent ? [photoBeta+"/scan",photoLegacy+"/scan"] : [stage+"/scan",prod+"/scan"]);
    assert.equal(ctx.calls[0].body.scanResultMode, "compact-first-v1");
    assert.equal(ctx.calls[1].body.scanResultMode, undefined);
    assert.equal(ctx.calls[1].body.menuDetailCrops, undefined);
    assert.equal(ctx.calls[1].body.scanSessionId, ctx.calls[0].body.scanSessionId);
    assert.deepEqual(ctx.calls[1].body.images, ctx.calls[0].body.images);
    assert.deepEqual(ctx.calls[1].headers, ctx.calls[0].headers);
  }
  for (const code of ["burst_limit","daily_limit","unrecognized_429"]) {
    const ctx = mockScan([{status:429, body:{code}}]);
    await assert.rejects(ctx.api.scanMenuPages([page]), e=>e.code===code && /today's scan limit/.test(e.message)===(code==="daily_limit"));
    assert.equal(ctx.calls.length, 1, "do not escape an abuse limit");
  }
  const legacyBusy = mockScan([budget,{status:429,body:{code:"burst_limit"}}]);
  await assert.rejects(legacyBusy.api.scanMenuPages([page]),{code:"burst_limit"});
  assert.equal(legacyBusy.calls.length,2,"no retry loop after switching");
  const stopping = new AbortController();
  const stopBeforeLegacy = mockScan([() => { stopping.abort(); return new Response(JSON.stringify(budget.body),{status:429}); }]);
  await assert.rejects(stopBeforeLegacy.api.scanMenuPages([page],"English","GBP",stopping.signal),{name:"AbortError"});
  assert.equal(stopBeforeLegacy.calls.length,1);

  // A menu with bare prices produces no detail crops. It is still a
  // valid whole-image request with the existing authenticated contract.
  for (const consent of [true,false]) {
    const fast = mockScan([() => new Response(JSON.stringify(good.body),{headers:{
      "Server-Timing":"parse;dur=7280, reference;dur=45","X-Tavue-Scan-Mode":"compact-first-v1"
    }})],consent,true,"session",[]);
    const result = await fast.api.scanMenuPages([page]);
    const timing = fast.api.scanDiagnostics.get(result);
    assert.equal(timing[0],"compact-first-v1");
    assert.match(timing[1],/^Pages · 1 · Request/);
    assert.equal(timing[2],"Server parse · 7.3 s");
    assert.equal(fast.calls.length,1);
    assert.equal(fast.calls[0].body.scanResultMode,"compact-first-v1");
    assert.equal(fast.calls[0].body.menuDetailCrops,undefined);
    assert.equal(fast.calls[0].headers.Authorization,"Bearer session");
    assert.deepEqual(fast.calls[0].body.images,[page]);
    const multi = mockScan([good],consent,true,"session",[]);
    await multi.api.scanMenuPages([page,page]);
    assert.equal(multi.calls[0].body.images.length,2);
    assert.equal(multi.calls[0].headers.Authorization,"Bearer session");
    assert.equal(multi.calls[0].body.scanResultMode,"compact-first-v1");
    for (const [pages,token] of [[[page],undefined],[[page,page],undefined]]) {
      const normal = mockScan([good],consent,true,token,[]);
      await normal.api.scanMenuPages(pages);
      assert.equal(normal.calls[0].url,(consent ? photoLegacy : prod)+"/scan");
      assert.equal(normal.calls[0].headers.Authorization,undefined);
    }
  }
  let reads = 0;
  const recovered = mockScan([good],false,true,()=> {
    if (++reads === 1) throw new Error("session temporarily unavailable");
    return {access_token:"renewed"};
  },[]);
  await recovered.api.scanMenuPages([page]);
  assert.equal(recovered.calls.length,1);
  assert.equal(recovered.calls[0].headers.Authorization,"Bearer renewed");
  const guest = mockScan([good], true, true);
  await guest.api.scanMenuPages([page]);
  assert.deepEqual(guest.calls.map(c=>c.url), [photoLegacy+"/scan"]);
  assert.equal(guest.calls[0].headers.Authorization, undefined);
  const account = mockScan([budget,good], true, true, "mock.auth.token");
  await account.api.scanMenuPages([page]);
  assert.equal(account.calls[0].headers.Authorization, "Bearer mock.auth.token");
  assert.equal(account.calls[1].headers.Authorization, undefined);
  assert.equal(account.calls[1].url, photoLegacy+"/scan");
  const noConsent = mockScan([{status:401,body:{code:"fast_scan_sign_in"}},good], false, true, "expired.auth.token");
  await noConsent.api.scanMenuPages([page]);
  assert.equal(noConsent.calls[0].headers.Authorization, "Bearer expired.auth.token");
  assert.equal(noConsent.calls[1].headers.Authorization, undefined);
  assert.equal(noConsent.calls[1].url, prod+"/scan");

  const manipulations = [];
  const images = load("src/lib/imagePreprocessing.ts", {
    "expo-image-manipulator": {
      SaveFormat: { JPEG: "jpeg" },
      async manipulateAsync(uri, actions) {
        manipulations.push({ uri, actions });
        return { base64: page.base64, uri: "normalized" };
      },
    },
  });
  const prepared = await images.prepareMenuImage({ uri: "menu", width: 1200, height: 4000 });
  assert.equal(prepared.base64, page.base64);
  assert.equal(manipulations.length, 1, "avoid re-encoding a second unused image");
  assert.equal(JSON.stringify(manipulations[0].actions), JSON.stringify([{ resize: { width: 540, height: 1800 } }]), "do not crop away menu rows");

  console.log("Scan transport reports observed phases, honours cancellation and encodes tall menus once.");
})().catch(error => { console.error(error); process.exitCode = 1; });
