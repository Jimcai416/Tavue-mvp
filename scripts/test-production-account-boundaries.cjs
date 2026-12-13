const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
const staging = "https://jwrrtjunuhnmignqyevd.supabase.co";
const prod = "https://rmklwaxofmdtwdxbfcht.supabase.co";
const scan = "https://tavue-fast-scan.jimcai416.workers.dev";
const photos = "https://tavue-fast-scan-photos.jimcai416.workers.dev";
const byPrefix = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("EXPO_PUBLIC_")));
const flags = Object.fromEntries(["EMAIL_AUTH","NATIVE_GOOGLE","CLOUD_PROFILE","FAST_SCAN_ACCOUNTS","FAST_SCAN_ALLOWANCE_UI","SCAN_TEXT_FIRST","COMPACT_SCAN"]
  .map(k => ["EXPO_PUBLIC_TAVUE_" + k,"1"]));
const candidate = {...byPrefix,...flags,EXPO_PUBLIC_APP_ENV:"production-accounts",TAVUE_INTERNAL_VERSION:"1.3.1",
  EXPO_PUBLIC_TAVUE_SUPABASE_URL:prod,EXPO_PUBLIC_TAVUE_PRODUCTION_SUPABASE_URL:prod,
  EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_test_only",
  EXPO_PUBLIC_TAVUE_INTERNAL_SCAN_ORIGIN:scan,EXPO_PUBLIC_TAVUE_FAST_SCAN_ALLOWANCE_ORIGIN:scan,
  EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW:photos};
function works(delta) {
  return spawnSync(process.execPath,["-e","require('./app.config.js')"],{cwd:path.resolve(__dirname,".."),env:{...candidate,...delta}}).status===0;
}
assert.equal(works({}),true,"an isolated config is accepted");
assert.equal(works({TAVUE_INTERNAL_VERSION:"2.0.0"}),false);
const muffin = {TAVUE_INTERNAL_VERSION:"2.0.0",TAVUE_MUFFIN_BETA:"1"};
assert.equal(works(muffin),true);
assert.equal(works({...muffin,EXPO_PUBLIC_TAVUE_SUPABASE_URL:staging}),false);
assert.equal(works({...muffin,EXPO_PUBLIC_TAVUE_BRANDED_SHARE:"1"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_MENU_TRANSLATION_ORIGIN:"https://tavue-menu-translation-staging.jimcai416.workers.dev"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_SUPABASE_URL:staging,EXPO_PUBLIC_TAVUE_PRODUCTION_SUPABASE_URL:staging}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_SUPABASE_URL:"https://abcdefghijklmnopqrstXsupabase.co"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_INTERNAL_SCAN_ORIGIN:"https://a05a4edb-dishlens-api.jimcai416.workers.dev"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW:"https://tavue-scan-account-photo-beta.jimcai416.workers.dev"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_CITY_RECOMMENDATIONS:"1"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_BRANDED_SHARE:"1"}),false);
assert.equal(works({EXPO_PUBLIC_TAVUE_CLOUD_PROFILE:"0"}),false);
const source = fs.readFileSync(path.join(__dirname,"../src/lib/accountChannel.ts"),"utf8");
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const run = env => {const out={}; new Function("exports","process",js)(out,{env}); return out;};
assert.equal(run(candidate).productionAccountChannel,true);
assert.equal(run({...candidate,EXPO_PUBLIC_TAVUE_SUPABASE_URL:staging}).productionAccountChannel,false);
assert.equal(run({...candidate,EXPO_PUBLIC_APP_ENV:"testflight-accounts"}).testAccountChannel,false);
assert.equal(run({...candidate,EXPO_PUBLIC_APP_ENV:"testflight-accounts",EXPO_PUBLIC_TAVUE_SUPABASE_URL:staging}).testAccountChannel,true);
console.log("PASS: official build rejects beta auth and scan endpoints, missing release settings and all 2.0 flags.");

assert.equal(run(candidate).nativeGoogleAccountEnabled,true);
assert.equal(run({...candidate,EXPO_PUBLIC_TAVUE_NATIVE_GOOGLE:"0"}).nativeGoogleAccountEnabled,false);
assert.equal(run({...candidate,EXPO_PUBLIC_TAVUE_SUPABASE_URL:staging}).nativeGoogleAccountEnabled,false);
assert.equal(run({...candidate,EXPO_PUBLIC_APP_ENV:"testflight-accounts",EXPO_PUBLIC_TAVUE_SUPABASE_URL:staging}).nativeGoogleAccountEnabled,true);
assert.match(fs.readFileSync(path.join(__dirname,"../src/lib/accountAuth.ts"),"utf8"),/Platform\.OS === "ios" && nativeGoogleAccountEnabled/);
