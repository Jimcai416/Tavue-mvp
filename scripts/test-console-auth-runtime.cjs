const {Miniflare,convertV4MiniflareOptions=opt=>opt}=require("miniflare");
const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const origin="https://testing.invalid",email="owner@example.invalid";
const bundle=readFileSync(process.argv[2]+"/photo-review.prod/index.js","utf8");
// Use the built Worker and real local D1. Capture test mail only in this harness.
const worker=new Miniflare(convertV4MiniflareOptions({
  cf:false, compatibilityDate:"2026-12-03", modules:[
    {type:"ESModule",path:"probe.mjs",contents:`
      import app from "./bundle.mjs";
      export default { async fetch(req,env,ctx){
        let message;
        const response=await app.fetch(req,{...env,REVIEW_EMAIL:{send:async mail=>{message=mail.text;}}},ctx);
        if(message)response.headers.set("x-test-otp",message.match(/[0-9]{8}/)[0]);
        return response;
      }}`},
    {type:"ESModule",path:"bundle.mjs",contents:bundle}
  ],
  bindings:{REVIEW_AUTH_MODE:"email",REVIEW_TO:email,REVIEW_FROM:"sender@example.invalid",
    REVIEW_AUTH_SECRET:"a".repeat(64),REVIEW_URL:origin+"/review",CONSOLE_ENABLED:"true",SCAN_ACCOUNT_CHANNEL:"production"},
  d1Databases:["REVIEW_DB"]
}));
(async()=>{
  try{
    const db=await worker.getD1Database("REVIEW_DB");
    const sql=readFileSync("worker/src/photo-review/migrations/0002_review_login.sql","utf8");
    for(const s of sql.split(";").filter(t=>t.trim()))await db.prepare(s).run();
    const post=(path,params,cookie="")=>worker.dispatchFetch(origin+"/review/login/"+path,{
      method:"POST",headers:{origin,cookie,"content-type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams(params).toString(),redirect:"manual"
    });
    const start=await post("send",{email,purpose:"setup"});
    assert.equal(start.status,303);
    const pass=randomUUID();
    const saved=await post("set",{password:pass,confirm:pass,code:start.headers.get("x-test-otp")},
      start.headers.get("set-cookie").split(";")[0]);
    assert.equal(saved.status,303);
    assert.equal((await post("password",{email,password:"incorrect"})).status,401);
    const login=await post("password",{email,password:pass});
    assert.equal(login.status,303);
    assert.equal(new URL(login.headers.get("location"),origin).pathname,"/admin");
    const cookie=login.headers.get("set-cookie").match(/__Host-tavue-review=[a-f0-9]{64}/)[0];
    const home=await worker.dispatchFetch(origin+"/admin",{headers:{cookie}});
    assert.equal(home.status,200);
    assert.ok((await home.text()).includes("/admin/main.js"));
    console.log("REPORT check built Worker password provisioning, D1 and authenticated admin HTML");
  }finally{await worker.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
