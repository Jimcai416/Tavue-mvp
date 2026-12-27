import { createHash, createHmac } from 'node:crypto';
const hash=s=>createHash("sha256").update(s).digest("hex");
const derive=(secret,scope)=>{
  if(!secret||secret.length<24)throw Error("Missing runtime credential");
  return createHmac("sha256",secret).update("Tavue console v1 / rmklwaxofmdtwdxbfcht / "+scope).digest("hex");
};
export const directoryKey=derive(process.env.CONSOLE_ANALYTICS_TOKEN,"directory");
export const deploymentKey=derive(process.env.CLOUDFLARE_API_TOKEN,"existing-grants");
if(process.argv[2]==="fingerprints")console.log("REPORT fingerprint",hash(directoryKey),hash(deploymentKey));
