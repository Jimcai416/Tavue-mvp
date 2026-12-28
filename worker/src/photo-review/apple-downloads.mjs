// Only aggregate Tavue downloads leave the report parser. Never persist TSV or a bearer token.
const app = "6779275590";
const DAY = 86400000;
const iso = ms => new Date(ms).toISOString().slice(0,10);
const add = (day,n) => iso(Date.parse(day)+n*DAY);
const count = n => Number.isSafeInteger(n) && n >= 0;
export function source(value) {
  const s = JSON.parse(value);
  if (!/^[A-Z0-9]{10}$/.test(s.kid) || !/^[0-9a-f-]{36}$/.test(s.issuer) ||
      !/^\d{6,12}$/.test(s.vendor) || s.start !== "2026-12-01" ||
      !Array.isArray(s.rows) || s.rows.length !== 26 ||
      !s.rows.every(r=>Array.isArray(r)&&r.length===2&&r.every(count)) ||
      s.sample?.date !== add(s.start,s.rows.length-1) ||
      !count(s.sample.devices) || !count(s.sample.average)) throw Error("Invalid Apple configuration");
  return s;
}
const url64 = s => btoa(s).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
export async function authorize(s,pem) {
  const bytes = Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----|\s/g,"")),c=>c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8",bytes,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const now = Math.floor(Date.now()/1000);
  const plain = url64(JSON.stringify({alg:"ES256",kid:s.kid,typ:"JWT"}))+"."+
    url64(JSON.stringify({iss:s.issuer,iat:now-15,exp:now+300,aud:"appstoreconnect-v1"}));
  const sig = await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(plain));
  return "Bearer "+plain+"."+url64(String.fromCharCode(...new Uint8Array(sig)));
}
export function summarize(text,day) {
  const [header,...rows] = text.replace(/^\uFEFF/,"").trimEnd().split(/\r?\n/);
  const fields = header.split("\t").map(x=>x.trim().toLowerCase());
  const indexes = ["apple identifier","product type identifier","units","begin date","end date"].map(k=>fields.indexOf(k));
  if(indexes.includes(-1)||!rows.length)throw Error("Unexpected Apple format");
  const [y,m,d]=day.split("-");
  const expected=m+"/"+d+"/"+y;
  let first=0, repeat=0;
  for(const line of rows){
    if(!line.trim())continue;
    const f=line.split("\t");
    const [id,kind,quantity,start,end]=indexes.map(i=>f[i]?.trim());
    if(!id||start!==expected||end!==expected)throw Error("Wrong Apple report date");
    if(id!==app)continue;
    if(!/^-?\d+$/.test(quantity)||!Number.isSafeInteger(+quantity))throw Error("Invalid units");
    if(+quantity<=0)continue;
    if(["1","1T","1F"].includes(kind))first+=+quantity;
    if(["3","3F","3T"].includes(kind))repeat+=+quantity;
  }
  return {day,first,repeat};
}
export async function fetchReport(s,authorization,day,transport=fetch) {
  const url=new URL("https://api.appstoreconnect.apple.com/v1/salesReports");
  for(const [key,v] of Object.entries({vendorNumber:s.vendor,frequency:"DAILY",reportType:"SALES",
    reportSubType:"SUMMARY",reportDate:day,version:"1_0"}))url.searchParams.set("filter["+key+"]",v);
  // Compatibility date predates redirect:error. Keep authorization on the original host.
  const r=await transport(url,{redirect:"manual",headers:{authorization,accept:"application/a-gzip"},signal:AbortSignal.timeout(10000)});
  if(r.status===404)return null;
  if(!r.ok)throw Error("Apple HTTP "+r.status);
  const buf=new Uint8Array(await r.arrayBuffer());
  if(buf.length>8000000)throw Error("Apple response too large");
  const stream=new Response(buf).body;
  const body=buf[0]===31&&buf[1]===139?stream.pipeThrough(new DecompressionStream("gzip")):stream;
  const reader=body.getReader(),decoder=new TextDecoder();
  let total=0, text="";
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    total+=value.length;
    if(total>16000000){await reader.cancel();throw Error("Report too large");}
    text+=decoder.decode(value,{stream:true});
  }
  return summarize(text+decoder.decode(),day);
}

async function ensure(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS console_apple_day (day TEXT PRIMARY KEY, first_count INTEGER NOT NULL, repeat_count INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS console_apple_check (singleton INTEGER PRIMARY KEY, checked INTEGER NOT NULL, state TEXT NOT NULL, cursor_day TEXT)")
  ]);
}
export async function syncApple(env,now=Date.now(),transport=fetch) {
  if(!env.TAVUE_APPLE_REPORTS||!env.TAVUE_APPLE_SOURCE||env.CONSOLE_ENABLED!=="true")return;
  const db=env.REVIEW_DB;
  await ensure(db);
  const lock=await db.prepare("INSERT INTO console_apple_check VALUES(1,?,'running',NULL) ON CONFLICT(singleton) DO UPDATE SET checked=excluded.checked,state='running' WHERE checked < ? OR (state='failed' AND checked < ?) RETURNING singleton,cursor_day")
    .bind(now,now-3*3600000+1000,now-9*60000).first();
  if(!lock)return;
  const finish=(state,cursor=lock.cursor_day)=>db.prepare("UPDATE console_apple_check SET state=?,cursor_day=? WHERE singleton=1 AND checked=?").bind(state,cursor,now).run();
  let step="configuration";
  try{
    const s=source(env.TAVUE_APPLE_SOURCE);
    step="sign";
    const token=await authorize(s,env.TAVUE_APPLE_REPORTS);
    step="cursor";
    const last=(await db.prepare("SELECT max(day) AS day FROM console_apple_day").first()).day||s.sample.date;
    const end=iso(now-DAY);
    const start=[add(s.sample.date,1),add(lock.cursor_day||last,-4),iso(now-364*DAY)].sort().pop();
    const writes=[];
    let cursor=lock.cursor_day;
    for(let d=start,i=0;d<=end&&i<12;d=add(d,1),i++){
      step="fetch";
      const row=await fetchReport(s,token,d,transport);
      cursor=d;
      if(row)writes.push(db.prepare("INSERT INTO console_apple_day VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET first_count=excluded.first_count,repeat_count=excluded.repeat_count")
        .bind(d,row.first,row.repeat));
    }
    step="persist";
    if(writes.length)await db.batch(writes);
    await finish(writes.length?"ok":"waiting",cursor);
  }catch(e){
    console.warn("Apple failure class",step,e.name,/^Apple HTTP [0-9]+$/.test(e.message)?e.message:"internal");
    await finish("failed");
    throw Error("Apple download sync failed");
  }
}
export async function appleStats(env) {
  const s=source(env.TAVUE_APPLE_SOURCE);
  const {devices,average,date}=s.sample;
  const days=s.rows.map(([first,repeat],i)=>({day:add(s.start,i),first,repeat}));
  let checked=null,state="snapshot",missing=0;
  if(env.TAVUE_APPLE_REPORTS){
    const db=env.REVIEW_DB;
    await ensure(db);
    const info=await db.prepare("SELECT checked,state FROM console_apple_check WHERE singleton=1").first();
    state=info?.state||"waiting";
    checked=info?.checked||null;
    const {results}=await db.prepare("SELECT day,first_count AS first,repeat_count AS repeat FROM console_apple_day WHERE day>? ORDER BY day").bind(date).all();
    for(const row of results){
      missing+=(Date.parse(row.day)-Date.parse(days.at(-1).day))/DAY-1;
      days.push(row);
    }
  }
  const first=days.reduce((n,r)=>n+r.first,0),repeat=days.reduce((n,r)=>n+r.repeat,0);
  return {first,repeat,since:s.start,through:days.at(-1).day,checked,state,missing,
    sample:{date,devices,average},days:days.slice(-30)};
}
