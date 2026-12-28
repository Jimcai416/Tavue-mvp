import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {gzipSync} from "node:zlib";
import {generateKeyPairSync,verify} from "node:crypto";
import {appleStats,fetchReport,authorize,source,summarize,syncApple} from "../worker/src/photo-review/apple-downloads.mjs";

const s={issuer:"a".repeat(36),vendor:"12345678",kid:"ABCDEFGHIJ",start:"2026-12-01",rows:Array.from({length:26},()=>[1,0]),sample:{date:"2026-12-26",average:4,devices:6}};
const {privateKey,publicKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const env={TAVUE_APPLE_SOURCE:JSON.stringify(s),TAVUE_APPLE_REPORTS:privateKey.export({type:"pkcs8",format:"pem"}),CONSOLE_ENABLED:"true"};
const day="2026-12-27",now=Date.parse("2026-12-28T15:00:00Z");
const table=["Apple Identifier\tProduct Type Identifier\tUnits\tBegin Date\tEnd Date",
 ...["6779275590,1,1","6779275590,1F,2","6779275590,3,4","6779275590,3F,1","6779275590,7F,110","6779275590,1,-5","777,1,100"].map(r=>r.replaceAll(",","\t")+"\t12/27/2026\t12/27/2026")].join("\r\n");

test("report is authenticated, scoped, decompressed and excludes updates and refunds",async()=>{
  const header=await authorize(source(env.TAVUE_APPLE_SOURCE),env.TAVUE_APPLE_REPORTS);
  const [a,b,c]=header.slice(7).split(".");
  assert.ok(verify("sha256",Buffer.from(a+"."+b),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(c,"base64url")));
  const row=await fetchReport(s,header,day,async(url,init)=>{
    assert.equal(url.origin,"https://api.appstoreconnect.apple.com");
    assert.equal(url.searchParams.get("filter[reportDate]"),day);
    assert.equal(init.redirect,"manual");
    return new Response(gzipSync(table));
  });
  assert.deepEqual(row,{day,first:3,repeat:5});
  await assert.rejects(fetchReport(s,header,day,async()=>Response.redirect("https://other.invalid",302)),/Apple HTTP 302/);
  assert.throws(()=>summarize(table,"2026-12-28"));
  assert.throws(()=>summarize("not a report",day));
  await assert.rejects(fetchReport(s,header,day,async()=>new Response("private error",{status:403})),/Apple HTTP 403/);
});
test("historical snapshot is safe without configured automation",async()=>{
  const stats=await appleStats({TAVUE_APPLE_SOURCE:env.TAVUE_APPLE_SOURCE});
  assert.equal(stats.first,26);assert.equal(stats.state,"snapshot");
  for(const v of [s.kid,s.vendor,s.issuer,"PRIVATE KEY"])assert.ok(!JSON.stringify(stats).includes(v));
});
test("daily refresh uses a lease, retries missing days, replaces corrections and keeps data on failure",async()=>{
  const db=new DatabaseSync(":memory:");
  function wrap(stmt,args=[]){return {bind:(...params)=>wrap(stmt,params),first:()=>stmt.get(...args),run:()=>stmt.run(...args),all:()=>({results:stmt.all(...args)})}}
  const e={...env,REVIEW_DB:{prepare:q=>wrap(db.prepare(q)),batch:stmts=>stmts.map(st=>st.run())}};
  let calls=0;
  await syncApple(e,now,async()=>new Response(null,{status:404}));
  assert.equal((await appleStats(e)).state,"waiting");
  const ok=async()=>{calls++;return new Response(table)};
  await syncApple(e,now+1000,ok);assert.equal(calls,0);
  await syncApple(e,now+4*3600000,ok);
  await syncApple(e,now+8*3600000,ok);
  assert.equal((await appleStats(e)).first,29);
  await assert.rejects(syncApple(e,now+12*3600000,async()=>new Response(null,{status:401})));
  const stats=await appleStats(e);
  assert.equal(stats.state,"failed");assert.equal(stats.repeat,5);assert.equal(stats.through,day);
  await syncApple(e,now+12*3600000+600000,async(url)=>url.searchParams.get("filter[reportDate]")===day?new Response(table):new Response(null,{status:404}));
  assert.equal((await appleStats(e)).state,"ok");
  db.close();
});
