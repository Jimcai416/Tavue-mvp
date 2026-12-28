import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const account="abd99cc50e8bfb4f30371c3a4436da5f";
const endpoint="https://api.cloudflare.com/client/v4/accounts/"+account;

assert.equal(process.env.GITHUB_REF,"refs/heads/codex/tavue-console");
assert.equal(process.env.CI_VERIFIED,process.env.GITHUB_SHA);
const initial=[
  ["tavue-photo-review","46f03cda-051c-4aa1-bac2-fffa6f93a09a","photo-review.prod/index.js",["REVIEW_DB","REVIEW_AUTH_SECRET","REVIEW_EMAIL","REVIEW_TO","FAST_ADMIN","CONSOLE_DIRECTORY_TOKEN","CONSOLE_ANALYTICS_TOKEN","TAVUE_APPLE_SOURCE","TAVUE_APPLE_REPORTS"]]
];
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

const review="https://review.tavuelabs.com";
const fast="https://tavue-fast-scan.jimcai416.workers.dev";
const standard="https://dishlens-api.jimcai416.workers.dev";

const tasks=[];
for(const [name,version,bundle,required] of initial){
  assert.equal(await current(name),version);
  assert.equal((await api(name+"/versions")).items[0].id,version);
  assert.equal((await api(name+"/versions/"+version)).id,version);
  const settings=await api(name+"/settings");
  assert.ok(!settings.assets);
  for(const key of required)assert.ok(settings.bindings.some(b=>b.name===key),"Missing binding "+key);
  if(name==="tavue-photo-review"){
    assert.ok(settings.bindings.some(b=>b.name==="FAST_ADMIN"&&b.entrypoint==="FastAdmin"));
    assert.ok(settings.bindings.some(b=>b.name==="CONSOLE_ENABLED"&&b.text==="true"));
  }
  const parts=Array.from(await (await cf(name)).formData());
  assert.equal(parts.length,1);
  const [file,mod]=parts[0];
  const source=typeof mod==="string"?mod:await mod.text();
  const next=await readFile(process.env.RUNNER_TEMP+"/"+bundle,"utf8");
  const functions=src=>new Set([...src.matchAll(/^(?:async )?function ([a-zA-Z0-9_]+)/gm)].map(m=>m[1]));
  const missing=[...functions(source)].filter(n=>!functions(next).has(n));
  assert.deepEqual(missing,[]);
  console.log("REPORT baseline and rollback verified",name,version);
  tasks.push({name,version,settings,file,next});
}
async function smoke(after){
  for(const [url,status] of [
    [fast+"/health",200],[fast+"/fast-scan/allowance",401],[fast+"/admin/unlimited",404],
    [standard+"/health",200],[review+"/admin",303],[review+"/review",303],
    [review+"/review/login",200],[review+"/review/login?method=set",200],
    ...["main.js","photos","users","user","metrics","downloads","me","team","grant","unlimited"].map(path=>[review+"/admin/"+path,401])
  ]){
    const post=url.includes("/admin/")&&!url.endsWith(".js");
    const res=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(10000),
      ...(post?{method:"POST",headers:{origin:review,"content-type":"application/json"},body:"{}"}:{})});
    assert.equal(res.status,status,url);
    if(status===303)assert.equal(new URL(res.headers.get("location"),url).pathname,"/review/login");
    if(url===fast+"/health")assert.equal((await res.json()).configured,true);
    if(url===review+"/review/login"){
      const html=await res.text();
      assert.ok(html.includes("current-password")&&html.includes("?start=1"));
      assert.ok(html.includes("method=join"));
      assert.equal(html.includes("/review/login/language"),after);
    }
    if(url.endsWith("method=set"))assert.match(await res.text(),/minlength="10"/);
  }
  if(after){
    const en=await fetch(review+"/review/login",{headers:{cookie:"__Host-tavue-lang=en"}});
    assert.equal(en.headers.get("content-language"),"en");
    assert.match(await en.text(),/Sign in · Tavue Console/);
    const zh=await fetch(review+"/review/login",{headers:{cookie:"__Host-tavue-lang=zh"}});
    assert.match(await zh.text(),/登录 · Tavue 管理后台/);
    console.log("REPORT verified live Chinese and English login");
    const form=await fetch(review+"/review/login?method=join");
    assert.match(await form.text(),/name="invite"/);
    const blocked=await fetch(review+"/review/login/join",{method:"POST",headers:{origin:"https://foreign.invalid","content-type":"application/x-www-form-urlencoded"},body:""});
    assert.equal(blocked.status,403);
  }
  console.log("REPORT smoke",after?"after":"before","passed");
}
const bindings=[[]];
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
