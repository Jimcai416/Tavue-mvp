import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
test("directory checks credentials before RPC, isolates deployment scope and limits request fields",async()=>{
  const key="a".repeat(64), setup="b".repeat(64);
  const hash=v=>createHash("sha256").update(v).digest("hex");
  const source=(await readFile(new URL("../supabase/functions/tavue-console-directory/index.js",import.meta.url),"utf8"))
    .replace("REPLACE_ON_DEPLOY",hash(key)).replace("REPLACE_BOOTSTRAP",hash(setup));
  let calls=0;
  const get=async(url,init)=>{
    assert.equal(url,"https://rmklwaxofmdtwdxbfcht.supabase.co/rest/v1/rpc/tavue_console_users");
    assert.deepEqual(JSON.parse(init.body),{term:"",page_no:1,account_id:null});
    calls++;return Response.json({total:0,users:[]});
  };
  let handler;
  new Function("Deno","fetch",source.replace("export async","async"))({
    serve:fn=>{handler=fn},env:{get:name=>name==="SUPABASE_URL"?"https://rmklwaxofmdtwdxbfcht.supabase.co":"test"}
  },get);
  const send=(token,page_no=1,scope="")=>handler(new Request("https://example.test",{method:"POST",
    headers:{authorization:"Bearer "+token,"x-tavue-deploy":scope},body:JSON.stringify({term:"",page_no,account_id:null,admin:true})}));
  assert.equal((await send("")).status,401);
  assert.equal((await send("c".repeat(64))).status,403);
  assert.equal((await send(setup)).status,403);
  assert.equal((await send(key,0)).status,400);
  assert.equal((await send(setup,1,"existing-grants")).status,200);
  assert.equal(calls,0);
  assert.equal((await send(key)).status,200);assert.equal(calls,1);
});