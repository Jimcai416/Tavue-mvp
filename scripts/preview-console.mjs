import { readFile, writeFile } from "node:fs/promises";
import { shell, styles, script } from "../worker/src/photo-review/console-ui.mjs";

function preview(images) {
  const now=Date.now(), today=Math.floor(now/86400000);
  const users=["Alex Morgan","Clara Wu","Mika Tanaka","Luca Rossi","Emma Chen","Noah Park","Grace Lee","Hugo Martin","Amelia Bell","Oliver White","Robin Li","Leo Miller"].map((nickname,i)=>({
    id:crypto.randomUUID(), nickname, email:nickname.toLowerCase().replace(" ",".")+"@example.com", verified:true,
    created_at:now-(i+1)*43200000, last_sign_in_at:now-(i+1)*1750000,
    fast:{unlimited:i===1,remaining:[0,3,1,2][i%4],dailyLimit:3,manual:i===3?5:0,photoEnabled:true,photo:i===2?1:0,resetAt:(today+1)*86400000,history:i===3?[{actor:"admin@example.com",created:now-3600000,amount:5,reason:"体验反馈"}]:[]}
  }));
  const photos=["Katsudon","Arancini","Chawanmushi","Tteokbokki","Tartiflette"].map((dish,i)=>({
    dish,restaurant:["Kumo · London","Osteria Verde · Milano","Hana · Osaka","Seoul Table · Paris","Le Chalet · Avoriaz"][i],id:i,status:i===4?"approved":"pending",created_at:now-(i+1)*3300000,reviewed_at:now-1230000
  }));
  const seen=new Set(),members=[];
  return {
    image:i=>images[i],
    async call(route,b){
      if(route==="team"){
        if(b.action==="list")return {owner:"owner@example.com",members,history:[]};
        if(b.action==="invite"){members.push({...b,expires:now+86400000});return {email:b.email,code:"demo"};}
        if(b.action==="remove")members.splice(members.findIndex(m=>m.email===b.email),1);
        return {};
      }
      if(route==="downloads")return {first:40,repeat:2,through:"2026-12-03",since:"2026-12-01",state:"snapshot",sample:{date:"2026-12-03",average:6,devices:8},days:[1,2,3].map((i)=>({day:"2026-12-0"+i,first:[10,18,12][i-1],repeat:i===1?0:1}))};
      if(route==="metrics"){
        const data=[];
        for(let i=0;i<b.days;i++){
          const day=new Date((today-i)*86400000).toISOString().slice(0,10);
          ["ios","android","web","other"].forEach((platform,j)=>{
            const scans=Math.round(([85,129,77,106,62,70,41][i%7]+i%4*3)*[.66,.23,.09,.02][j]);
            data.push({day,platform,scans,duration:scans*(13700+800*j),event:"scan_completed"},{day,platform,scans:Math.round(scans/18),event:"scan_failed"});
          });
        }
        return {today,data};
      }
      if(route==="users"){
        const matches=users.filter(u=>(u.nickname+u.id+u.email).toLowerCase().includes((b.term||"").toLowerCase()));
        const start=((b.page||1)-1)*10;
        return {users:matches.slice(start,start+10),total:matches.length};
      }
      if(route==="photos"){
        const counts={};for(const p of photos)counts[p.status]=(counts[p.status]||0)+1;
        return {photos:photos.filter(p=>p.status===(b.status||"pending")),counts};
      }
      if(route==="decision"){
        const p=photos.find(p=>p.id===b.id);
        if(p.status!=="pending")throw Error("changed");
        Object.assign(p,{status:b.decision,review_note:b.note,reviewed_at:Date.now()});return {};
      }
      const u=users.find(u=>u.id===b.id);
      if(route==="user")return u;
      if(route==="unlimited"){u.fast.unlimited=b.enabled;return {};}
      if(route==="grant"&&!seen.has(b.operation)){
        seen.add(b.operation);u.fast.manual+=b.amount;
        u.fast.history.unshift({amount:b.amount,reason:b.reason,actor:"admin@example.com",created:Date.now()});
      }
      return {};
    }
  };
}
const images=await Promise.all(["katsudon","arancini","chawanmushi","tteokbokki","tartiflette"].map(async name=>
  "data:image/jpeg;base64,"+(await readFile(new URL("../assets/dishes/"+name+".jpg",import.meta.url))).toString("base64")));
const code=script.slice(0,-2)+"(("+preview.toString()+")("+JSON.stringify(images)+"))";
const html=shell.replace('<link rel="stylesheet" href="/admin/main.css">',()=>'<style>'+styles+'</style>')
  .replace('<script src="/admin/main.js"></script>',()=>'<script>'+code+'</script>');
await writeFile(process.argv[2]||"Tavue-Console.html",html);
