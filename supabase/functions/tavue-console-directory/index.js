// Only a digest is provisioned here. The caller cannot choose the database, table or RPC.
const fingerprint = "REPLACE_ON_DEPLOY";
// A separate, deployment-only capability provisions the existing verified-email grants.
// Neither the hashes nor this capability are distributed to the web console.
const bootstrap = "REPLACE_BOOTSTRAP";
const grants = "REPLACE_GRANTS";
const json = (data, status) => Response.json(data,{status,headers:{"cache-control":"no-store"}});
export async function directory(req) {
  if(req.method!=="POST")return json({},405);
  const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization")||"")?.[1];
  if(!token)return json({},401);
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  const proof=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
  if(proof===bootstrap && req.headers.get("x-tavue-deploy")==="existing-grants")return json({grants},200);
  if(proof!==fingerprint)return json({},403);
  try {
    const {term,page_no,account_id}=await req.json();
    if(typeof term!=="string"||term.length>254||!Number.isInteger(page_no)||page_no<1||page_no>1000000||
      (account_id!==null&&!/^[0-9a-f]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(account_id)))return json({},400);
    const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const project=Deno.env.get("SUPABASE_URL");
    if(!key||project!=="https://rmklwaxofmdtwdxbfcht.supabase.co")return json({},503);
    const result=await fetch(project+"/rest/v1/rpc/tavue_console_users",{
      method:"POST",headers:{authorization:"Bearer "+key,apikey:key,"content-type":"application/json"},
      body:JSON.stringify({term,page_no,account_id}),redirect:"error",signal:AbortSignal.timeout(4500)
    });
    if(!result.ok)return json({},503);
    return json(await result.json(),200);
  } catch { return json({},503); }
}
Deno.serve(directory);
