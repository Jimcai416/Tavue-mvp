import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { directoryKey, deploymentKey } from "./console-credentials.mjs";
const account="abd99cc50e8bfb4f30371c3a4436da5f";
const endpoint="https://api.cloudflare.com/client/v4/accounts/"+account;
const directory="https://rmklwaxofmdtwdxbfcht.supabase.co/functions/v1/tavue-console-directory";
const initial=[
  ["tavue-fast-scan-prod-state","efda8afc-1d08-487b-a4be-80441ebb717a","f74d8d058e2b4407103f9ec442ef24668e7bf33f1d52c4b5121a1df4affd5825","fast-scan-prod-state/scan-account-stage-state.js"],
  ["tavue-fast-scan","1ac871cc-1a4e-4d25-a9f1-8bdb6cd7b035","fe1987d2e80dc7b80f007c3f65e6239e5f1ca900dadfc7cdf3c37d1bf646a57f","fast-scan-prod/scan-production.js"],
  ["tavue-photo-review","e8fb6cfa-6ef4-422a-8039-30b136d016cd","4e4e886841820412bc56d0cd76fa8a330059088a963cfda3dd61ae1827f945f4","photo-review.prod/index.js"],
  ["dishlens-api","93c9f77a-f4b8-444e-ab4f-fb12b0463110","1d18d6716592d7e7fbae9c2520c2d1f0686bdb69b2c2b2864e527cfa07b9ce54",null],
];
const hash=x=>createHash("sha256").update(x).digest("hex");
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
async function directoryRead(token,body,bootstrap=false) {
  const res=await fetch(directory,{method:"POST",redirect:"error",headers:{
    "content-type":"application/json",authorization:"Bearer "+token,
    ...(bootstrap?{"x-tavue-deploy":"existing-grants"}:{})
  },body:JSON.stringify(body)});
  return res;
}
const query={term:"",page_no:1,account_id:null};
assert.equal((await directoryRead("0".repeat(64),query)).status,403);
assert.equal((await directoryRead(deploymentKey,query)).status,403);
const response=await directoryRead(directoryKey,query);
assert.equal(response.status,200,"directory unavailable: "+response.status);
const data=await response.json();
assert.ok(data.total>=1&&data.users.length>0&&data.users.length<=10);
for(const user of data.users)assert.ok(Object.keys(user).every(k=>["email","id","nickname","verified","created_at","last_sign_in_at","blocked"].includes(k)));
const lookup=await (await directoryRead(directoryKey,{...query,account_id:data.users[0].id})).json();
assert.ok(lookup.total===1 && lookup.users[0].id===data.users[0].id);
const {grants}=await (await directoryRead(deploymentKey,{},true)).json();
assert.ok(/^[a-f0-9]{64},[a-f0-9]{64}$/.test(grants)&&new Set(grants.split(",")).size===2);
console.log("REPORT check directory",data.total,"verified scope isolation, paging, lookup and grant count");
const tasks=[];
for(const [name,version,expected,bundle] of initial){
  assert.equal(await current(name),version);
  const latest=(await api(name+"/versions")).items[0].id;
  assert.equal(latest,version,"Unexpected newer version for "+name);
  const settings=await api(name+"/settings");
  const original=await (await cf(name)).formData();
  const parts=Array.from(original);
  assert.equal(parts.length,1);
  const [file,mod]=parts[0];
  const source=typeof mod==="string"?mod:await mod.text();
  assert.equal(hash(source),expected);
  const next=bundle?await readFile(process.env.RUNNER_TEMP+"/"+bundle,"utf8"):
    source.replaceAll('["ios", "android"].includes(body?.platform)','["ios", "android", "web"].includes(body?.platform)')
      .replaceAll('["ios", "android"].includes(details.platform)','["ios", "android", "web"].includes(details.platform)');
  const fn=x=>new Set([...x.matchAll(/^(?:async )?function ([a-zA-Z0-9_]+)/gm)].map(m=>m[1]));
  const missing=[...fn(source)].filter(n=>!fn(next).has(n));
  console.log("REPORT check",name,source.length,next.length,"removed functions",missing.join(","),"assets",!!settings.assets,"modules",file, "bindings",settings.bindings.length);
  if(bundle===null)console.log("REPORT check web: adjusted bytes",next.length-source.length);
  const originalLines=new Set(source.split("\n").map(x=>x.trim()));
  const changed=next.split("\n").filter(x=>!originalLines.has(x.trim())).length;
  console.log("REPORT check changed lines",name,changed);
  tasks.push({name,version,settings,file,next,missing,changed});
}

const review="https://review.tavuelabs.com";
const fast="https://tavue-fast-scan.jimcai416.workers.dev";
const standard="https://dishlens-api.jimcai416.workers.dev";
const tests=[
  [fast+"/health",200],[fast+"/fast-scan/allowance",401],[fast+"/admin/grant",404],
  [standard+"/health",200],[review+"/review",303],[review+"/review/login",200],
  [review+"/admin",303],[review+"/admin/main.js",401],[review+"/admin/users",401],
  [review+"/admin/grant",401],[review+"/admin/photos",401],[review+"/admin/metrics",401],
];
async function smoke(after){
  for(const [url,status] of tests){
    const secure=url.startsWith(review+"/admin");
    const wanted=!after&&secure?404:status;
    const post=/\/admin\/(grant|users|photos|metrics)$/.test(url);
    const res=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(8000),
       ...(post?{method:"POST",headers:{origin:review,"content-type":"application/json"},body:"{}"}:{})});
    assert.equal(res.status,wanted,url+" unexpected "+res.status);
    if(wanted===303)assert.equal(new URL(res.headers.get("location"),url).pathname,"/review/login");
    if(url===fast+"/health")assert.equal((await res.json()).configured,true);
    if(secure&&after)assert.match(res.headers.get("cache-control")||"",/no-store/);
  }
  console.log("REPORT smoke",after?"new":"original",tests.length,"passed");
}
const bindings = [
  [],
  [{name:"SCAN_UNLIMITED_EMAIL_SHA256S",type:"secret_text",text:grants}],
  [{name:"FAST_ADMIN",type:"service",service:"tavue-fast-scan",entrypoint:"FastAdmin"},
    {name:"CONSOLE_DIRECTORY_TOKEN",type:"secret_text",text:directoryKey},
    {name:"CONSOLE_ANALYTICS_TOKEN",type:"secret_text",text:process.env.CONSOLE_ANALYTICS_TOKEN},
    {name:"CONSOLE_CF_ACCOUNT_ID",type:"plain_text",text:account},
    {name:"CONSOLE_ENABLED",type:"plain_text",text:"true"}],
  [],
];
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
      console.log("REPORT live",t.name,t.newVersion,"old bindings preserved");
      return;
    }
    await wait(1200);
  }
  throw Error("Deployment not confirmed "+t.name);
}

if(process.argv[2]==="publish"){
  assert.equal(process.env.GITHUB_REF,"refs/heads/codex/tavue-console");
  assert.equal(process.env.CI_VERIFIED,process.env.GITHUB_SHA);
  for(const [i,t] of tasks.entries()){
    assert.deepEqual(t.missing,[]);
    assert.equal(t.changed,[36,41,370,2][i],"Unexpected code divergence "+t.name);
    assert.ok(!t.settings.assets);
    assert.ok(bindings[i].every(extra=>!t.settings.bindings.some(b=>b.name===extra.name)));
  }
  await smoke(false);
  const pending=[];
  try{
    for(const [i,t] of tasks.entries()){
      t.newVersion=await upload(t,i);
      assert.equal(await current(t.name),t.version);
      pending.push(t);
      await shift(t.name,t.newVersion);
      await verifyDeployment(t);
    }
    for(let i=1;;i++){
      try{await smoke(true);break;}
      catch(e){if(i>=8)throw e;await wait(3500);}
    }
    console.log("REPORT deploy verified",process.env.GITHUB_SHA);
  }catch(e){
    for(const t of pending.reverse()){
      try{
        const active=await current(t.name);
        if(active===t.newVersion)await shift(t.name,t.version);
        console.log("REPORT restore",t.name,await current(t.name),t.version);
      }catch{console.log("REPORT restore manual check required",t.name,t.version);}
    }
    throw e;
  }
}
