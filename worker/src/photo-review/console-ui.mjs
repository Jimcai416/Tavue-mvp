export const shell = `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tavue · 管理后台</title><link rel="stylesheet" href="/admin/main.css"></head>
<body><aside><div class="brand">Tavue<span>.</span></div>
<nav aria-label="主要功能"></nav><form id="logout" method="post" action="/review/logout"><button>退出登录</button></form>
</aside><main><header><div><div class="eyebrow" id="context"></div><h1></h1></div>
<div class="tools"><small id="time"></small><button id="reload" aria-label="刷新数据"></button></div></header>
<div id="canvas" aria-live="polite">正在读取数据…</div></main>
<dialog><div class="row"><h2 id="title"></h2><button id="close" aria-label="关闭">×</button></div><div id="detail"></div></dialog>
<div role="status" id="toast" hidden></div>
<script src="/admin/main.js"></script></body></html>`;
export const styles = `*{box-sizing:border-box}
:root{--bg:#f8f7f3;--ink:#272722;--muted:#68665e;--rust:#a64025;--line:#e7e4db;--soft:#f7e9e0;--green:#336854;--card:#fffefa}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
button,select,input,textarea{font:inherit;color:inherit}button,select{cursor:pointer}button,input,select,textarea{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:9px 14px;min-height:41px}
button{display:inline-flex;align-items:center;justify-content:center;gap:7px;font-weight:550;transition:background .15s}
button:hover,select:hover{background:#f5f2eb}button:disabled{opacity:.45;cursor:default}
:focus-visible{outline:3px solid #d47956;outline-offset:2px}svg{display:block}button svg,.ico{width:19px;height:19px;flex:none}
aside{position:fixed;inset:0 auto 0 0;width:210px;background:#f2f0e9;border-right:1px solid var(--line);display:flex;flex-direction:column;padding:35px 17px 26px;gap:54px}
.brand{font:bold 39px/.95 Georgia,serif;letter-spacing:-2.4px;padding-left:15px}.brand span{color:var(--rust)}
nav{display:grid;gap:6px}nav button,#logout button{border:0;background:none;color:#625e54;justify-content:flex-start;gap:13px;padding:13px 15px}
nav button[aria-current],nav button:hover,#logout button:hover{background:var(--card);color:var(--rust)}
nav b{margin-left:auto;color:var(--rust);font-size:12px}
#logout{margin-top:auto;display:flex;flex-wrap:wrap;align-items:center}.setup{color:var(--muted);font-size:13px;text-decoration:none;padding:10px 12px}.setup:hover{text-decoration:underline}main{margin-left:210px;padding:36px clamp(22px,4.2vw,80px) 60px;max-width:1580px}
header,.row,.tools,.bar,.actions,.person,.legend{display:flex;align-items:center;justify-content:space-between;gap:12px}header{margin-bottom:26px}
.eyebrow{color:var(--rust);font-weight:650;font-size:11px;letter-spacing:1.5px}
h1,h2,h3,p{margin:0}h1{font-size:29px;letter-spacing:-.8px;margin-top:4px}h2{font-size:17px;font-weight:650}h3{font-size:15px}
small,.muted,time{color:var(--muted);font-size:13px}small{display:block}#reload,#close{width:41px;padding:0}#close{font-size:23px}
.cards,.split,.gallery,.balances{display:grid;gap:17px}.cards{grid-template-columns:repeat(4,1fr)}.split{grid-template-columns:minmax(0,1.85fr) minmax(275px,1fr);margin-top:18px}
.panel,.stat,article{background:var(--card);border:1px solid var(--line);border-radius:17px;overflow:hidden;box-shadow:0 2px 3px #38230a03}
.panel,.stat{padding:22px 24px}.stat{display:flex;flex-direction:column;gap:7px;align-items:stretch;text-align:left;min-width:0}.stat .row{color:#5d5a51;font-weight:550}.stat svg{color:var(--rust)}
.stat strong{font:550 34px/1.2 "Segoe UI",sans-serif;letter-spacing:-1.3px}.stat small{font-size:12px;font-weight:400}.stat:last-child{background:#faede4;border-color:#eedcd1;color:var(--rust)}
.seg{display:flex;gap:4px;background:#f3f1eb;padding:3px;border-radius:10px}
.seg button{background:none;font-size:13px;border:0;min-height:30px;padding:5px 11px;border-radius:8px;color:#69665d}.seg .on{background:var(--card);box-shadow:0 1px 4px #28241416;color:var(--ink)}
.panel>.row:first-child{margin-bottom:15px}.plain{border:0;background:none;color:var(--rust);padding:4px;min-height:30px;font-size:13px}
.chart{width:100%;height:auto;overflow:visible;margin:12px 0 5px}.chart text{font:12px "Segoe UI",sans-serif;fill:#736f65}
.legend{justify-content:flex-start;gap:20px;color:var(--muted);font-size:12px}.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--rust);margin-right:6px}.dot.fail{background:#bc9b61}
.platforms{display:flex;flex-direction:column;justify-content:space-evenly;gap:16px;margin:20px 0}.platforms svg{width:100%;margin-top:8px}
.list{display:grid}.list button,.line{border:0;background:none;border-radius:0;width:100%;padding:14px 0;text-align:left;display:flex;gap:12px;align-items:center;justify-content:space-between}
.list button+button,.line+.line{border-top:1px solid var(--line)}.list button:hover{background:var(--bg)}
.person{justify-content:flex-start;min-width:0}.person>span:last-child,.clip{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.person small{overflow:hidden;text-overflow:ellipsis}
.avatar{display:grid;place-items:center;background:#eee9dd;border-radius:50%;flex:none;width:36px;height:36px;color:#685641;font:600 15px Georgia,serif}
.list button:nth-child(even) .avatar{background:#e4ede8;color:var(--green)}
.list img{width:52px;height:47px;border-radius:9px;object-fit:cover;flex:none}
.tag{display:inline-block;background:#eaf1eb;color:var(--green);font-size:12px;padding:4px 9px;border-radius:7px;white-space:nowrap}.warn{background:var(--soft);color:var(--rust)}.dim{background:#f2f1ec;color:var(--muted)}
.empty{text-align:center;color:var(--muted);padding:50px 12px}
.bar{margin:0 0 18px;flex-wrap:wrap}.search{display:flex;gap:9px;flex:1;max-width:515px}.search input{flex:1;min-width:0}
.primary,.primary:hover{background:var(--rust);border-color:var(--rust);color:white}.primary:hover{background:#89331c}
.users .rowitem{display:grid;grid-template-columns:minmax(165px,1.8fr) 1fr .65fr .65fr 1fr 20px;gap:14px;align-items:center}.heading{font-size:12px;color:var(--muted);padding-bottom:13px;border-bottom:1px solid var(--line)}
.pager{display:flex;justify-content:center;align-items:center;gap:15px;margin-top:20px}
.gallery{grid-template-columns:repeat(3,minmax(0,1fr))}.thumb{display:block;width:100%;padding:0;border:none}.thumb img{width:100%;aspect-ratio:1.6;object-fit:cover;display:block}
article section{padding:16px 18px;overflow-wrap:anywhere}article small{margin:4px 0}.actions{margin-top:15px}.actions button{flex:1}
dialog{border:none;color:var(--ink);background:var(--card);width:min(95%,510px);padding:24px;border-radius:20px;max-height:92dvh;box-shadow:0 20px 100px #15100d26;overflow-wrap:anywhere}
dialog::backdrop{background:#231c1580}dialog>.row{margin-bottom:17px}dialog img{max-height:46dvh;width:100%;object-fit:contain;border-radius:10px;background:var(--bg)}
.balances{grid-template-columns:repeat(3,1fr);gap:8px;margin:18px 0}.balances section{background:var(--bg);border-radius:11px;padding:13px}.balances strong{font-size:21px}
label{display:grid;gap:6px;margin-top:14px}textarea,input{min-width:0}.wide{margin-top:14px;width:100%}hr{margin:20px 0;border:0;border-top:1px solid var(--line)}
#toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);border-radius:12px;background:#292b25;color:white;padding:13px 19px;z-index:10;width:max-content;max-width:92vw}
.error{margin-top:10px;color:var(--rust)}.foot{font-size:12px;margin-top:14px;color:var(--muted)}
@media(max-width:1100px){aside{width:176px;padding-inline:11px}main{margin-left:176px;padding:28px 22px}.panel,.stat{padding:17px}.split{grid-template-columns:minmax(0,1.5fr) minmax(245px,1fr)}.gallery{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:900px){aside{position:static;width:auto;flex-direction:row;align-items:center;justify-content:space-between;border:0;padding:16px 20px;gap:10px}.brand{font-size:30px;padding:0}nav{display:flex}nav button,#logout button{padding:9px;gap:6px}#logout{margin:0}main{margin:0}.cards,.split{gap:12px}.stat strong{font-size:28px}.users .rowitem{grid-template-columns:minmax(135px,1.5fr) 1fr .6fr .6fr 1fr 16px}}
@media(max-width:720px){aside{flex-wrap:wrap;padding:15px 16px 10px}nav{order:3;width:100%}nav button{justify-content:center;flex:1;font-size:13px;gap:4px;padding:7px 2px}nav b{margin:0}nav svg{width:16px}main{padding:21px 14px 36px}h1{font-size:24px}header{margin-bottom:18px}.cards,.gallery{grid-template-columns:repeat(2,minmax(0,1fr))}.split{grid-template-columns:1fr;margin-top:12px}.stat,.panel{padding:15px}.stat .row{gap:3px;font-size:13px}.tools{gap:7px}.tools small{font-size:11px}.chart text{font-size:17px}.users .rowitem{display:flex}.desktop{display:none}.users .heading{display:none}.search{flex-basis:100%}.seg button{padding:6px 9px}.gallery{gap:10px}article section{padding:11px}article .actions{gap:5px}article .actions button{padding:7px 3px}.bar{gap:8px}.balances section{padding:9px}dialog{padding:18px}.tag{font-size:11px}#toast{bottom:15px}}
.apple{margin-top:18px}.appleBody{display:grid;grid-template-columns:1.2fr 1fr;gap:32px;align-items:center}.appleNumbers,.bars{display:flex;justify-content:space-between;gap:4px}.appleNumbers strong{display:block;font-size:clamp(22px,2.1vw,32px);font-weight:600;letter-spacing:-1px;margin-top:3px}.appleNumbers>div:first-child strong{color:var(--green)}.bars span{flex:1;min-width:0}.bars svg{display:block}.sync{margin-top:15px;padding-top:12px;border-top:1px solid var(--line)}.sync summary{color:var(--rust);cursor:pointer;font-size:13px;padding:8px 0 0}.daily{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;font-size:13px;text-align:right;font-variant-numeric:tabular-nums}.daily>*{border-bottom:1px solid var(--line);padding:7px 0}.daily>:nth-child(4n+1){text-align:left}@media(max-width:960px){.appleBody{grid-template-columns:1fr;gap:16px}.bars{gap:2px}.apple h2{font-size:16px}.apple small{font-size:12px}}
.teamlist{max-width:900px}.teamlist .panel{margin-bottom:16px}.teamlist .line{gap:10px}.teamlist .line>div{min-width:0;overflow-wrap:anywhere}.teamlist .line>button{flex:none}
summary{cursor:pointer;font-weight:550}.log{font-size:14px;overflow-wrap:anywhere}.log .line{align-items:flex-start}.log small{margin-top:3px}
.roles{display:grid;gap:10px;margin:18px 0}.roles label{margin:0;display:flex;align-items:center;gap:10px;cursor:pointer;padding:12px;border:1px solid var(--line);border-radius:12px}.roles label:has(:checked){border-color:var(--rust);background:var(--soft)}.roles input{accent-color:var(--rust);min-height:18px;width:18px}
.danger{color:var(--rust)}.teamlist .tag{margin-right:6px}.access{display:flex;gap:10px;flex-wrap:wrap;margin:16px 0}.access button{flex:1;white-space:nowrap}.code{font:15px monospace;width:100%}.line b{flex:none}.stat strong{font-variant-numeric:tabular-nums}.stat small:empty,.eyebrow:empty{display:none}
@media(max-width:1050px){nav button,#logout button{font-size:14px}.setup{padding:6px}}
@media(max-width:900px){aside{flex-wrap:wrap}nav{width:100%;order:3}nav button{flex:1;justify-content:center;white-space:nowrap}#logout{flex-wrap:nowrap}}
@media(max-width:720px){nav{gap:3px}nav button{font-size:14px}nav button svg,nav b{display:none}#logout button{font-size:13px}.stat strong{font-size:25px}.stat .row{font-size:14px}.teamlist .line,.log{font-size:14px}.line .tag{font-size:12px}.teamlist .panel>.row{flex-wrap:wrap}.row h2{font-size:16px}.list button{font-size:15px}.bar .seg{max-width:100%;flex-wrap:wrap}.search{max-width:100%}.teamlist .line>button{padding:8px}.search input{width:0}.balances small{font-size:12px}dialog{padding:16px}}
@media(max-width:380px){.gallery{grid-template-columns:1fr}nav button svg,.stat svg{display:none}.person{gap:7px}.avatar{width:29px;height:29px}.panel{padding:12px}.tools small{display:none}}`;

// Serve unchanged client source even when the Worker bundle is minified.
export const script = `(function startConsole(demo) {
  const $ = s => document.querySelector(s);
  const content = $("#canvas"), dialog = $("dialog"), detail = $("#detail");
  const escape = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const n = x => x == null ? "—" : x.toLocaleString("en-GB");
  const date = x => x ? new Date(x).toISOString().slice(0,16).replace("T"," ") : "—";
  const empty = s => '<div class="empty">'+s+'</div>';
  const icons = {
    team:"M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5zM8 11l3 3 5-6",
    home:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    users:"M15 21v-2a6 6 0 0 0-6-6H8a6 6 0 0 0-6 6v2M12.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a4 4 0 0 1 0 7M17 14q5 1 5 7",
    photos:"M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l5-5 4 4 5-6 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
    scan:"M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M2 12h20",
    rate:"M3 18l7-8 4 4 7-9m-6 0h6v6", next:"M9 6l6 6-6 6",
    reload:"M20 10a8.5 8.5 0 1 0 0 5M20 4v6h-6",
    exit:"M10 4H4v16h6M9 12h12l-5-5m5 5-5 5",
  };
  const icon = key => '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>';
  const names={owner:"所有者",admin:"管理员",reviewer:"图片审核员",analyst:"数据分析员"};
  let role="", screens={}, team;
  async function init(){
    try{
      role=demo?"owner":(await api("me")).role;
      screens=role==="reviewer"?{photos:"图片审核"}:role==="analyst"?{home:"数据概览"}:{home:"数据概览",users:"用户管理",photos:"图片审核"};
      if(role==="owner")screens.team="团队权限";
      view=Object.keys(screens)[0];
      if(!demo){
        $("#context").textContent=names[role];
        if(role==="owner")$("#logout").insertAdjacentHTML("afterbegin",'<a class="setup" href="/review/login?method=setup">设置密码</a>');
      }
      await load();
    }catch{content.innerHTML=empty("无法读取权限，请刷新。");}
  }
  const statuses = {pending:"待审核",approved:"已通过",rejected:"已拒绝"};
  const platforms = {all:"全部平台",ios:"iOS",android:"Android",web:"Web",other:"未知平台"};
  let selected=0, view="home", page=1, term="", status="pending", days=7, platform="all", photos=[], seq=0, toastTimer, busy=false;
  window.addEventListener("pageshow",e=>{if(e.persisted&&!demo)location.reload();});
  const src = p => demo ? demo.image(p.id) : "/review/photo/"+encodeURIComponent(p.id);
  const message = t => {
    const box=$("#toast"); box.hidden=false; box.textContent=t;
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>box.hidden=true,3400);
  };
  async function api(route, body={}) {
    if (demo) return demo.call(route,body);
    const decision = route==="decision";
    const r = await fetch(decision ? "/review/decision/"+encodeURIComponent(body.id) : "/admin/"+route,{
      method:"POST", cache:"no-store", signal:AbortSignal.timeout(16000),
      headers:decision?{accept:"application/json"}:{"content-type":"application/json"},
      body:decision?new URLSearchParams({decision:body.decision,note:body.note}):JSON.stringify(body),
    });
    if (r.status===401) { location.replace("/review/login"); throw Error("login"); }
    if (!r.ok) throw Error(r.status===409?"changed":"unavailable");
    return r.json();
  }
  function nav(pending) {
    $("nav").innerHTML=Object.entries(screens).map(([k,v])=>'<button data-go="'+k+'" '+(view===k?'aria-current="page"':'')+'>'+icon(k)+v+(k==="photos"&&pending?'<b>'+n(pending)+'</b>':'')+'</button>').join("");
    $("h1").textContent=screens[view];
  }
  function badge(u) {
    const a=u.fast;
    if (u.blocked || !u.verified || !a) return '<span class="tag dim">'+(u.blocked?"已停用":!u.verified?"未验证":"暂不可用")+'</span>';
    if (a.unlimited) return '<span class="tag">无限快扫</span>';
    if (a.photo===null) return '<span class="tag dim">奖励待同步</span>';
    const left=a.remaining+a.manual+a.photo;
    return '<span class="tag '+(left?"":"warn")+'">'+(left?"可用 "+left+" 次":"额度用完")+'</span>';
  }
  function person(u) {
    const name=u.nickname||u.email?.split("@")[0]||"无昵称";
    return '<span class="person"><span class="avatar">'+escape(name[0].toUpperCase())+'</span><span>'+escape(name)+'<small>'+escape(u.email||u.id)+'</small></span></span>';
  }
  function userRows(data,short) {
    if(!data) return empty("暂时无法读取用户数据");
    if(!data.users.length) return empty("没有符合条件的用户");
    return '<div class="list">'+data.users.slice(0,short?4:10).map(u=>{
      const a=u.fast;
      return '<button data-user="'+escape(u.id)+'" class="'+(short?"":"rowitem")+'">'+person(u)+badge(u)+(short?'':'<span class="desktop">'+(a&&!a.unlimited?a.remaining+" / "+a.dailyLimit:"—")+'</span><span class="desktop">'+n(a?.manual)+'</span><small class="desktop">'+date(u.last_sign_in_at).slice(0,10)+'</small>'+icon("next"))+'</button>';
    }).join("")+'</div>';
  }
  const pager=more=>!more&&page===1?"":'<div class="pager"><button data-page="-1" '+(page===1?"disabled":"")+'>上一页</button>第 '+page+' 页<button data-page="1" '+(!more?"disabled":"")+'>下一页</button></div>';
  function userTable(data) {
    return \`<div class="bar"><form class="search"><input aria-label="搜索用户" type="search" placeholder="邮箱、昵称或用户 ID" maxlength="254" value="\${escape(term)}"><button class="primary">搜索</button></form>
      <small>\${n(data?.total)} 个账号</small></div>
      <div class="panel users"><div class="rowitem heading"><span>用户</span><span>Fast Scan</span><span>今日剩余</span><span>赠送余额</span><span>最近登录</span></div>
      \${userRows(data,false)}</div>\${pager(page*10<data?.total)}\`;
  }
  function gallery(data) {
    if(!data) return empty("图片审核服务暂时不可用");
    const tabs=Object.entries(statuses).map(([k,v])=>'<button data-status="'+k+'" class="'+(status===k?'on':'')+'">'+v+' '+n(data.counts[k]||0)+'</button>').join("");
    return '<div class="bar"><div class="seg">'+tabs+'</div></div>'+
      (!photos.length?empty("暂无"+statuses[status]+"图片"):'<div class="gallery">'+photos.map((p,i)=>
        \`<article><button class="thumb" data-photo="\${i}"><img src="\${src(p)}" alt="\${escape(p.dish)}"></button>
        <section><h3>\${escape(p.dish)}</h3><small>\${escape(p.restaurant)} · \${date(p.created_at).slice(5)}</small>
        \${status==="pending"?'<button class="wide" data-photo="'+i+'">查看并审核</button>':'<p>'+escape(p.review_note)+'</p><small>审核于 '+date(p.reviewed_at)+'</small>'}</section></article>\`
      ).join("")+'</div>')+pager(data.more);
  }
  function trend(series) {
    const scale=Math.max(4,Math.ceil(Math.max(...series.map(x=>Math.max(x.ok,x.fail)))/4)*4);
    const x=i=>43+504*i/(days-1), y=v=>176-156*v/scale;
    const path=k=>series.map((a,i)=>(i?"L":"M")+x(i)+","+y(a[k])).join(" ");
    return \`<svg class="chart" role="img" aria-label="每日扫描成功及失败次数" viewBox="0 0 568 210">
      <defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#d86f44" stop-opacity=".22"/><stop offset="1" stop-color="#d86f44" stop-opacity="0"/></linearGradient></defs>
      \${[0,1,2,3,4].map(i=>'<path d="M43 '+y(i*scale/4)+'H547" stroke="#ebe8e0" stroke-dasharray="3 4"/><text x="32" y="'+(y(i*scale/4)+4)+'" text-anchor="end">'+i*scale/4+'</text>').join("")}
      <path d="\${path("ok")} L547 176 H43 Z" fill="url(#fill)"/>
      <path d="\${path("ok")}" fill="none" stroke="#b64d2c" stroke-width="3" stroke-linejoin="round"/>
      <path d="\${path("fail")}" fill="none" stroke="#bc9b61" stroke-width="2" stroke-dasharray="5 4"/>
      \${series.map((s,i)=>\`<circle cx="\${x(i)}" cy="\${y(s.ok)}" r="\${days===30?2.5:4}" fill="#fff" stroke="#b64d2c" stroke-width="2"/>
        \${(i===days-1||i%(days===7?1:days===14?3:6)===0)?'<text x="'+x(i)+'" y="201" text-anchor="middle">'+s.day.slice(5).replace("-","/")+'</text>':""}
        <rect x="\${x(i)-252/(days-1)}" width="\${504/(days-1)}" height="180" fill="transparent"><title>\${s.day} · 成功 \${s.ok} · 失败 \${s.fail}</title></rect>\`).join("")}</svg>\`;
  }
  function downloads(a) {
    if(!a)return '<section class="panel apple"><h2>App Store 下载</h2><small>暂时无法读取报表</small></section>';
    const state={snapshot:"历史报表 · 待连接自动同步",running:"正在同步",waiting:"等待 Apple 发布日报",ok:"自动同步",failed:"同步异常 · 保留上次数据"}[a.state]||"状态未知";
    const max=Math.max(1,...a.days.map(x=>x.first+x.repeat));
    const summary=[["累计下载",a.first+a.repeat],["首次下载",a.first],["重新下载",a.repeat]];
    return \`<section class="panel apple">
      <div class="row"><h2>App Store 下载</h2><small>截至 \${escape(a.through)}</small></div>
      <div class="appleBody"><div class="appleNumbers">\${summary.map(([k,v])=>'<div><small>'+k+'</small><strong>'+n(v)+'</strong></div>').join("")}</div>
      <div><div class="bars" aria-label="最近有报表的每日下载量">\${a.days.map(r=>'<span title="'+escape(r.day)+' · '+n(r.first+r.repeat)+' 次"><svg width="100%" height="56" viewBox="0 0 10 56" preserveAspectRatio="none" aria-hidden="true"><rect x="0" width="10" y="'+(56-55*(r.first+r.repeat)/max)+'" height="'+55*(r.first+r.repeat)/max+'" rx="1" fill="#336854"/></svg></span>').join("")}</div>
      <div class="row"><small>\${escape(a.days[0].day.slice(5))}</small><small>\${escape(a.through.slice(5))}</small></div></div></div>
      <div class="sync"><small>\${state}\${a.checked?" · "+date(a.checked)+" UTC":""}\${a.missing?" · 缺 "+a.missing+" 天报表，合计仅含已收到的数据":""}</small>
      <details><summary>每日明细</summary><p class="foot">自 \${escape(a.since)} 起 · \${escape(a.sample.date)} 活跃设备 \${n(a.sample.devices)} 台（仅限共享数据的设备）</p>
      
      <div class="daily"><b>日期</b><b>首次</b><b>重新</b><b>总计</b>\${a.days.slice().reverse().map(r=>'<span>'+escape(r.day)+'</span><span>'+n(r.first)+'</span><span>'+n(r.repeat)+'</span><b>'+n(r.first+r.repeat)+'</b>').join("")}</div></details></div></section>\`;
  }
  function overview(metrics,users,queue,store) {
    const series=Array.from({length:days},(_,i)=>({day:new Date(((metrics?.today||0)-days+1+i)*86400000).toISOString().slice(0,10),ok:0,fail:0}));
    const counts={ios:0,android:0,web:0,other:0};
    let total=0, completed=0, duration=0;
    for(const r of metrics?.data||[]){
      const key=["ios","android","web"].includes(r.platform)?r.platform:"other", scans=Number(r.scans);
      const s=series.find(a=>a.day===r.day);
      if(!s)continue;
      counts[key]+=scans;
      if(platform!=="all"&&key!==platform) continue;
      total+=scans;
      if(r.event==="scan_completed"){s.ok+=scans; completed+=scans;duration+=Number(r.duration);}
      else s.fail+=scans;
    }
    const sum=Object.values(counts).reduce((a,b)=>a+b,0);
    const stat=(label,val,note,key,go)=>\`<\${go?'button data-go="'+go+'"':'div'} class="stat"><div class="row">\${label}\${icon(key)}</div><strong>\${val}</strong><small>\${note}</small></\${go?"button":"div"}>\`;
    const heading=(title,key)=>'<div class="row"><h2>'+title+'</h2><button class="plain" data-go="'+key+'">查看全部 '+icon("next")+'</button></div>';
    return \`<div class="cards">
      \${stat("扫描次数",metrics?n(total):"—",platforms[platform]+" · 近 "+days+" 天","scan")}
      \${stat("扫描成功率",total?(100*completed/total).toFixed(1)+"%":"—",metrics?"失败 "+n(total-completed)+" 次":"统计暂不可用","rate")}
      \${stat("注册用户",n(users?.total),"","users",role==="analyst"?null:"users")}
      \${role==="analyst"?stat("成功扫描",metrics?n(completed):"—","","scan"):stat("待审核图片",queue?n(queue.counts.pending||0):"—","","photos","photos")}
    </div>
    \${downloads(store)}
    <div class="split"><section class="panel">
      <div class="row"><h2>扫描趋势</h2><div class="seg">\${[7,14,30].map(d=>'<button data-days="'+d+'" class="'+(days===d?'on':'')+'">'+d+' 天</button>').join("")}</div></div>
      <div class="row"><div class="legend"><span><i class="dot"></i>成功</span><span><i class="dot fail"></i>失败</span></div>
      <select aria-label="筛选平台">\${Object.entries(platforms).map(([k,v])=>'<option value="'+k+'" '+(platform===k?"selected":"")+'>'+v+'</option>').join("")}</select></div>
      \${!metrics?empty("暂时无法连接扫描统计"):!total?empty("所选时段没有扫描记录"):trend(series)}
      <small>成功扫描平均耗时　\${completed?(duration/1000/completed).toFixed(1)+" 秒":"—"}</small></section>
      <section class="panel"><div class="row"><h2>平台分布</h2><small>近 \${days} 天</small></div>
      \${metrics?\`<div class="platforms">\${Object.entries(counts).map(([k,v],i)=>\`<div><div class="row"><b>\${platforms[k]}</b><span>\${n(v)}　<span class="muted">\${sum?(v/sum*100).toFixed(1)+"%":"—"}</span></span></div>
      <svg height="8" aria-hidden="true"><rect width="100%" height="8" rx="4" fill="#f2efe9"/><rect width="\${sum?100*v/sum:0}%" height="8" rx="4" fill="\${["#b64d2c","#658478","#b59a65","#a7a29a"][i]}"/></svg></div>\`).join("")}</div>\`:empty("统计暂不可用")}
      </section></div>
    \${role==="analyst"?"":\`<div class="split"><section class="panel">\${heading("最近注册","users")}\${userRows(users,true)}</section>
    <section class="panel">\${heading("待审核图片","photos")}<div class="list">\${photos.slice(0,3).map((p,i)=>\`<button data-photo="\${i}"><span class="person"><img src="\${src(p)}" alt=""><span>\${escape(p.dish)}<small>\${escape(p.restaurant)}</small></span></span>\${icon("next")}</button>\`).join("")||empty(queue?"已处理全部投稿":"审核服务暂不可用")}</div></section></div>
    \`}\`;
  }
  async function load(quiet=false) {
    const ticket=++seq;
    if(!quiet){nav();content.innerHTML=empty("正在读取数据…");}
    if(view==="team"){
      const data=await api("team",{action:"list"}).catch(()=>null);
      if(ticket!==seq)return;
      team=data;
      content.innerHTML=team?teamPage():empty("无法读取团队，请刷新。");
      $("#time").textContent="";
      return;
    }
    const [store,metrics,users,queue]=await Promise.all([
      view==="home"?api("downloads").catch(()=>null):null,
      view==="home"?api("metrics",{days}).catch(()=>null):null,
      role==="analyst"?api("totals").catch(()=>null):view!=="photos"?api("users",view==="home"?{}:{page,term}).catch(()=>null):null,
      role!=="analyst"&&view!=="users"?api("photos",view==="home"?{}:{page,status}).catch(()=>null):null,
    ]);
    if(ticket!==seq)return;
    photos=queue?.photos||[];
    nav(queue?.counts.pending);
    content.innerHTML=view==="home"?overview(metrics,users,queue,store):view==="photos"?gallery(queue):userTable(users);
    $("#time").textContent=new Date().toISOString().slice(11,16)+" UTC";
    if($(".search")) $(".search").onsubmit=e=>{e.preventDefault();term=$(".search input").value.trim();page=1;load();};
    if($("#canvas select")) $("#canvas select").onchange=e=>{platform=e.target.value;load();};
  }
  function open(title,html) {
    $("#title").textContent=title;
    detail.innerHTML=html+'<p role="alert" class="error"></p>';
    if(!dialog.open)dialog.showModal();
  }
  async function save(route,body,success) {
    if(busy)return;
    busy=true;
    dialog.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=true);
    try {
      const result=await api(route,body);
      if(route==="team"&&result.code){
        showCode(result);load();return;
      }
      dialog.close();message(success);load();
    } catch(e) {
      detail.querySelector(".error").textContent=e.message==="changed"?"记录已变更或账号已存在，请刷新。":"无法确认结果，请在此窗口重试或刷新核对记录。";
    } finally {
      busy=false;
      dialog.querySelectorAll("button,input,textarea").forEach(el=>el.disabled=false);
    }
  }
  async function user(id) {
    const token=++selected;
    open("用户详情","正在读取…");
    let u;
    try { u=await api("user",{id}); } catch {if(token===selected){dialog.close();message("暂时无法读取该用户");}return;}
    if(!dialog.open||token!==selected)return;
    const a=u.fast;
    const label=a?.unlimited?"取消无限快扫":"开通无限快扫";
    const history=[...(a?.changes||[]),...(a?.history||[])].sort((x,y)=>y.created-x.created);
    open("用户详情",\`<div class="row">\${person(u)}\${badge(u)}</div>
      <details class="foot"><summary>账号信息</summary>ID　\${escape(u.id)}<br>注册　\${date(u.created_at)} UTC<br>登录　\${date(u.last_sign_in_at)} UTC</details>
      <hr><h2>Fast Scan</h2>\${!a?'<small>当前账号无法调整额度。</small>':a.protected?'<p>系统保留 · 无限快扫</p>':a.unlimited?"":\`
      <div class="balances">\${[["今日剩余",a.remaining+" / "+a.dailyLimit],["赠送余额",n(a.manual)],["照片奖励",a.photoEnabled?n(a.photo):"未开启"]].map(([k,v])=>'<section><small>'+k+'</small><strong>'+v+'</strong></section>').join("")}</div>
      <form id="grant"><label>赠送次数（1–100）<input required type="number" min="1" max="100" step="1" name="amount" value="5"></label>
      <label>原因<input required maxlength="120" name="reason" placeholder="例如，扫描失败补偿"></label><button class="primary wide">赠送次数</button></form>\`}
      \${a&&!a.protected&&role==="owner"?'<button class="wide" id="unlimited">'+label+'</button>':""}
      \${history.length?'<hr><details class="log" open><summary>快扫记录</summary>'+history.map(h=>'<div class="line"><span><span class="reason">'+escape(h.reason||"赠送")+'</span><small>'+date(h.created)+' UTC '+escape(h.actor)+'</small></span><b>'+(h.amount?'+'+h.amount:h.enabled?'开通无限':'取消无限')+'</b></div>').join("")+'</details>':""}\`);
    if($("#unlimited"))$("#unlimited").onclick=()=>{
      const operation=crypto.randomUUID();
      open(label,\`<p>\${escape(u.email)}</p><p class="foot">\${a.unlimited?"恢复每日额度，保留原有余额。":"持续有效，直到你取消。原有余额保留。"}</p>
        <form id="access"><label>原因<input required name="reason" maxlength="120"></label><button class="primary wide">确认\${label}</button></form>\`);
      $("#access").onsubmit=e=>{
        e.preventDefault();
        const reason=new FormData(e.target).get("reason").trim();
        if(!reason){$(".error").textContent="请填写原因";return;}
        save("unlimited",{id,email:u.email,enabled:!a.unlimited,expected:a.revision??null,reason,operation},"已"+label);
      };
    };
    if($("#grant"))$("#grant").onsubmit=e=>{
      e.preventDefault();
      const values=new FormData(e.target), amount=Number(values.get("amount")),reason=values.get("reason").trim();
      if(!reason){$(".error").textContent="请输入具体原因";return;}
      const body={id,email:u.email,amount,reason,operation:crypto.randomUUID()};
      open("确认赠送",\`<p>\${escape(u.email)}</p><hr><h2>增加 \${amount} 次 Fast Scan</h2><p>赠送余额　\${a.manual} → \${a.manual+amount}</p><p>原因　\${escape(reason)}</p><div class="actions"><button id="cancel">取消</button><button id="confirm" class="primary">确认赠送 \${amount} 次</button></div>\`);
      $("#cancel").onclick=()=>dialog.close();
      $("#confirm").onclick=()=>save("grant",body,"已赠送 "+amount+" 次 Fast Scan");
    };
  }
  const roleHelp={admin:"查看数据、管理用户、赠送次数、审核图片",reviewer:"仅查看和审核图片",analyst:"仅查看汇总数据"};
  const actions={invite:"邀请",reissue:"重发邀请",role:"修改角色",remove:"移除",activate:"激活",approved:"通过图片",rejected:"拒绝图片"};
  function teamPage(){
    return \`<div class="teamlist"><section class="panel"><div class="row"><h2>成员 · \${team.members.length+1}</h2><button class="primary" id="invite">添加成员</button></div>
      <div class="line"><div>\${escape(team.owner)}</div><span class="tag">所有者 · 你</span></div>
      \${team.members.map((m,i)=>'<div class="line"><div>'+escape(m.email)+'<small><span class="tag dim">'+names[m.role]+'</span>'+(m.active?'已激活':m.expires>Date.now()?'待激活':'邀请已过期')+'</small></div><button data-member="'+i+'">管理</button></div>').join("")}</section>
      <details class="panel log"><summary>团队与审核记录</summary>\${team.history.map(h=>'<div class="line"><div>'+escape(actions[h.action])+' · '+escape(h.target)+'<small>'+escape(h.actor)+' · '+date(h.created)+' UTC</small></div><b>'+escape(names[h.role])+'</b></div>').join("")||empty("暂无记录")}</details></div>\`;
  }
  function editMember(m){
    const choices=Object.entries(roleHelp).map(([k,v])=>'<label><input required type="radio" name="role" value="'+k+'" '+((m?.role||"reviewer")===k?"checked":"")+'><span>'+names[k]+'<small>'+v+'</small></span></label>').join("");
    open(m?"管理成员":"添加成员",\`<form id="member">
      \${m?'<p>'+escape(m.email)+'</p>':'<label>成员邮箱<input name="email" type="email" autocomplete="off" required maxlength="254"></label>'}
      \${!m||m.active?'<div class="roles">'+choices+'</div><button class="primary wide">'+(m?'保存角色':'生成邀请码')+'</button>':'<p>'+names[m.role]+'</p>'}
      </form>\${m?'<div class="access"><button id="reissue">重发邀请</button><button class="danger" id="remove">移除成员</button></div>':''}\`);
    const change=(action,role=m.role)=>save("team",{action,email:m.email,revision:m.revision,role},"已更新团队");
    $("#member").onsubmit=e=>{
      e.preventDefault();
      const data=new FormData(e.target),role=data.get("role");
      if(!m){
        const email=data.get("email").trim();
        if(role==="admin"&&!confirm("允许 "+email+" 查看用户资料、赠送次数并审核图片？"))return;
        return save("team",{action:"invite",email,role},"");
      }
      if(role===m.role){dialog.close();return;}
      if(confirm("将 "+m.email+" 设为"+names[role]+"？对方需重新登录。"))change("role",role);
    };
    if(m){
      $("#reissue").onclick=()=>{if(confirm("重新邀请 "+m.email+"？旧密码、邀请码和会话将失效。"))change("reissue");};
      $("#remove").onclick=()=>{if(confirm("移除 "+m.email+" 的后台权限？"))change("remove");};
    }
  }
  function showCode(result){
    const link=location.origin+"/review/login?method=join";
    open("邀请已生成",\`<p>\${escape(result.email)}</p><label>激活地址<input readonly class="code" id="joinLink" value="\${escape(link)}"></label>
      <label>一次性邀请码<input readonly class="code" id="joinCode" value="\${escape(result.code)}"></label>
      <p class="foot">仅显示一次，24 小时有效。请私下发给本人。</p><button class="primary wide" id="copy">复制邀请信息</button>\`);
    $("#copy").onclick=async()=>{
      try{await navigator.clipboard.writeText("Tavue 团队邀请 · "+result.email+"\\n"+link+"\\n邀请码 "+result.code+"（24 小时内有效）");$("#copy").textContent="已复制";}
      catch{$("#joinCode").select();$(".error").textContent="请手动复制激活地址和邀请码。";}
    };
  }
  function photo(p) {
    open("图片审核",\`<img src="\${src(p)}" alt="\${escape(p.dish)}"><h2>\${escape(p.dish)}</h2><small>\${escape(p.restaurant)} · \${date(p.created_at)} UTC</small>
      \${p.status==="pending"?'<label>审核备注（选填）<textarea rows="2" maxlength="240"></textarea></label><small>通过后仍为私密。</small><div class="actions"><button data-decision="rejected">拒绝</button><button class="primary" data-decision="approved">通过审核</button></div>':'<p>'+statuses[p.status]+' · '+escape(p.review_note)+'</p>'}\`);
    detail.querySelectorAll("[data-decision]").forEach(b=>b.onclick=()=>save("decision",{id:p.id,decision:b.dataset.decision,note:$("textarea").value},statuses[b.dataset.decision]));
  }
  document.addEventListener("click", e=>{
    const b=e.target.closest("button");
    if(!b||busy)return;
    const d=b.dataset;
    if(b.id==="invite")editMember();
    if(d.member!==undefined)editMember(team.members[Number(d.member)]);
    if(d.go){view=d.go;page=1;status="pending";term="";load();window.scrollTo(0,0);}
    if(d.page){page+=Number(d.page);load();window.scrollTo(0,0);}
    if(d.days){days=Number(d.days);load();}
    if(d.user)user(d.user);
    if(d.status){status=d.status;page=1;load();}
    if(d.photo!==undefined)photo(photos[Number(d.photo)]);
  });
  $("#reload").innerHTML=icon("reload");
  $("#reload").onclick=()=>role?load():init();
  $("#close").onclick=()=>dialog.close();
  dialog.onclose=()=>{selected++;detail.replaceChildren();};
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  $("#logout button").innerHTML=icon("exit")+(demo?"重置演示":"退出登录");
  if(demo){
    $("#context").textContent="TAVUE  /  演示数据";
    $("#logout").onsubmit=e=>{e.preventDefault();location.reload();};
  }
  init();
  setInterval(()=>{if(!document.hidden&&!dialog.open&&view==="home"&&!content.contains(document.activeElement)&&!$(".apple details[open]"))load(true);},60000);
}
)()`;
