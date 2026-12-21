import {test} from "node:test";
import assert from "node:assert/strict";
import { authenticateFastScan, digest } from "../worker/src/scan-account-auth.mjs";
import accountStage from "../worker/src/scan-account-stage-entry.mjs";
const ownerEmail = "owner@example.test";
const owner = { id: "93af5d44-826d-49be-878a-6fba2377552c", role: "authenticated", email_confirmed_at: "2026-12-10T00:00:00Z", email: ownerEmail };
const tester = { ...owner, id: "247d815f-3d05-42cf-af86-2849287bd9d6", email: "tester@example.test" };
const auth = "Bearer synthetic.verified.token";
const env = {
  SCAN_SUPABASE_ORIGIN:"https://jwrrtjunuhnmignqyevd.supabase.co", SCAN_SUPABASE_KEY:"sb_publishable_synthetic",
  SCAN_OWNER_EMAIL_SHA256: await digest(ownerEmail), ANTHROPIC_API_KEY:"test-not-a-key",
};
test("without grants only the verified owner is unlimited; quota identity does not depend on email casing or device", async () => {
  const validate = user => async (url, request) => {
    assert.equal(url, env.SCAN_SUPABASE_ORIGIN + "/auth/v1/user");
    assert.equal(request.headers.authorization, auth);
    assert.equal(request.redirect, "manual");
    return Response.json(user);
  };
  const [a,b,c] = await Promise.all([
    authenticateFastScan(auth, env, validate(owner)),
    authenticateFastScan(auth, env, validate(tester)),
    authenticateFastScan(auth, env, validate({...owner,email:ownerEmail.toUpperCase()})),
  ]);
  assert.equal(a.owner, true);
  assert.equal(b.owner, false);
  assert.match(a.subject, /^[0-9a-f]{64}$/);
  assert.notEqual(a.subject, b.subject);
  assert.deepEqual(a,c);
  assert.equal((await authenticateFastScan(auth, env, validate({...owner,email_confirmed_at:null}))).status,401);
  assert.equal((await authenticateFastScan(auth, env, validate({...owner,is_anonymous:true}))).status,401);
  assert.equal((await authenticateFastScan(auth, {...env,SCAN_SUPABASE_ORIGIN:"https://not-our-project.invalid"}, validate(owner))).status,503);
});
test("live entry contract meters regular testers, never repeats an admitted request, and exempts verified unlimited accounts", async () => {
  const realFetch = globalThis.fetch;
  let user = tester, admission = "granted", quotaCalls = 0, modelCalls = 0;
  const model = {stop_reason:"end_turn",content:[{type:"text",text:JSON.stringify({
    l:"English",c:"GBP",s:[{o:"Mains",t:"Mains",r:[{o:"Pumpkin",t:"Pumpkin",p:"£12",a:[],f:[],d:[],n:"Roast pumpkin and beans",m:""}]}]
  })}]};
  const state = { async reserveForScan(id) { assert.match(id,/^scan-/); quotaCalls++; return admission; }, async get(){return null}, async put(){}, async getAllowance(){return {unlimited:false,dailyLimit:3,remaining:2,resetAt:"2026-12-11T00:00:00.000Z"}} };
  const runtime = {...env,SCAN_ACCOUNT_STATE:{getByName(subject){assert.match(subject,/^[0-9a-f]{64}$/);return state;}},SCAN_ACCOUNT_RATE:{limit:async()=>({success:true})}};
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith("/auth/v1/user")) return Response.json(user);
    assert.equal(new URL(url).hostname,"api.anthropic.com");
    assert.equal(opts.headers.authorization,undefined);
    modelCalls++;
    return Response.json(model);
  };
  const scan = (token = auth) => accountStage.fetch(new Request("https://test.invalid/scan",{method:"POST",
    headers:token?{authorization:token}:{}, body:JSON.stringify({images:[{base64:"YmVhbnM=",mediaType:"image/jpeg"}],
      scanSessionId:"scan-synthetic-aa01",menuDietaryVersion:1,scanResultMode:"compact-first-v1"})}),runtime);
  const allowance = (token = auth) => accountStage.fetch(new Request("https://test.invalid/fast-scan/allowance", {
    headers: token ? {authorization:token} : {}
  }),runtime);
  try {
    assert.equal((await allowance(null)).status,401);
    const normal = await allowance();
    assert.equal(normal.headers.get("cache-control"),"no-store");
    assert.deepEqual(await normal.json(), {unlimited:false,dailyLimit:3,remaining:2,resetAt:"2026-12-11T00:00:00.000Z"});
    assert.equal(quotaCalls,0);
    assert.equal((await scan(null)).status,401);
    assert.equal(modelCalls,0);
    admission="quota";
    let r=await scan();
    assert.equal(r.status,429); assert.equal((await r.json()).code,"staging_model_budget");
    admission="already_reserved";
    r=await scan(); assert.equal(r.status,409);
    assert.equal(modelCalls,0); assert.equal(quotaCalls,2);
    runtime.SCAN_UNLIMITED_EMAIL_SHA256S = [await digest("friend@example.test"), await digest(tester.email)].join(", ");
    const friend = await authenticateFastScan(auth, runtime, async () => Response.json(tester));
    assert.equal(friend.owner, false);
    assert.equal(friend.unlimited, true);
    assert.equal((await allowance().then(r => r.json())).unlimited, true);
    admission="quota";
    assert.equal((await scan()).status,200);
    assert.equal(quotaCalls,2);
    delete runtime.SCAN_UNLIMITED_EMAIL_SHA256S;
    user=owner;
    assert.deepEqual(await (await allowance()).json(),{unlimited:true,dailyLimit:null,remaining:null,resetAt:null});
    r=await scan(); assert.equal(r.status,200);
    assert.equal(quotaCalls,2); assert.equal(modelCalls,2);
  } finally { globalThis.fetch = realFetch; }
});

test("authentication fails closed on redirected or unavailable identity responses", async () => {
  for (const status of [301, 302, 307, 308, 500, 503]) {
    let calls = 0;
    const result = await authenticateFastScan(auth, env, async (url, opts) => {
      calls++;
      assert.equal(url, env.SCAN_SUPABASE_ORIGIN + "/auth/v1/user");
      assert.equal(opts.redirect, "manual");
      return new Response(null, { status, headers: { location: "https://never-follow.example.test" } });
    });
    assert.deepEqual(result, { code: "fast_scan_auth_unavailable", status: 503 });
    assert.equal(calls, 1);
  }
});
