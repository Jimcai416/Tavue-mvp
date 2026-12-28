import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

// Use the actual SQL and admission logic, with a synchronous local SQLite adapter.
const source = await readFile(new URL("../worker/src/scan-account-stage-state.mjs",import.meta.url),"utf8");
const { ScanAccountStageState } = await import("data:text/javascript;base64,"+Buffer.from(
  source.replace('import { DurableObject } from "cloudflare:workers";','class DurableObject { constructor(ctx){this.ctx=ctx;} }')
).toString("base64"));

function account(){
  const db=new DatabaseSync(":memory:");
  return new ScanAccountStageState({ storage:{
    sql:{exec(sql,...args){ const result=db.prepare(sql).all(...args);return {toArray:()=>result}; }},
    transactionSync(fn){db.exec("BEGIN");try{const result=fn();db.exec("COMMIT");return result;}catch(err){db.exec("ROLLBACK");throw err;}},
    getAlarm:async()=>null,setAlarm:async()=>{},
  }},{});
}
const gift=()=>({id:crypto.randomUUID(),amount:2,reason:"support",actor:"admin@example.test"});
const scan=i=>"scan-session-"+i;
test("grants are durable receipts, independently scoped and idempotent",()=>{
  const a=account(), b=account(), g=gift();
  assert.deepEqual(a.grantScans(g),a.grantScans(g));
  assert.equal(a.grantScans({...g,amount:3}),null);
  assert.equal(a.getAllowance().bonusRemaining,2);
  assert.equal(b.getAllowance().bonusRemaining,undefined);
  for(const amount of [0,-1,2.5,101,"4"])assert.throws(()=>a.grantScans({...gift(),amount}));
  assert.equal(a.inspectAllowance(1,true).history.length,1);
});
test("daily first, then manual, then photos, no replay or overspend",async()=>{
  const a=account();a.grantScans(gift());
  for(let i=0;i<3;i++)assert.equal(await a.reserveForScan(scan(i)),"granted");
  assert.equal(a.getAllowance(1).bonusRemaining,3);
  const batch=await Promise.all([3,3,4,5,6,7].map(i=>a.reserveForScan(scan(i))));
  assert.deepEqual(batch,["granted","already_reserved","granted","quota","quota","quota"]);
  assert.equal(a.inspectAllowance(1,false).photo,1);
  assert.equal(await a.reserveForScan(scan(5),1),"granted");
  assert.equal(await a.reserveForScan(scan(6),1),"quota");
  assert.equal(a.getAllowance(1).bonusRemaining,0);
});
test("new UTC day resets daily only and expired sessions cannot re-spend grants",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-26T23:55:00Z")});
  const a=account();a.grantScans(gift());
  for(let i=0;i<4;i++)await a.reserveForScan(scan(i));
  assert.equal(a.getAllowance().bonusRemaining,1);
  t.mock.timers.tick(6*60000);
  assert.equal(a.getAllowance().remaining,3);
  t.mock.timers.tick(49*3600000);
  await a.alarm();
  assert.equal(await a.reserveForScan(scan(3)),"already_reserved");
  assert.equal(a.getAllowance().bonusRemaining,1);
});

test("unlimited is reversible, versioned, scoped and preserves every balance",async()=>{
  const a=account(),b=account();
  a.grantScans(gift());
  await a.reserveForScan(scan(1));
  const on={...gift(),enabled:true,expected:null};
  const receipt=a.setUnlimited(on);
  assert.equal(receipt.enabled,1);
  assert.deepEqual(a.setUnlimited(on),receipt);
  assert.equal(a.getAllowance().unlimited,true);
  assert.equal(b.getAllowance().unlimited,false);
  assert.equal(a.grantScans(gift()),null);
  for(let i=2;i<=9;i++)assert.equal(await a.reserveForScan(scan(i),1),"granted");
  assert.equal(await a.reserveForScan(scan(2)),"already_reserved");
  assert.equal(a.setUnlimited({...gift(),enabled:false,expected:null}),null);
  assert.equal(a.setUnlimited({...gift(),enabled:false,expected:on.id}).enabled,0);
  assert.equal(a.setUnlimited(on),null);
  const end=a.inspectAllowance(1,true);
  assert.equal(end.remaining,2);
  assert.equal(end.manual,2);
  assert.equal(end.photo,1);
  assert.equal(end.changes.length,2);
  assert.equal(await a.reserveForScan(scan(2)),"already_reserved");
  assert.equal(await a.reserveForScan(scan(10)),"granted");
  assert.equal(a.getAllowance().remaining,1);
});
