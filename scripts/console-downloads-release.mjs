import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const account="abd99cc50e8bfb4f30371c3a4436da5f";
const endpoint="https://api.cloudflare.com/client/v4/accounts/"+account;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const cf=async(path,options={})=>{
  const res=await fetch(endpoint+"/workers/scripts/"+path,{...options,redirect:"error",
    headers:{authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN,...options.headers},signal:AbortSignal.timeout(20000)});
  if(!res.ok) {
    const codes=(await res.json().catch(()=>({}))).errors?.map(e=>e.code);
    throw Error("Cloudflare "+path+" "+res.status+" "+codes);
  }
  return res;
};
const api=async(path,options)=>(await (await cf(path,options)).json()).result;
const current=async name=>{
  const d=(await api(name+"/deployments")).deployments[0].versions;
  assert.equal(d.length,1);assert.equal(d[0].percentage,100);return d[0].version_id;
};
import {authorize,source,fetchReport,appleStats} from "../worker/src/photo-review/apple-downloads.mjs";
const bindings=[[]];
const initial=process.env.TAVUE_APPLE_SOURCE, key=process.env.TAVUE_APPLE_REPORTS?.trim();
async function preflight(settings) {
  const config=source(initial);
  const baseline=await appleStats({TAVUE_APPLE_SOURCE:initial});
  assert.ok(baseline.first>0&&baseline.repeat>=0&&baseline.days.length===26);
  if(!settings.bindings.some(b=>b.name==="TAVUE_APPLE_SOURCE"))
    bindings[0].push({name:"TAVUE_APPLE_SOURCE",type:"secret_text",text:initial});
  assert.ok(key||process.env.REQUIRE_APPLE_API==="false","Missing report key");
  if(!key){console.log("REPORT check verified historical download snapshot only");return;}
  let row;
  try{
    const token=await authorize(config,key);
    row=await fetchReport(config,token,"2026-12-17");
  }catch(e){
    const status=/^Apple HTTP [0-9]+$/.test(e.message)?e.message:"Apple authentication or report error";
    throw Error(status);
  }
  assert.ok(row&&row.first>0,"No Tavue daily report");
  console.log("REPORT check authenticated Tavue sales summary received");
  if(settings.bindings.some(b=>b.name==="TAVUE_APPLE_REPORTS"&&b.type==="secret_text"))return;
  bindings[0].push({name:"TAVUE_APPLE_REPORTS",type:"secret_text",text:key});
}
async function upload({name,version,file,settings,next},i){
  assert.equal(await current(name),version);
  assert.equal((await api(name+"/versions")).items[0].id,version);
  const inherited=settings.bindings.map(({name})=>({name,type:"inherit",version_id:"latest"}));
  const metadata={main_module:file,compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags||[],
    bindings:[...inherited,...bindings[i]],annotations:{"workers/message":"Tavue Console "+process.env.GITHUB_SHA.slice(0,12)}};
  const form=new FormData();
  form.set("metadata",JSON.stringify(metadata));
  form.set(file,new Blob([next.replace(/\/\/# sourceMappingURL=[^\n]+/g,"")],{type:"application/javascript+module"}),file);
  const v=await api(name+"/versions?bindings_inherit=strict",{method:"POST",body:form});
  console.log("REPORT new",name,v.id);
  const saved=await api(name+"/versions/"+v.id);
  const actual=saved.resources.bindings;
  for(const b of [...settings.bindings,...bindings[i]]){
    const matching=actual.find(a=>a.name===b.name);
    assert.ok(matching&&matching.type===b.type,"Check binding "+b.name);
    for(const field of ["namespace_id","class_name","database_id","bucket_name","dataset","service","entrypoint"])
      if(b[field]&&matching[field])assert.ok(b[field]===matching[field],"Changed resource "+b.name);
  }
  return v.id;
}
const shift=async(name,id)=>api(name+"/deployments",{method:"POST",
  headers:{"content-type":"application/json"},body:JSON.stringify({strategy:"percentage",versions:[{version_id:id,percentage:100}]})});
async function verifyDeployment(t) {
  for(let i=0;i<8;i++){
    if(await current(t.name)===t.newVersion) {
      const live=await api(t.name+"/settings");
      const before=t.settings;
      assert.equal(live.compatibility_date,before.compatibility_date);
      assert.deepEqual(live.compatibility_flags||[],before.compatibility_flags||[]);
      for(const b of before.bindings){
        const actual=live.bindings.find(a=>a.name===b.name);
        assert.ok(actual&&actual.type===b.type,"Missing "+b.name);
        for(const k of ["text","namespace_id","class_name","database_id","bucket_name","dataset","script_name","id","limit","destination_address","allowed_sender_addresses"])
          if(b[k]!==undefined)assert.ok(JSON.stringify(b[k])===JSON.stringify(actual[k]),"Changed "+b.name);
      }
      for(const b of bindings[0])assert.ok(live.bindings.some(v=>v.name===b.name&&v.type==="secret_text"));
      console.log("REPORT live",t.name,t.newVersion,"old bindings preserved");
      return;
    }
    await wait(1200);
  }
  throw Error("Deployment not confirmed "+t.name);
}


const name="tavue-photo-review", version=process.env.REVIEW_BASELINE;
const origin="https://review.tavuelabs.com";
async function smoke(password,minimum){
  const login=await fetch(origin+"/review/login?method=password",{redirect:"manual"});
  assert.equal(login.status,200);
  const html=await login.text();
  assert.equal(html.includes('autocomplete="current-password"'),password);
  assert.match(login.headers.get("cache-control")||"",/no-store/);
  if(password){
    assert.ok(html.includes("method=setup")&&html.includes("?start=1"));
    for(const [path,field] of [["?method=setup","setup"],["?start=1","/review/login/send"],["?method=set","new-password"]]){
      const response=await fetch(origin+"/review/login"+path);
      const body=await response.text();
      assert.ok(response.ok&&body.includes(field));
      if(path==="?method=set"){
        assert.equal(body.split('minlength="'+minimum+'"').length-1,2);
        assert.ok(body.includes(minimum+"–128"));
        console.log("REPORT check live admin password minimum",minimum);
      }
    }
    const blocked=await fetch(origin+"/review/login/password",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded",origin:"https://foreign.invalid"},body:""});
    assert.equal(blocked.status,403);
  }
  for(const [path,expected] of [["/admin",303],["/review",303],["/admin/main.js",401],["/admin/grant",401],["/admin/users",401],["/admin/downloads",401],["/admin/metrics",401],["/admin/photos",401]]){
    const r=await fetch(origin+path,{redirect:"manual"});
    assert.equal(r.status,expected);
  }
  console.log("REPORT smoke "+(password?"password and OTP, cross-origin rejection and guest protection":"existing login and guest protection")+" passed");
}

assert.equal(process.env.GITHUB_REF,"refs/heads/codex/tavue-console");
assert.equal(process.env.CI_VERIFIED,process.env.GITHUB_SHA);
await smoke(true,15);
assert.equal(await current(name),version);
assert.equal((await api(name+"/versions/"+version)).id,version);
const settings=await api(name+"/settings");
assert.ok(settings.bindings.some(x=>x.name==="FAST_ADMIN"&&x.entrypoint==="FastAdmin"));
assert.ok(settings.bindings.some(x=>x.name==="CONSOLE_ENABLED"&&x.text==="true"));
const next=await readFile(process.env.RUNNER_TEMP+"/photo-review.prod/index.js","utf8");
await preflight(settings);
const t={name,version,file:"index.js",settings,next};
t.newVersion=await upload(t,0);
try{
  assert.equal(await current(name),version);
  await shift(name,t.newVersion);
  await verifyDeployment(t);
  for(let i=1;;i++){
    try{await smoke(true,10);break;}
    catch(e){if(i>=8)throw e;await wait(3000);}
  }
  console.log("REPORT deploy verified",process.env.GITHUB_SHA);
}catch(e){
  if(await current(name)===t.newVersion)await shift(name,version);
  console.log("REPORT restore",name,await current(name));
  throw e;
}
