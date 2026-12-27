import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { digest } from "../scan-account-auth.mjs";
import worker, { notifyPending } from "./index.mjs";

const configPath = fileURLToPath(new URL("../../wrangler.photo-review.jsonc", import.meta.url));
const require = createRequire(import.meta.url);
const { getPlatformProxy } = require(process.env.TAVUE_WRANGLER_MODULE || "wrangler");
const proxy = await getPlatformProxy({ configPath, persist: false, experimental: { remoteBindings: false } });
try {
  for (const name of ["0001_contributions","0002_review_login","0003_account_photo_rewards"]) {
    const sql = await readFile(new URL("./migrations/"+name+".sql", import.meta.url), "utf8");
    for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) {
      await proxy.env.REVIEW_DB.prepare(statement).run();
    }
  }
  const password = crypto.randomUUID() + crypto.randomUUID();
  const token = crypto.randomUUID() + crypto.randomUUID();
  const dashboard = "https://review.example.test";
  const env = {
    ...proxy.env, REVIEW_PASSWORD: password, REVIEW_INTAKE_TOKEN: token,
    REVIEW_FROM: "alerts@example.test", REVIEW_TO: "owner@example.test", REVIEW_URL: dashboard + "/review",
  };
  const admin = "Basic " + Buffer.from("reviewer:" + password).toString("base64");
  const call = (p, init = {}, bindings = env) => worker.fetch(new Request(dashboard+p, init), bindings);
  const auth = { authorization: admin };
  const cloudEnv = { ...env, REVIEW_AUTH_MODE: "access", REVIEW_OWNER_EMAIL: "owner@example.test" };
  const cloudReq = () => new Request(dashboard + "/review", { headers: { ...auth, "cf-access-authenticated-user-email": "owner@example.test" } });
  assert.equal((await worker.fetch(cloudReq(), cloudEnv)).status, 404, "no Access context fails closed");
  assert.equal((await worker.fetch(cloudReq(), cloudEnv, { access: { getIdentity: async () => ({ email: "other@example.test" }) } })).status, 404);
  assert.equal((await worker.fetch(cloudReq(), cloudEnv, { access: { getIdentity: async () => ({ email: "owner@example.test" }) } })).status, 200);

  const intake = { authorization: "Bearer " + token, "content-type": "application/json" };
  const jpeg = Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,1,0,0,1,0,1,0,0,255,217]);
  const postPhoto = (id,dish, extra = {}, env2 = env, requestHeaders = intake) => call("/internal/photos", {
    method:"POST", headers:requestHeaders, body:JSON.stringify({
      id, dish, restaurant:"Fixture Restaurant", imageBase64:jpeg.toString("base64"), consented:true, ...extra,
    }),
  },env2);
  const first=crypto.randomUUID(), second=crypto.randomUUID(), third=crypto.randomUUID();
  assert.equal((await call("/review")).status,401);
  assert.equal((await call("/review", { headers:auth }, { ...env, REVIEW_PASSWORD:undefined })).status,404);
  assert.equal((await call("/review/photo/"+first)).status,401);
  assert.equal((await postPhoto(first,"Private burrata")).status,404,"intake is off by default");
  env.REVIEW_INTAKE_ENABLED="true";
  assert.equal((await postPhoto(first,"Private burrata",{consented:false})).status,400);
  assert.equal((await postPhoto(first,"Private burrata",{},env,{"content-type":"application/json"})).status,404);
  assert.equal((await postPhoto(first,"Private burrata",{imageBase64:"dGV4dA=="})).status,415);
  assert.equal((await postPhoto(first,"Private burrata")).status,201);
  assert.equal((await postPhoto(first,"Replacement")).status,200);
  assert.equal((await postPhoto(second,"<script>focaccia</script>")).status,201);
  let page=await call("/review",{headers:auth});
  assert.equal(page.status,200);
  assert.equal(page.headers.get("cache-control"),"private, no-store");
  const html=await page.text();
  assert.match(html,/Private burrata/);
  assert.match(html,/&lt;script&gt;focaccia&lt;\/script&gt;/);
  assert.doesNotMatch(html,/Replacement|<script>/);
  assert.equal((await call("/review/style.css",{headers:auth})).status,200);
  let photo=await call("/review/photo/"+first,{headers:auth});
  assert.equal(photo.headers.get("content-type"),"image/jpeg");
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()),jpeg);

  const review = (id,decision,origin=dashboard) => call("/review/decision/"+id, {
    method:"POST", headers:{...auth,origin,accept:"application/json","content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({decision,note:"Checked against fixture"}),
  });
  assert.equal((await review(first,"approved","https://wrong.example.test")).status,403);
  assert.equal((await review(first,"approved")).status,200);
  assert.equal((await review(first,"rejected")).status,409);
  assert.match(await (await call("/review?status=approved",{headers:auth})).text(),/Private burrata/);
  assert.doesNotMatch(await (await call("/review",{headers:auth})).text(),/Private burrata/);
  assert.equal((await call("/review/photo/"+first)).status,401,"approval does not publish a photo");
  assert.deepEqual(await notifyPending(env),{configured:false});
  const sent=[];
  env.REVIEW_EMAIL={send:async msg => { sent.push(msg); }};
  const delivery=await Promise.all([notifyPending(env),notifyPending(env)]);
  assert.equal(delivery.reduce((n,x)=>n+x.sent,0),1);
  assert.equal(sent.length,1);
  assert.match(sent[0].subject,/1 new photo/);
  assert.match(sent[0].text,/https:\/\/review\.example\.test\/review/);
  assert.doesNotMatch(JSON.stringify(sent[0]),/burrata|focaccia|Fixture Restaurant/);
  assert.deepEqual(await notifyPending(env),{configured:true,sent:0});
  assert.equal((await postPhoto(third,"House salad")).status,201);
  const sender=env.REVIEW_EMAIL;
  env.REVIEW_EMAIL={send:async()=>{throw Error("temporary transport failure");}};
  await assert.rejects(notifyPending(env),/temporary transport failure/);
  env.REVIEW_EMAIL=sender;
  assert.deepEqual(await notifyPending(env),{configured:true,sent:1});
  assert.equal((await review(second,"rejected")).status,200);
  assert.match(await (await call("/review?status=rejected",{headers:auth})).text(),/focaccia/);
  const loginMail=[];
  const emailEnv={...env, REVIEW_AUTH_MODE:"email", REVIEW_AUTH_SECRET:"a".repeat(64),
    REVIEW_EMAIL:{send:async msg=>{loginMail.push(msg);}}};
  const mailCall=(p,init)=>call(p,init,emailEnv);
  const sign=(path,form,cookie="",origin=dashboard)=>mailCall("/review/"+path,{
    method:"POST", headers:{origin,cookie,"content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams(form),
  });
  const getCookie=(response,key)=>response.headers.getSetCookie().find(s=>s.startsWith(key+"="))?.split(";")[0];
  const begin=()=>sign("login/send",{email:emailEnv.REVIEW_TO});
  const getCode=()=>loginMail.at(-1).text.match(/\b[0-9]{8}\b/)[0];
  const resetRate=()=>emailEnv.REVIEW_DB.prepare("UPDATE review_challenges SET created_at = 0").run();
  const wrongCode=code=>code==="12345678" ? "12345679" : "12345678";
  assert.equal((await mailCall("/review")).status,303);
  assert.equal((await mailCall("/review/photo/"+first,{headers:auth})).status,404);
  assert.equal((await mailCall("/review/style.css")).status,200);
  assert.equal((await call("/review/login",{}, {...emailEnv, REVIEW_AUTH_SECRET:undefined})).status,404);
  assert.equal((await sign("login/send",{email:emailEnv.REVIEW_TO},"","https://wrong.test")).status,403);
  assert.equal((await sign("login/send",{email:"stranger@example.test"})).status,303);
  assert.equal(loginMail.length,0);
  assert.equal((await mailCall("/review/login")).headers.get("referrer-policy"),"same-origin");
  const privacyForm = (site,origin="null") => mailCall("/review/login/send",{
    method:"POST",headers:{origin,"sec-fetch-site":site,"content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({email:"fixture@example.test"}),
  });
  assert.equal((await privacyForm("same-origin")).status,303);
  assert.equal((await privacyForm("same-site")).status,403);
  assert.equal((await privacyForm("cross-site")).status,403);
  assert.equal((await privacyForm("same-origin","https://untrusted.example")).status,403);
  const requested=await Promise.all([begin(),begin()]);
  assert.equal(loginMail.length,1,"concurrent sends spend one cooldown slot");
  assert.equal(loginMail[0].to,emailEnv.REVIEW_TO);
  // Use a new request after clearing the test clock's cooldown so the cookie
  // tested below is unambiguously the response that issued the code.
  await resetRate();
  const challenge=getCookie(await begin(),"__Host-tavue-challenge");
  const validCode=getCode();
  assert.equal((await sign("login/verify",{code:validCode})).status,400);
  assert.equal((await sign("login/verify",{code:wrongCode(validCode)},challenge)).status,401);
  const parallel=await Promise.all([
    sign("login/verify",{code:validCode},challenge), sign("login/verify",{code:validCode},challenge),
  ]);
  assert.deepEqual(parallel.map(x=>x.status).sort(),[303,401]);
  const loggedIn=parallel.find(x=>x.status===303);
  const sessionHeader=loggedIn.headers.getSetCookie().find(s=>s.startsWith("__Host-tavue-review="));
  assert.match(sessionHeader,/Max-Age=43200; Secure; HttpOnly; SameSite=Lax/);
  assert.match(loggedIn.headers.getSetCookie().find(s=>s.startsWith("__Host-tavue-challenge=")),/SameSite=Strict/);
  const session=getCookie(loggedIn,"__Host-tavue-review");
  assert.equal((await mailCall("/review",{headers:{cookie:session}})).status,200);
  assert.equal((await mailCall("/review/photo/"+first,{headers:{cookie:session}})).status,200);
  assert.equal((await sign("logout",{},session,"https://wrong.test")).status,403);
  assert.equal((await mailCall("/review",{headers:{cookie:session,"sec-fetch-site":"cross-site"}})).status,200,
    "authenticated navigation from the reminder has read-only access");
  const blockedDecision=await mailCall("/review/decision/"+first,{method:"POST",headers:{
    origin:"https://wrong.test",cookie:session,"sec-fetch-site":"cross-site","content-type":"application/x-www-form-urlencoded"
  },body:new URLSearchParams({decision:"rejected"})});
  assert.equal(blockedDecision.status,403);
  const adminUser={id:crypto.randomUUID(),verified:true,email:"demo@example.test",blocked:false};
  const hook=globalThis.fetch;
  const grants=[];
  const production="https://rmklwaxofmdtwdxbfcht.supabase.co";
  const cfg={...emailEnv, CONSOLE_ENABLED:"true", SCAN_ACCOUNT_CHANNEL:"production",
    SCAN_SUPABASE_ORIGIN:production, SCAN_PRODUCTION_SUPABASE_ORIGIN:production,
    CONSOLE_DIRECTORY_TOKEN:"directory-key", CONSOLE_CF_ACCOUNT_ID:"a".repeat(32),
    CONSOLE_ANALYTICS_TOKEN:"read-key",
    FAST_ADMIN:{ async status(){return {remaining:2,manual:5};},
      async grant(user,input){grants.push({user,input});return {receipt:input};} }};
  const post=(path,body={},origin=dashboard,cookie=session)=>call("/admin/"+path,{
    method:"POST",headers:{origin,cookie,"content-type":"application/json"},body:JSON.stringify(body)
  },cfg);
  try{
    globalThis.fetch=async (url,init)=>{
      if(url.startsWith("https://api.cloudflare.com/")){
        assert.match(init.body,/scan_completed/);return Response.json({data:[]});
      }
      assert.equal(url,production+"/functions/v1/tavue-console-directory");
      assert.equal(init.headers.authorization,"Bearer directory-key");
      return Response.json({total:1,users:[{...adminUser,phone:"private-value"}]});
    };
    assert.equal((await call("/admin",{},cfg)).status,303);
    assert.equal((await call("/admin/main.js",{},cfg)).status,401);
    assert.equal((await call("/admin",{headers:auth},env)).status,404);
    assert.equal((await post("users",{},dashboard,"")).status,401);
    const shell=await call("/admin",{headers:{cookie:session}},cfg);
    assert.equal(shell.status,200);
    assert.match(shell.headers.get("cache-control"),/no-store/);
    const scriptResponse=await call("/admin/main.js",{headers:{cookie:session}},cfg);
    const script=await scriptResponse.text();
    assert.doesNotMatch(script,/directory-key|read-key|private-value/);
    new Function(script);
    const data=await (await post("users")).json();
    assert.equal(data.users[0].fast.manual,5);
    assert(!JSON.stringify(data).includes("demo@example.test"));
    assert(!JSON.stringify(data).includes("private-value"));
    assert.equal((await post("photos")).status,200);
    assert.equal((await post("metrics")).status,200);
    assert.equal((await post("metrics",{days:"7 OR 1=1"})).status,400);
    const payload={id:adminUser.id,email:adminUser.email,amount:5,reason:"support",operation:crypto.randomUUID()};
    assert.equal((await post("grant",payload,"https://other.test")).status,403);
    assert.equal((await post("grant",payload,"null")).status,403);
    assert.equal((await post("grant",{...payload,amount:101})).status,400);
    assert.equal((await post("grant",{...payload,email:"other@example.test"})).status,409);
    assert.equal(grants.length,0);
    assert.equal((await post("grant",payload)).status,200);
    assert.equal(grants.length,1);
    assert.equal(grants[0].input.actor,cfg.REVIEW_TO);
    assert.equal(grants[0].input.id,payload.operation);
  }finally{globalThis.fetch=hook;}
  assert.equal((await sign("logout",{},session)).status,303);
  assert.equal((await post("grant",{})).status,401);
  console.log("OK: console authentication, directory minimization, metrics, CSRF, grant validation and logout");
  assert.equal((await mailCall("/review/photo/"+first,{headers:{cookie:session}})).status,404);
  await resetRate();
  const limited=getCookie(await begin(),"__Host-tavue-challenge");
  const limitedCode=getCode();
  for (let n=0;n<5;n++) assert.equal((await sign("login/verify",{code:wrongCode(limitedCode)},limited)).status,401);
  assert.equal((await sign("login/verify",{code:limitedCode},limited)).status,401);
  await resetRate();
  const expiring=getCookie(await begin(),"__Host-tavue-challenge");
  await emailEnv.REVIEW_DB.prepare("UPDATE review_challenges SET expires_at = 1").run();
  assert.equal((await sign("login/verify",{code:getCode()},expiring)).status,401);
  await emailEnv.REVIEW_DB.prepare("DELETE FROM review_challenges").run();
  const capStart=loginMail.length;
  for (let n=0;n<6;n++) {
    await begin();
    await emailEnv.REVIEW_DB.prepare("UPDATE review_challenges SET created_at = created_at - 91000").run();
  }
  assert.equal(loginMail.length-capStart,5,"global hourly cap");
  assert.equal(requested.length,2);
  console.log("OK: owner email login, fail-closed configuration, origin check, rate limits, expiry, replay, and logout");
  const adminEmail=emailEnv.REVIEW_TO;
  const secret=crypto.randomUUID()+"-客户";
  const signPassword=(password,email=adminEmail)=>sign("login/password",{password,email});
  const requestSetup=async()=>{
    await resetRate();
    const challenge=await sign("login/send",{email:adminEmail,purpose:"setup"});
    assert.equal(challenge.headers.get("location"),"/review/login?method=set");
    return getCookie(challenge,"__Host-tavue-setup");
  };
  const setPassword=(password,code,cookie,confirm=password)=>sign("login/set",{code,password,confirm},cookie);
  const formText=await (await mailCall("/review/login")).text();
  assert.match(formText,/current-password/);
  assert.match(formText,/method=setup/);
  assert.ok(!formText.includes(adminEmail));
  assert.match(await (await mailCall("/review/login?start=1")).text(),/login\/send/);
  assert.equal((await signPassword(secret)).status,401);
  assert.equal((await sign("login/password",{password:secret,email:adminEmail},"","https://wrong.example")).status,403);
  await resetRate();
  const ordinary=getCookie(await begin(),"__Host-tavue-challenge");
  assert.equal((await setPassword(secret,getCode(),ordinary.replace("tavue-challenge","tavue-setup"))).status,401);
  const setup=await requestSetup(), pin=getCode();
  assert.equal((await setPassword("short",pin,setup)).status,400);
  assert.equal((await setPassword(secret,pin,setup,"typo")).status,400);
  assert.equal((await setPassword(secret,wrongCode(pin),setup)).status,401);
  const saved=await setPassword(secret,pin,setup);
  assert.equal(saved.status,303);
  const sessionOne=getCookie(saved,"__Host-tavue-review");
  assert.equal((await setPassword(secret,pin,setup)).status,401);
  const stored=await emailEnv.REVIEW_DB.prepare("SELECT digest FROM review_admin_password").first();
  assert.ok(stored.digest.startsWith("$2b$12$")&&!stored.digest.includes(secret));
  assert.equal((await signPassword(secret,"other@example.test")).status,401);
  assert.equal((await signPassword(secret+"x")).status,401);
  const signedIn=await signPassword(secret,adminEmail.toUpperCase());
  assert.equal(signedIn.status,303);
  const sessionTwo=getCookie(signedIn,"__Host-tavue-review");
  for(const cookie of [sessionOne,sessionTwo]){
    assert.equal((await mailCall("/review",{headers:{cookie}})).status,200);
  }
  await emailEnv.REVIEW_DB.prepare("INSERT INTO review_password_attempts VALUES (?,?),(?,?),(?,?),(?,?),(?,?)")
    .bind("1",Date.now(),"2",Date.now(),"3",Date.now(),"4",Date.now(),"5",Date.now()).run();
  assert.equal((await signPassword(secret)).status,429);
  const another=await requestSetup();
  assert.equal((await setPassword(secret+"!",getCode(),another)).status,303);
  for(const cookie of [sessionOne,sessionTwo]){
    assert.equal((await mailCall("/review",{headers:{cookie}})).status,303);
  }
  assert.equal((await signPassword(secret)).status,401);
  assert.equal((await signPassword(secret+"!")).status,303);
  await resetRate();
  const again=getCookie(await begin(),"__Host-tavue-challenge");
  assert.equal((await sign("login/verify",{code:getCode()},again)).status,303);
  console.log("OK: password setup, reset isolation, revocation, replay, lockout, CSRF and OTP fallback");
  const identityA = "12345678-1234-4321-8421-123456789001";
  const identityB = "12345678-1234-4321-8421-123456789002";
  const tokenA = "a".repeat(32), tokenB = "b".repeat(32);
  const subjectA = await digest("tavue-fast-scan-public:v1:" + identityA);
  const realFetch = globalThis.fetch;
  const photoEnv = { ...env, REVIEW_ACCOUNT_REWARDS:"true", SCAN_ACCOUNT_CHANNEL:"production",
    SCAN_SUPABASE_ORIGIN:"https://rmklwaxofmdtwdxbfcht.supabase.co",
    SCAN_PRODUCTION_SUPABASE_ORIGIN:"https://rmklwaxofmdtwdxbfcht.supabase.co",
    SCAN_SUPABASE_KEY:"sb_publishable_fake_test_only", SCAN_OWNER_EMAIL_SHA256:"0".repeat(64),
    REVIEW_UPLOAD_RATE:{ limit:async()=>({success:true}) },
  };
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, photoEnv.SCAN_SUPABASE_ORIGIN+"/auth/v1/user");
    const sent = opts.headers.authorization;
    if (!["Bearer "+tokenA,"Bearer "+tokenB].includes(sent)) return Response.json({}, {status:401});
    return Response.json({id:sent.endsWith(tokenA)?identityA:identityB,
      role:"authenticated",email:"fixture@example.test",email_confirmed_at:"2026-12-09"});
  };
  try {
    const post = (bearer, line, seed, consented=true, orderRef="order-fixture") => {
      const photo = Buffer.from(jpeg); photo[14] = seed;
      return call("/account/photos", { method:"POST", headers:{ ...(bearer?{authorization:"Bearer "+bearer}:{}), "content-type":"application/json" },
        body:JSON.stringify({orderRef,lineRef:"dish-"+line,restaurant:"Fixture",dish:"Fixture dish",consented,imageBase64:photo.toString("base64")}),
      },photoEnv);
    };
    const get = bearer => call("/account/photos?order=order-fixture", {headers:{authorization:"Bearer "+bearer}},photoEnv);
    const action = (path,bearer) => call(path,{method:"POST",headers:{authorization:"Bearer "+bearer}},photoEnv);
    const count = async () => (await photoEnv.REVIEW_DB.prepare("SELECT COUNT(*) AS n FROM contributions WHERE account_subject=? AND status='approved'").bind(subjectA).first()).n;
    assert.equal((await post(null,1,1)).status,401,"guests cannot submit");
    assert.equal((await post("z".repeat(32),1,1)).status,401,"invalid sessions cannot submit");
    assert.equal((await post(tokenA,1,1,false)).status,400,"explicit consent required");
    const first = await post(tokenA,1,1); assert.equal(first.status,201);
    const entry = await first.json();
    assert.equal((await post(tokenA,1,1)).status,200,"retry is idempotent");
    assert.equal((await post(tokenA,2,1)).status,409,"same photo cannot be used twice");
    assert.equal((await get(tokenB)).status,200);
    assert.deepEqual((await (await get(tokenB)).json()).photos,[],"other account sees nothing");
    assert.equal((await action("/account/photos/withdraw?id="+entry.id,tokenB)).status,404);
    assert.equal(await count(),0);
    const approve = () => worker.fetch(new Request(dashboard+"/review/decision/"+entry.id,{method:"POST",headers:{...auth,origin:dashboard,accept:"application/json"},body:new URLSearchParams({decision:"approved"})}),photoEnv);
    const decisions = await Promise.all([approve(),approve()]);
    assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409]);
    assert.equal(await count(),1);
    assert.equal((await (await get(tokenA)).json()).photos[0].status,"approved");
    assert.equal((await action("/account/photos/withdraw?id="+entry.id,tokenA)).status,200);
    assert.equal(await count(),1,"withdrawn approved photo retains its reward");
    assert.equal(await photoEnv.REVIEW_ASSETS.get("private/review/"+entry.id+".jpg"),null);
    const cap = await Promise.all([2,3,4,5,6,7].map(i=>post(tokenA,i,i)));
    assert.equal(cap.filter(r=>r.status===201).length,4,"server cap is enforced atomically across multiple tabs");
    assert.equal((await action("/account/photos/erase",tokenA)).status,200);
    assert.equal(await count(),0);
    assert.equal((await post(tokenA,8,8)).status,409,"erasure closes intake before removing the account");
    console.log("Account photo flow: guest and foreign sessions rejected; consent, duplicate handling, single approval, cap and erasure pass.");
  } finally { globalThis.fetch = realFetch; }
  console.log("OK: auth, intake opt-in and size/type, private photos, duplicate prevention, review decisions, and retried owner notices");
} finally { await proxy.dispose(); }

