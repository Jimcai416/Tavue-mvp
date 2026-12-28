const {Miniflare,convertV4MiniflareOptions=opt=>opt}=require("miniflare");
const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const {generateKeyPairSync,randomUUID}=require("node:crypto");
const origin="https://testing.invalid",email="owner@example.invalid";
const bundle=readFileSync(process.argv[2]+"/photo-review.prod/index.js","utf8");
// Use the built Worker and real local D1. Capture test mail only in this harness.
const worker=new Miniflare(convertV4MiniflareOptions({
  cf:false, compatibilityDate:"2026-12-03", modules:[
    {type:"ESModule",path:"probe.mjs",contents:`
      import app from "./bundle.mjs";
      export default { async fetch(req,env,ctx){
        if(new URL(req.url).pathname==="/test-cron") {
          await app.scheduled({},env,ctx);
          return new Response("done");
        }
        let message;
        const response=await app.fetch(req,{...env,FAST_ADMIN:{
          async status(){return {remaining:3,manual:0};},
          async setUnlimited(user,input){return {receipt:input};},
          async grant(user,input){return {receipt:input};}
        },REVIEW_EMAIL:{send:async mail=>{message=mail.text;}}},ctx);
        if(message)response.headers.set("x-test-otp",message.match(/[0-9]{8}/)[0]);
        return response;
      }}`},
    {type:"ESModule",path:"bundle.mjs",contents:bundle}
  ],
  outboundService:async req=>{
    const url=new URL(req.url);
    if(url.hostname==="api.cloudflare.com")return Response.json({data:[]});
    if(url.hostname==="rmklwaxofmdtwdxbfcht.supabase.co")return Response.json({total:1,users:[{email:"user@example.invalid",id:"11111111-1111-4111-8111-111111111111",verified:true}]});
    if(url.hostname!=="api.appstoreconnect.apple.com"||!req.headers.get("authorization")?.startsWith("Bearer "))return new Response(null,{status:403});
    const day=url.searchParams.get("filter[reportDate]");
    if(day!=="2026-12-27")return new Response(null,{status:404});
    const report="Apple Identifier\tProduct Type Identifier\tUnits\tBegin Date\tEnd Date\n6779275590\t1F\t3\t12/27/2026\t12/27/2026";
    return new Response(require("node:zlib").gzipSync(report),{headers:{"content-type":"application/a-gzip"}});
  },
  bindings:{CONSOLE_DIRECTORY_TOKEN:"test",CONSOLE_CF_ACCOUNT_ID:"b".repeat(32),CONSOLE_ANALYTICS_TOKEN:"test",
    SCAN_SUPABASE_ORIGIN:"https://rmklwaxofmdtwdxbfcht.supabase.co",SCAN_PRODUCTION_SUPABASE_ORIGIN:"https://rmklwaxofmdtwdxbfcht.supabase.co",
    TAVUE_APPLE_REPORTS:generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({format:"pem",type:"pkcs8"}),TAVUE_APPLE_SOURCE:JSON.stringify({start:"2026-12-01",rows:Array.from({length:26},()=>[1,2]),sample:{average:1,devices:3,date:"2026-12-26"},issuer:"a".repeat(36),kid:"ABCDEFGHIJ",vendor:"88442211"}),REVIEW_AUTH_MODE:"email",REVIEW_TO:email,REVIEW_FROM:"sender@example.invalid",
    REVIEW_AUTH_SECRET:"a".repeat(64),REVIEW_URL:origin+"/review",CONSOLE_ENABLED:"true",SCAN_ACCOUNT_CHANNEL:"production"},
  d1Databases:["REVIEW_DB"]
}));
(async()=>{
  try{
    const db=await worker.getD1Database("REVIEW_DB");
    for(const file of ["0001_contributions","0002_review_login","0003_account_photo_rewards"]){
      const sql=readFileSync("worker/src/photo-review/migrations/"+file+".sql","utf8");
      for(const s of sql.split(";").filter(t=>t.trim()))await db.prepare(s).run();
    }
    const post=(path,params,cookie="")=>worker.dispatchFetch(origin+"/review/login/"+path,{
      method:"POST",headers:{origin,cookie,"content-type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams(params).toString(),redirect:"manual"
    });
    const language=await post("language",{lang:"en",stage:"join"});
    assert.equal(language.status,303);
    assert.equal(language.headers.get("location"),"/review/login?method=join");
    const pref=language.headers.get("set-cookie").split(";")[0];
    assert.equal(pref,"__Host-tavue-lang=en");
    assert.equal((await post("language",{lang:"fr",stage:"join"})).status,400);
    for(const [query,phrase] of [["","Sign in"],["?method=join","Invite code"],["?method=set","Confirm password"],["?start=1","Send code"],["?method=setup","Send setup code"]]){
      const response=await worker.dispatchFetch(origin+"/review/login"+query,{headers:{cookie:pref}});
      assert.equal(response.headers.get("content-language"),"en");
      assert.ok((await response.text()).includes(phrase));
    }
    const start=await post("send",{email,purpose:"setup"});
    assert.equal(start.status,303);
    const form=await (await worker.dispatchFetch(origin+"/review/login?method=set")).text();
    assert.equal(form.match(/minlength="10"/g)?.length,2);
    assert.ok(form.includes("10–128"));
    const pass=randomUUID().slice(0,10);
    const short=pass.slice(0,9);
    const rejected=await post("set",{password:short,confirm:short,code:start.headers.get("x-test-otp")},
      start.headers.get("set-cookie").split(";")[0]);
    assert.equal(rejected.status,400);
    assert.ok((await rejected.text()).includes("10–128"));
    const saved=await post("set",{password:pass,confirm:pass,code:start.headers.get("x-test-otp")},
      start.headers.get("set-cookie").split(";")[0]);
    assert.equal(saved.status,303);
    assert.equal((await post("password",{email,password:"incorrect"})).status,401);
    const login=await post("password",{email,password:pass});
    assert.equal(login.status,303);
    assert.equal(new URL(login.headers.get("location"),origin).pathname,"/admin");
    const cookie=login.headers.get("set-cookie").match(/__Host-tavue-review=[a-f0-9]{64}/)[0];
    const english=await worker.dispatchFetch(origin+"/admin",{headers:{cookie:cookie+"; "+pref}});
    assert.match(await english.text(),/<html lang="en">/);
    console.log("REPORT check bilingual login, activation and console");
    const home=await worker.dispatchFetch(origin+"/admin",{headers:{cookie}});
    assert.equal(home.status,200);
    assert.ok((await home.text()).includes("/admin/main.js"));
    const report=(headers)=>worker.dispatchFetch(origin+"/admin/downloads",{method:"POST",headers:{"content-type":"application/json",origin,...headers},body:"{}"});
    assert.equal((await report({})).status,401);
    assert.equal((await report({cookie,origin:"https://other.invalid"})).status,403);
    const response=await report({cookie});
    assert.equal(response.status,200);
    assert.match(response.headers.get("cache-control"),/no-store/);
    const data=await response.json();
    assert.equal(data.first,26);assert.equal(data.repeat,52);
    assert.ok(!JSON.stringify(data).includes("88442211"));
    await worker.dispatchFetch(origin+"/test-cron");
    const after=await (await report({cookie})).json();
    assert.equal(after.state,"ok");
    assert.equal(after.first,29);
    assert.equal(after.repeat,52);
    for(const service of ["metrics","users"]){
      const res=await worker.dispatchFetch(origin+"/admin/"+service,{method:"POST",headers:{"content-type":"application/json",origin,cookie},body:"{}"});
      assert.equal(res.status,200,service);
    }
    const admin=(path,data={},session=cookie,site=origin)=>worker.dispatchFetch(origin+"/admin/"+path,{
      method:"POST",headers:{origin:site,cookie:session,"content-type":"application/json"},body:JSON.stringify(data)
    });
    const team=(body)=>admin("team",body);
    const list=async()=> (await (await team({action:"list"})).json());
    const member="editor@example.invalid",secret=randomUUID();
    const invite={email:member,action:"invite",role:"reviewer"};
    assert.equal((await admin("team",invite,cookie,"https://foreign.example")).status,403);
    assert.equal((await team({...invite,email:email.toUpperCase()})).status,409);
    assert.equal((await team({...invite,role:"owner"})).status,409);
    const issued=await (await team(invite)).json();
    assert.equal(issued.code.length,32);
    assert.equal((await team(invite)).status,409);
    const join={email:member,password:secret,confirm:secret,invite:issued.code};
    assert.equal((await post("join",{...join,email:"other@example.invalid"})).status,401);
    assert.equal((await post("join",join)).status,200);
    assert.equal((await post("join",join)).status,401);
    const memberCookie=async()=>{
      const result=await post("password",{email:member,password:secret});
      assert.equal(result.status,303);
      return result.headers.get("set-cookie").match(/__Host-tavue-review=[a-f0-9]{64}/)[0];
    };
    const reviewer=await memberCookie();
    assert.equal((await (await admin("me",{},reviewer)).json()).role,"reviewer");
    for(const key of ["users","team","user","metrics","downloads","grant","unlimited"])assert.equal((await admin(key,{role:"owner"},reviewer)).status,403,key);
    const photo=randomUUID();
    await db.prepare("INSERT INTO contributions(id,dish,restaurant,created_at) VALUES (?,?,?,?)").bind(photo,"Dish","Cafe",Date.now()).run();
    assert.equal((await admin("photos",{},reviewer)).status,200);
    const decide=()=>worker.dispatchFetch(origin+"/review/decision/"+photo,{method:"POST",headers:{cookie:reviewer,origin,accept:"application/json","content-type":"application/x-www-form-urlencoded"},body:"decision=approved"});
    assert.equal((await decide()).status,200);
    assert.equal((await decide()).status,409);
    assert.equal((await list()).history[0].actor,member);
    const firstMember=(await list()).members[0];
    assert.equal(firstMember.active,1);assert.ok(!("digest" in firstMember)&&!("invite" in firstMember));
    assert.equal((await team({...firstMember,action:"role",role:"analyst"})).status,200);
    assert.equal((await admin("me",{},reviewer)).status,401);
    assert.equal((await team({...firstMember,action:"remove"})).status,409);
    const reader=await memberCookie();
    for(const key of ["users","photos","grant","team","unlimited"])assert.equal((await admin(key,{},reader)).status,403);
    for(const key of ["metrics","downloads","totals"])assert.equal((await admin(key,{},reader)).status,200);
    assert.equal((await worker.dispatchFetch(origin+"/review",{headers:{cookie:reader}})).status,404);
    assert.equal((await team({...(await list()).members[0],action:"role",role:"admin"})).status,200);
    const manager=await memberCookie();
    assert.equal((await admin("users",{},manager)).status,200);
    assert.equal((await admin("team",invite,manager)).status,403);
    assert.equal((await admin("unlimited",{},manager)).status,403);
    const input={email:"user@example.invalid",id:"11111111-1111-4111-8111-111111111111",reason:"test",operation:randomUUID(),actor:member,enabled:true,expected:null};
    assert.equal((await admin("unlimited",input,manager)).status,403);
    assert.equal((await admin("unlimited",input,cookie,"https://bad.invalid")).status,403);
    assert.equal((await admin("unlimited",{...input,enabled:1})).status,400);
    assert.equal((await admin("unlimited",{...input,email:"changed@example.invalid"})).status,409);
    assert.equal((await (await admin("unlimited",input)).json()).receipt.actor,email);
    assert.equal((await (await admin("grant",{...input,actor:email,amount:3},manager)).json()).receipt.actor,member);
    const reissued=await (await team({...(await list()).members[0],action:"reissue"})).json();
    assert.equal((await admin("users",{},manager)).status,401);
    assert.equal((await post("password",{email:member,password:secret})).status,401);
    assert.equal((await post("join",{...join,invite:reissued.code})).status,200);
    const live=await memberCookie();
    assert.equal((await team({...(await list()).members[0],action:"remove"})).status,200);
    assert.equal((await admin("me",{},live)).status,401);
    const final=await list();
    assert.equal(final.members.length,0);
    assert.equal(final.history.length,8);
    assert.ok(!JSON.stringify(final).includes(issued.code));
    console.log("REPORT check owner protection, team invite, replay, roles, audit, reset, revocation, CSRF and legacy review");
    const reset=await post("send",{email,purpose:"setup"});
    const replacement=randomUUID().slice(0,10);
    assert.equal((await post("set",{password:replacement,confirm:replacement,code:reset.headers.get("x-test-otp")},
      reset.headers.get("set-cookie").split(";")[0])).status,303);
    assert.equal((await report({cookie})).status,401);
    assert.equal((await post("password",{email,password:pass})).status,401);
    assert.equal((await post("password",{email,password:replacement})).status,303);
    console.log("REPORT check rejected 9, accepted 10 on setup and reset, previous password and session revoked");
    console.log("REPORT check user and scan requests from production bundle");
    console.log("REPORT check signed scheduled fetch, gzip and D1 import on built Worker");
    console.log("REPORT check private Apple summary, anonymous and cross-origin requests");
    console.log("REPORT check built Worker password provisioning, D1 and authenticated admin HTML");
  }finally{await worker.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
