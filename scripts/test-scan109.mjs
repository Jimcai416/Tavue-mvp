import assert from "node:assert/strict";
import worker from "../worker/src/index.js";
import {expandCompactScan} from "../worker/src/scan-compact.mjs";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
const mod = file => import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(readFileSync(file,'utf8'))).toString('base64'));
const {readScanStream}=await mod('src/lib/scanStream.ts');
const fakeImage=base64=>({mediaType:"image/jpeg",base64});
const data={images:[fakeImage("YWJj"),fakeImage("ZGVm")],targetLanguage:"Chinese (Simplified)",targetCurrency:"GBP",menuDietaryVersion:1,scanResultMode:"compact-first-v1",scanSessionId:"scan-synthetic109"};
const req=()=>new Request("https://example.invalid/scan",{method:"POST",headers:{"x-tavue-client":"syntheticclient01",Accept:"application/x-ndjson","content-type":"application/json"},body:JSON.stringify(data)});
for (const scenario of ["success","conflict","failure"]) {
 let calls=0,admissions=0,writes=0,release;
 const gate=new Promise(resolve=>release=resolve);
 const env={SCAN_PARALLEL:true,SCAN_TEXT_FIRST_ONLY:"true",SCAN_TEXT_FIRST:"true",ANTHROPIC_API_KEY:"mock",
   SCAN_LIMITS:{get:async()=>null,put:async()=>{writes++}},SCAN_ACCOUNT_BUDGET:{reserveForScan:async()=>{admissions++;return "granted"}},
   SCAN_BURST_LIMITER:{limit:async()=>({success:true})}};
 globalThis.fetch=async(url,init)=>{
   const payload=JSON.parse(init.body);
   const n=calls++;
   const row=(o,p)=>({o,t:"译"+o,p,a:[],m:[],n:"",f:[],d:[]});
   if(n===0) await gate;
   if(scenario==="failure" && n===0)return new Response("",{status:500});
   const body=n===2?{dishes:[{original_name:"whole",translated_name:"完整",flags:[]}]}:
     {l:"English",c:"GBP",s:[{o:"Lunch",t:"午餐",r:[row(n?"B":"A","5"),row("shared",n && scenario==="conflict"?"7":"6")]}]};
   return Response.json({stop_reason:"end_turn",content:[{type:"text",text:JSON.stringify(body)}]});
 };
 const response=await worker.fetch(req(),env);
 assert.equal(response.headers.get("content-type"),"application/x-ndjson");
 const seen=[];
 const final=await readScanStream(response,(i,rows)=>{seen.push(i);if(i===1){assert.equal(writes,0);assert.equal(calls,2);assert.equal(rows[0].label,"译B");release();}});
 assert.equal(seen[0],1);
 assert.equal(admissions,1);
 assert.equal(writes,1);
 const result=await final.json();
 assert.equal(calls,scenario==="success"?2:3);
 assert.deepEqual(result.dishes.map(d=>d.original_name),scenario==="success"?["A","shared","B"]:["whole"]);
}
await assert.rejects(readScanStream(new Response('{"type":"page","index":1,"rows":[]}\n'),()=>{}),/Incomplete/);
const bytes=new TextEncoder().encode(JSON.stringify({type:"result",status:200,body:{name:"甜点"}})+"\n");
const fragmented=new Response(new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close()}}));
assert.equal((await (await readScanStream(fragmented,()=>{})).json()).name,"甜点");
console.log("Parallel progress, order, replay write, conflict and fallback passed");

// The signed-in photo proxy must forward the first frame before the final
// packet exists, and must never create photo jobs from provisional rows.
const proxySource=readFileSync("worker/src/gemini-preview.ts","utf8").replace(/^import .*;$/gm,"");
const proxy=(await import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(
  readFileSync("worker/src/photo-dispatch.ts","utf8") +
  "\nclass DurableObject {}\nconst menuPhotoNames=menu=>menu.dishes.map(d=>d.original_name),photoCandidates=menuPhotoNames;\n"+proxySource)).toString("base64"))).default;
let jobs=0, controller, requested;
const dessert=expandCompactScan({l:"French",c:"GBP",s:[{o:"Dessert",t:"甜品",r:[
  {o:"Chocolat noir et vanille",t:"黑巧克力与香草",p:"5"},
  {o:"Dark chocolate and vanilla",t:"黑巧克力和香草",p:""},
].map(r=>({...r,a:[],f:[],d:[],n:"",m:[]}))}]}, "GBP");
const enc=new TextEncoder();
globalThis.fetch=async(url,options)=>{
  assert.equal(options.headers.get("accept"),"application/x-ndjson");
  return new Response(new ReadableStream({start(c){controller=c;}}),{headers:{"content-type":"application/x-ndjson"}});
};
const request=req();
request.headers.set("authorization","Bearer test");
const response=await proxy.fetch(request,{
  PHOTO_QUEUE:{getByName:()=>({enqueue:async(_,candidates)=>{jobs++;requested=candidates;return {id:"one"};}})},
  FORWARD_FAST_SCAN_AUTH:"true",FAST_SCAN_AUTH_CHANNEL:"production",USE_BOUND_PHOTO_QUEUE:"true",
  SCAN_UPSTREAM:"https://tavue-fast-scan.jimcai416.workers.dev/scan"
});
const push=frame=>controller.enqueue(enc.encode(JSON.stringify(frame)+"\n"));
push({type:"page",index:0,rows:[["Pudding","布丁","5"]]});
const final=await readScanStream(response,(_,rows)=>{
  assert.equal(jobs,0);
  assert.equal(rows[0].price,"5");
  push({type:"result",status:200,body:dessert});
  controller.close();
});
assert.equal((await final.json()).photo_job.id,"one");
assert.equal(jobs,1);
assert.deepEqual(requested,["Chocolat noir et vanille"]);
console.log("Photo stream forwards provisional data and enqueues exactly once");
