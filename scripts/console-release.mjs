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
