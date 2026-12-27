import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const account="abd99cc50e8bfb4f30371c3a4436da5f";
const api="https://api.cloudflare.com/client/v4/accounts/"+account;
const cf=async(path,opts={})=>{
  const r=await fetch(api+"/workers/scripts/"+path,{headers:{authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN},redirect:"error",...opts});
  if(!r.ok)throw Error(path+" "+r.status+" "+(await r.json().catch(()=>({}))).errors?.map(e=>e.code));
  return r;
};
const get=async path=>(await (await cf(path)).json()).result;
const hash=s=>createHash("sha256").update(s).digest("hex");
const apps=await (await fetch(api+"/workers/scripts",{headers:{authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN}})).json();
console.log("REPORT scanners", apps.result?.map(x=>x.id).filter(x=>x.includes("scan")||x.includes("review")).join(","));
for(const name of ["tavue-fast-scan-prod-state","tavue-fast-scan","tavue-photo-review","dishlens-api"]){
  const {deployments}=await get(name+"/deployments");
  const {items}=await get(name+"/versions");
  const v=deployments[0].versions;
  console.log("REPORT versions",name,JSON.stringify(v),"latest",items[0].id,"created",items[0].metadata.created_on);
  const s=await get(name+"/settings");
  console.log("REPORT config",name,s.compatibility_date,s.bindings.map(x=>x.name+"/"+x.type).join(","));
  for(const b of s.bindings.filter(x=>["SCAN_ACCOUNT_CHANNEL","REVIEW_AUTH_MODE","SCAN_PHOTO_REWARDS","REVIEW_ACCOUNT_REWARDS","SCAN_ACCOUNT_STATE","REVIEW_DB","SCAN_SUPABASE_ORIGIN","ANALYTICS"].includes(x.name)))console.log("REPORT selected",JSON.stringify(b));
  const code=await cf(name);
  console.log("REPORT rollback",name, (await get(name+"/versions/"+v[0].version_id)).id===v[0].version_id);
  if(code.headers.get("content-type")?.includes("multipart")){
    for(const [key,mod] of await code.formData()){
      const text=typeof mod==="string"?mod:await mod.text();
      console.log("REPORT module",key,text.length,hash(text),["ScanAccountStageState","ScanCoordinator","SCAN_UNLIMITED_EMAIL_SHA256S","x-scan-unmetered","review_sessions","manual_grant","carte_beta_events","scan_completed"].filter(x=>text.includes(x)).join(","));
    }
  } else console.log("REPORT type",code.headers.get("content-type"));
}
for(const [url,status] of [["https://review.tavuelabs.com/review",303],["https://review.tavuelabs.com/review/login",200],["https://review.tavuelabs.com/admin",404],["https://tavue-fast-scan.jimcai416.workers.dev/health",200],["https://tavue-fast-scan.jimcai416.workers.dev/fast-scan/allowance",401],["https://dishlens-api.jimcai416.workers.dev/health",200]]){
  const r=await fetch(url,{redirect:"manual"});
  console.log("REPORT health",url,r.status,status===r.status);
}
const since=Math.floor(Date.now()/86400000-6)*86400;
const r=await fetch(api+"/analytics_engine/sql",{method:"POST",headers:{authorization:"Bearer "+process.env.CONSOLE_ANALYTICS_TOKEN},
body:`SELECT formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC') AS day,
      blob2 AS platform, blob1 AS event, SUM(_sample_interval) AS scans,
      SUM(double2 * _sample_interval) AS duration
      FROM carte_beta_events WHERE timestamp >= toDateTime(${since})
      AND blob1 IN ('scan_completed','scan_failed')
      GROUP BY day, platform, event ORDER BY day FORMAT JSON`});
if(!r.ok)throw Error("Analytics "+r.status+" "+(await r.text()).slice(0,180));
const {data}=await r.json();
console.log("REPORT analytics",data.length,data.reduce((a,x)=>a+Number(x.scans),0));
