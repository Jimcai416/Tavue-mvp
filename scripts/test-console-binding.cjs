const {Miniflare,convertV4MiniflareOptions=opts=>opts}=require("miniflare");
const {readFileSync}=require("node:fs");
const {createHash}=require("node:crypto");
const assert=require("node:assert/strict");
const dir=process.argv[2]||"worker/.local";
const sha=s=>createHash("sha256").update(s).digest("hex");
const project="https://rmklwaxofmdtwdxbfcht.supabase.co";
const account={id:"11111111-1111-4111-8111-111111111111",email:"member@example.test",verified:true};
const options={modules:true,compatibilityDate:process.env.TEST_DATE||"2026-12-09"};
const worker=new Miniflare(convertV4MiniflareOptions({cf:false,workers:[
  {name:"probe",...options,serviceBindings:{ADMIN:{name:"fast",entrypoint:"FastAdmin"},API:"fast"},script:`
    export default {async fetch(req,env){
      const u=await req.json();
      const input={id:"11111111-1111-4111-8111-111111111111",reason:"test",amount:3,actor:"demo"};
      const before=await env.ADMIN.status(u,true);
      const result=await env.ADMIN.grant(u,input);
      await env.ADMIN.grant(u,input);
      const after=await env.ADMIN.status(u,true);
      const guest=await env.API.fetch("https://example.test/fast-scan/allowance");
      const route=await env.API.fetch("https://example.test/admin/grant",{method:"POST"});
      const change=await env.ADMIN.setUnlimited(u,{...input,id:crypto.randomUUID(),enabled:true,expected:null});
      const live=await env.ADMIN.status(u,true);
      const restore=await env.ADMIN.setUnlimited(u,{...input,id:crypto.randomUUID(),enabled:false,expected:live.revision});
      const end=await env.ADMIN.status(u,true);
      return Response.json({change,live,restore,end,before,result,after,guest:guest.status,route:route.status});
    }}`},
  {name:"fast",...options,script:readFileSync(dir+"/fast-scan-prod/scan-production.js","utf8"),
    bindings:{SCAN_ACCOUNT_CHANNEL:"production",SCAN_OWNER_EMAIL_SHA256:sha("owner@example.test"),
      SCAN_UNLIMITED_EMAIL_SHA256S:sha("vip@example.test"),SCAN_SUPABASE_ORIGIN:project,SCAN_PRODUCTION_SUPABASE_ORIGIN:project,
      ANTHROPIC_API_KEY:"test",SCAN_SUPABASE_KEY:"sb_publishable_test",SCAN_ACCOUNT_RATE:"test"},
    durableObjects:{SCAN_COORDINATOR:{className:"ScanCoordinator",useSQLite:true},SCAN_ACCOUNT_STATE:{scriptName:"state",className:"ScanAccountStageState",useSQLite:true}}},
  {name:"state",...options,script:readFileSync(dir+"/fast-scan-prod-state/scan-account-stage-state.js","utf8"),
   durableObjects:{SCAN_ACCOUNT_STATE:{className:"ScanAccountStageState",useSQLite:true}}}
]}));
(async()=>{
  try{
    for(const label of ["owner","vip","member"]){
      const r=await worker.dispatchFetch("https://probe.test/",{method:"POST",body:JSON.stringify({...account,email:label+"@example.test"})});
      assert.equal(r.status,200);const {change,live,restore,end,before,after,result,guest,route}=await r.json();
      assert.equal(guest,401);assert.equal(route,404);assert.equal(before.manual,0);
      assert.equal(before.unlimited,label!=="member");
      if(label==="member"){
        assert.equal(change.receipt.enabled,1);assert.equal(live.unlimited,true);assert.equal(live.protected,false);
        assert.equal(restore.receipt.enabled,0);assert.equal(end.unlimited,false);assert.equal(end.manual,3);
        assert.equal(after.manual,3);assert.equal(after.history.length,1);assert.equal(after.remaining,3);
      }else{assert.equal(change.error,"protected");assert.equal(restore.error,"protected");assert.equal(live.protected,true);assert.equal(result.error,"unlimited");assert.equal(after.manual,0);}
    }
    console.log("REPORT check real Worker RPC + SQLite grants, guest, owner, designated VIP");
  }finally{await worker.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1});
