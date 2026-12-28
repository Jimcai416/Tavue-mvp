import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewNames } from '../src/lib/scanPreview.ts';
import { previewTitle, quickLabels, likelyEnglish } from '../src/lib/earlyMenu.ts';
import { readScanStream } from '../src/lib/scanStream.ts';
import { mergeScanPages } from '../worker/src/scan-compact.mjs';
import worker from '../worker/src/menu-translation.mjs';

const language = 'Chinese (Simplified)';
for (const menu of [
  ['Roast Duck Curry', 'Roast Duck Noodles'],
  ['Chicken Wings with Garlic', 'Chicken Wings with BBQ Sauce'],
]) {
  test('retain all variants of ' + menu[0], () => {
    for (const suffix of [' ~ £12', ' £12.50']) {
      const rows = previewNames(menu.map((text, i) => ({text: text + suffix, x: .1, y: .1 + i * .1, confidence: .99})));
      const titles = [...new Set(rows.map(previewTitle))];
      assert.deepEqual(titles, menu);
      assert.deepEqual(quickLabels(titles, [], language), ['', '']);
    }
  });
}

test('English seafood menu qualifies for installed translation without a history hit', () => {
  const names = ['Lobster Bisque', 'Crab Cakes', 'Seared Scallops'];
  assert.equal(likelyEnglish(names), true);
  assert.deepEqual(quickLabels(names, [], language), ['', '', '']);
});
test('ambiguous menus stay in the original language', () => {
  for (const names of [['Crab'], ['Bisque de homard', 'Soupe de poisson'], ['红烧肉', '炒饭'], ['Salad', 'Salad']])
    assert.equal(likelyEnglish(names), false);
});
test('reviewed labels and prices remain separate', () => {
  assert.deepEqual(quickLabels(['Sticky Toffee Pudding ~ £7', 'Fish and Chips'], [], language), ['太妃糖布丁', '炸鱼薯条']);
});
test('ignore conflicting history', () => {
  const history = ['汤', '浓汤'].map(translated_name => ({language, result:{dishes:[{original_name:'Soup', translated_name}]}}));
  assert.deepEqual(quickLabels(['Soup'], history, language), ['']);
});

const source = {id:0, original_name:'Soup', category:'Starter', description:'Hot soup', worth_it:'Good value', ingredients:['potato']};
const translated = {id:0, translated_name:'汤', category:'前菜', description:'热汤', worth_it:'实惠', ingredients:['土豆']};
async function translate(fields, input = source) {
  const request = new Request('https://example.invalid/translate-menu', {
    method:'POST', headers:{'X-Tavue-Client':'fixture01'}, body:JSON.stringify({language, rows:[input]})
  });
  return worker.fetch(request, {
    AI:{run:async()=>({response:{rows:[{...translated,...fields}]}})},
    TRANSLATION_LIMITER:{limit:async()=>({success:true})},
    TRANSLATION_BUDGET:{getByName:()=>({reserve:async()=>true})}
  });
}
for (const fields of [{category:' '}, {description:null}, {worth_it:''}, {ingredients:['']}, {ingredients:[]}, {id:1}]) {
  test('reject incomplete translation ' + JSON.stringify(fields), async () => {
    const res = await translate(fields);
    assert.equal(res.status, 502);
    assert.equal((await res.json()).rows, undefined);
  });
}
test('complete translation succeeds', async () => {
  assert.deepEqual(await (await translate({})).json(), {rows:[translated]});
});
test('missing source fields stay optional', async () => {
  const res = await translate({ingredients:[]}, {id:0, original_name:'Soup'});
  assert.deepEqual((await res.json()).rows[0], {id:0,translated_name:'汤',category:null,description:'',worth_it:null,ingredients:[]});
});

const page = price => ({menu_language:'English',currency:'GBP',dishes:[{original_name:'Soup',price,menu_addons:[]}]});
test('overlap is deduplicated only with matching evidence', () => {
  assert.equal(mergeScanPages([page('5'),page('5')]).dishes.length,1);
  assert.throws(()=>mergeScanPages([page('5'),page('6')]),/page_evidence_conflict/);
});
const first = JSON.stringify({type:'page',index:0,rows:[['Soup','汤',null]]})+'\n';
test('one-byte UTF-8 chunks preserve Chinese preview and final result', async () => {
  const body = first + JSON.stringify({type:'result', status:200, body:page('5')})+'\n';
  const stream = new ReadableStream({start(c) {
    for (const byte of new TextEncoder().encode(body)) c.enqueue(Uint8Array.of(byte));
    c.close();
  }});
  const labels = [];
  const result = await readScanStream(new Response(stream), (_,rows)=>labels.push(rows[0].label));
  assert.deepEqual(labels,['汤']);
  assert.deepEqual(await result.json(),page('5'));
});
test('partial stream cannot become a saved menu', async () => {
  await assert.rejects(readScanStream(new Response(first),()=>{}), /Incomplete/);
});

import { previewLabels } from '../src/lib/earlyMenu.ts';
import { serverTimingLines } from '../src/lib/scanTiming.ts';
test('installed preview keeps valid translations in place', () => {
  assert.deepEqual(previewLabels(['汤','£12',null,' 蛋糕 '],4), ['汤','','','蛋糕']);
  assert.equal(previewLabels(['汤'],2), null);
});
test('timing fields keep zero and omit unrelated data', () => {
  assert.deepEqual(serverTimingLines('reference;dur=1250, parse;dur=9020, recovery;dur=0, other;dur=333'),
    ['Server parse · 9.0 s','Photo lookup · 1.3 s','Recovery save · 0.0 s']);
  assert.deepEqual(serverTimingLines(null), []);
  assert.deepEqual(serverTimingLines('parse;dur=oops, recovery;dur=-10'), []);
});
test('cancelled streams never publish pages or finalize', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(readScanStream(new Response(first),()=>assert.fail(),controller.signal), /Incomplete/);
});

import { watchPhotos, needsPhotoRefresh } from '../src/lib/photoRefresh.ts';
import { emptyPhotoReason, retryPhoto } from '../worker/src/photo-retry.ts';
const tick = () => new Promise(resolve => setImmediate(resolve));
const waiting = {id:'test',images:['first',null], pending:1, unavailable:0};
const ready = {...waiting, images:['first','second'], pending:0};
test('photo queue recovers after three misses without reopening or losing prior images', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const frames = [];
  let reads = 0;
  const watcher = watchPhotos(waiting,2,async()=> ++reads <= 3 ? null : {...ready,images:[null,'second']}, v=>frames.push(v));
  await tick();
  for (const ms of [3000,6000,12000]) { t.mock.timers.tick(ms); await tick(); }
  assert.equal(frames.length,1);
  assert.deepEqual(frames[0].images,ready.images);
  watcher.resume();
  assert.equal(reads,4);
  watcher.stop();
});
test('Last Menu rechecks settled missing assets once and preserves row order', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const partial = {...waiting, pending:0, unavailable:1};
  let reads = 0;
  const frames = [];
  const watcher = watchPhotos(partial,2,async()=> ++reads === 1 ? partial : ready, v=>frames.push(v));
  await tick();
  t.mock.timers.tick(90000);
  assert.equal(reads,1);
  watcher.resume();
  await tick();
  assert.deepEqual(frames.at(-1).images, ready.images);
  assert.equal(needsPhotoRefresh(ready),false);
  watcher.stop();
});
test('stale response after switching menu is ignored', async () => {
  let resolve;
  const frames = [];
  const watcher = watchPhotos(waiting,2,()=>new Promise(r=>{resolve=r}),v=>frames.push(v));
  watcher.stop();
  resolve(ready);
  await tick();
  assert.equal(frames.length,0);
});
test('hung photo status aborts and retries without user action', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let calls=0;
  const frames=[];
  const watcher=watchPhotos(waiting,2,async(_,signal)=>++calls===1 ?
    new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('timeout')))) : ready, v=>frames.push(v));
  t.mock.timers.tick(12000);
  await tick();
  t.mock.timers.tick(3000);
  await tick();
  assert.deepEqual(frames[0].images, ready.images);
  watcher.stop();
});
test('photo retry distinguishes transient failures and provider blocks', () => {
  assert.equal(retryPhoto(emptyPhotoReason(undefined,'STOP')), true);
  assert.equal(retryPhoto(emptyPhotoReason({blockReason:'SAFETY'},'STOP')), false);
  assert.equal(retryPhoto(emptyPhotoReason(undefined,'SAFETY')), false);
  assert.equal(retryPhoto('gemini_http_403'), false);
  assert.equal(retryPhoto('gemini_http_408'), true);
});
test('dessert preview and four steak rows retain independent labels', () => {
  const names = ['Lemon and Yoghurt Pavlova','Blackcurrant Whipped Cheesecake','Porterhouse','Chateaubriand','LONGHORN FEAST Rib-eye (400g)','Porterhouse'];
  const labels = quickLabels(names,[],language);
  assert.equal(labels.length,6);
  assert.ok(labels.every(v=>/[一-鿿]/u.test(v)));
  assert.equal(labels[2], labels[5]);
  assert.equal(quickLabels(['Porterhouse for two'],[],language)[0],'');
});

import { combinePreview } from '../src/lib/earlyMenu.ts';
import scanner from '../worker/src/index.js';
import { readCompactProgress } from '../worker/src/scan-progress.mjs';
test('111 preview has offline Chinese copy without history or installed packs', () => {
  const names=['Old spot belly ribs','Potted beef & bacon','Fillet carpaccio','Roasted bone marrow',
    'Charcoal chicken Ana Mari','Dover sole','Charcoal-roasted hake','Winslade Wellington (v)',
    'Cast-iron fillet steak','SEASONAL SET MENU'];
  assert.ok(likelyEnglish(names));
  assert.ok(quickLabels(names,[],language).every(title=>/[一-鿿]/u.test(title)));
  assert.deepEqual(quickLabels(['Dover sole with sauce'],[],language),['']);
});
test('server titles preserve prior hints and duplicate variants', () => {
  const hints=[{name:'Porterhouse',label:'牛排'},{name:'Soup',label:'汤'}];
  const remote=[{name:'Porterhouse',label:'红屋牛排'},{name:'Porterhouse',label:'红屋牛排'}];
  assert.deepEqual(combinePreview(hints,remote),[...remote,hints[1]]);
});
const sse = data => 'data: '+JSON.stringify(data)+'\r\n\r\n';
const delta = text => sse({type:'content_block_delta',delta:{type:'text_delta',text}});
const end = sse({type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:900}})+sse({type:'message_stop'});
const fixture = {l:'English',c:'GBP',s:[{o:'Starters',t:'前菜',r:Array.from({length:62},(_,i)=>({
  o:'Test "A" {soup} '+i,t:'汤'+i,p:String(i+1),a:[{o:'Extra',t:'加料',p:'1'}],f:[],d:[],n:'',m:[]
}))}]};
test('single page streams translated rows before completion and saves all 62 in one inference', async t => {
  let push;
  const stream = new ReadableStream({start(controller){ push=controller; }});
  const requests=[];
  t.mock.method(globalThis,'fetch',async(_,init)=>{
    requests.push(JSON.parse(init.body));
    return new Response(stream,{headers:{'content-type':'text/event-stream'}});
  });
  const saved=[];
  const reply=await scanner.fetch(new Request('https://example.invalid/scan',{
    method:'POST',headers:{accept:'application/x-ndjson','x-tavue-client':'offline_fixture_123'},
    body:JSON.stringify({images:[{base64:'QUJD',mediaType:'image/jpeg'}],targetLanguage:language,
      scanSessionId:'scan-test123456-12345',scanResultMode:'compact-first-v1',menuDietaryVersion:1})
  }),{SCAN_TEXT_FIRST:'true',SCAN_TEXT_FIRST_ONLY:'true',ANTHROPIC_API_KEY:'fixture',
    SCAN_BURST_LIMITER:{limit:async()=>({success:true})},
    SCAN_LIMITS:{get:async()=>null,put:async(k,v)=>{if(v.startsWith('{')) saved.push(JSON.parse(v));}}});
  assert.equal(reply.status,200);
  assert.match(reply.headers.get('content-type'),/ndjson/);
  const json=JSON.stringify(fixture);
  const boundary=json.indexOf('},{',json.indexOf('"m":'))+1;
  const previews=[];
  const completed=readScanStream(reply,(_,rows)=>previews.push(rows));
  const enc=new TextEncoder();
  for(const b of enc.encode(delta(json.slice(0,boundary)))) push.enqueue(Uint8Array.of(b));
  await tick();
  assert.equal(previews[0]?.[0].label,'汤0');
  assert.equal(saved.length,0);
  push.enqueue(enc.encode(delta(json.slice(boundary))+end));
  push.close();
  const result=await completed;
  assert.equal(requests.length,1);
  assert.equal(requests[0].stream,true);
  assert.equal(previews.at(-1).length,12);
  assert.equal(saved[0].dishes.length,62);
  assert.equal((await result.json()).dishes[61].price,'62');
});
test('interrupted model output cannot finalize a partial menu', async()=>{
  for (const data of [delta(JSON.stringify(fixture)),sse({type:'error'}),delta('{}')+end.replace('end_turn','max_tokens')])
    await assert.rejects(readCompactProgress(new Response(data).body,()=>{}));
});

import { expandLiveMenu, expandCompactScan } from '../worker/src/scan-compact.mjs';
test('live single-page scan enters with one dish and appends all 62 before final response', async t => {
  const sparse=fixture.s[0].r.map(({o,t,p,n})=>({o,t,p,n}));
  sparse[0]={...sparse[0],o:'Roast "A" {rib}',t:'烤肋排',p:'14/100g',n:'pepper sauce',
    a:[{o:'Extra',t:'加料',p:'1'}],m:['(G)'],f:['gluten'],d:['meat']};
  sparse[1]={...sparse[1],o:'T-bone',t:'T-bone',p:'15/100g'};
  const input={l:'English',c:'GBP',s:[
    {o:'Heading {one}',t:'前菜',r:sparse.slice(0,31)},
    {o:'Mains',t:'主菜',r:sparse.slice(31)}
  ]};
  const wire=JSON.stringify(input);
  const full=JSON.stringify({...input,s:input.s.map(s=>({...s,r:s.r.map(row=>({a:[],f:[],d:[],m:[],...row}))}))});
  assert.deepEqual(expandCompactScan(expandLiveMenu(input),'GBP'),expandCompactScan(JSON.parse(full),'GBP'));
  assert.ok(wire.length < full.length);
  t.diagnostic('Compact fixture bytes: '+Buffer.byteLength(full)+' -> '+Buffer.byteLength(wire));
  let feed;
  const model=new ReadableStream({start(c){feed=c;}});
  const calls=[], saved=[];
  t.mock.method(globalThis,'fetch',async(_,init)=>{
    calls.push(JSON.parse(init.body));
    return new Response(model,{headers:{'content-type':'text/event-stream'}});
  });
  const response=await scanner.fetch(new Request('https://example.invalid/scan',{
    method:'POST',headers:{accept:'application/x-ndjson','x-tavue-live':'rows-v1','x-tavue-client':'offline_fixture_123'},
    body:JSON.stringify({images:[{base64:'QUJD',mediaType:'image/jpeg'}],targetLanguage:language,
      scanSessionId:'scan-live123456-12345',scanResultMode:'compact-first-v1',menuDietaryVersion:1})
  }),{SCAN_TEXT_FIRST:'true',SCAN_TEXT_FIRST_ONLY:'true',ANTHROPIC_API_KEY:'fixture',
    SCAN_BURST_LIMITER:{limit:async()=>({success:true})},
    SCAN_LIMITS:{get:async()=>null,put:async(k,v)=>{if(v.startsWith('{'))saved.push(JSON.parse(v));}}});
  const frames=[];
  const finished=readScanStream(response,(_,__,menu)=>frames.push(menu));
  const split=wire.indexOf(JSON.stringify(sparse[1]))-1;
  const enc=new TextEncoder();
  feed.enqueue(enc.encode(delta(wire.slice(0,split))));
  await tick();
  assert.equal(frames.length,1);
  const first=frames[0].dishes[0];
  assert.equal(first.price,'14/100g');
  assert.equal(first.category,'前菜');
  assert.equal(first.printed_note,'pepper sauce');
  assert.equal(first.menu_addons[0].price,'1');
  assert.equal(frames[0].currency,'GBP');
  assert.equal(saved.length,0);
  feed.enqueue(enc.encode(delta(wire.slice(split))));
  await tick();
  assert.deepEqual(frames.map(m=>m.dishes.length),Array.from({length:62},(_,i)=>i+1));
  assert.equal(frames[61].dishes[31].category,'主菜');
  assert.equal(saved.length,0);
  feed.enqueue(enc.encode(end));feed.close();
  const result=await finished;
  assert.equal(result.headers.get('X-Tavue-Scan-Mode'),'compact-live-v1');
  const checkpoints = result.headers.get('Server-Timing');
  const headersMs = Number(checkpoints.match(/modelheaders;dur=(\d+)/)[1]);
  const firstMs = Number(checkpoints.match(/firstrow;dur=(\d+)/)[1]);
  assert.ok(headersMs <= firstMs && firstMs <= Number(checkpoints.match(/parse;dur=(\d+)/)[1]));
  assert.equal(calls.length,1);
  assert.equal(saved.length,1);
  assert.deepEqual((await result.json()).dishes,frames[61].dishes);
});

import { updateLiveMenu } from '../src/lib/liveMenu.ts';
test('live navigation ignores other tabs and never dismisses a finalized menu',()=>{
  const cancel = ()=>{};
  const one = page('14'), two = {...one,dishes:[...one.dishes,...page('16').dishes]};
  const first = updateLiveMenu({name:'scan'},one,language,cancel);
  assert.equal(first.name,'results');
  assert.equal(first.live.language,language);
  assert.equal(first.savedScan,undefined);
  const next=updateLiveMenu(first,two,language,cancel);
  assert.equal(next.result.dishes.length,2);
  assert.equal(updateLiveMenu(next,one,language,cancel),next);
  assert.equal(updateLiveMenu(next,null,language,()=>{}),next);
  assert.deepEqual(updateLiveMenu(next,null,language,cancel),{name:'scan'});
  for (const current of [{name:'profile'}, {name:'orderHistory'}, {name:'results',result:two,savedScan:{id:'saved',language}}]){
    assert.equal(updateLiveMenu(current,one,language,cancel),current);
    assert.equal(updateLiveMenu(current,null,language,cancel),current);
  }
});


test('stream photo enqueue timing is independent of scanner lookup and rejects invalid durations', () => {
  assert.deepEqual(serverTimingLines('parse;dur=23400, reference;dur=0, photoqueue;dur=800'),
    ['Server parse · 23.4 s', 'Photo lookup · 0.0 s', 'Photo wait · 0.8 s']);
  assert.deepEqual(serverTimingLines('photoqueue;dur=-10, photoqueue;dur=invalid'), []);
});

import { DatabaseSync } from 'node:sqlite';
import { ScanCoordinator } from '../worker/src/scan-account-stage-entry.mjs';
import { StandardScanCoordinator } from '../worker/src/index.js';
import { followScan } from '../src/lib/followScan.ts';

// Real SQLite with the minimal Durable Object cursor/alarm interface, no network.
function localStorageFixture() {
  const db = new DatabaseSync(':memory:');
  const work = [];
  return {
    storage: {
      sql: {exec(query,...params) {
        const rows = db.prepare(query).all(...params);
        return {toArray:()=>rows};
      }},
      setAlarm: async () => {},
    },
    waitUntil(promise) {work.push(promise);},
    wait: () => Promise.all(work),
    db
  };
}
const sid='scan-12345678-1234-4abc-a123-123456789abc';
function taskRequest({owner=true, status=false, session=sid}={}) {
  const headers={'x-tavue-client':'offline_fixture_123','x-scan-unmetered':owner?'1':'0',
    'x-tavue-session':session, 'x-tavue-live':'rows-v1',accept:'application/x-ndjson'};
  return status ? new Request('https://example.invalid/scan/status',{headers})
    : new Request('https://example.invalid/scan',{method:'POST',headers,body:JSON.stringify({
      images:[{base64:'QUJD',mediaType:'image/jpeg'}],targetLanguage:language,
      scanSessionId:session,scanResultMode:'compact-first-v1',menuDietaryVersion:1
    })});
}
function accountFixture(ctx, overrides={}) {
  let reservations=0;
  const state = {get:async()=>null,reserveForScan:async()=>{reservations++;return 'granted';}};
  const runner=new ScanCoordinator(ctx,{SCAN_ACCOUNT_STATE:{getByName:()=>state},
    SCAN_ACCOUNT_RATE:{limit:async()=>({success:true})},ANTHROPIC_API_KEY:'fixture',MODEL:'claude-haiku-5-5',...overrides});
  return {runner,reservations:()=>reservations};
}

for (const owner of [true,false]) test('disconnect before final save, resume 63 rows once, owner='+owner,async t=>{
  const ctx=localStorageFixture();
  const {runner,reservations}=accountFixture(ctx);
  let feed, calls=0;
  const mock=new ReadableStream({start(c){feed=c;}});
  t.mock.method(globalThis,'fetch',async (_,init)=>{
    calls++;
    const params=JSON.parse(init.body);
    assert.equal(params.model,'claude-haiku-5-5');
    assert.equal(params.output_config.effort,'low');
    assert.equal(params.output_config.format.type,'json_schema');
    return new Response(mock,{headers:{'content-type':'text/event-stream'}});
  });
  const r=await runner.fetch(taskRequest({owner}));
  const reader=r.body.getReader();
  const input=structuredClone(fixture);
  input.s[0].r.push({...input.s[0].r[0],o:'Last dish',t:'最后一道菜'});
  const enc=new TextEncoder();
  feed.enqueue(enc.encode(delta(JSON.stringify(input))));
  for(let i=0;i<63;i++) assert.equal(JSON.parse(new TextDecoder().decode((await reader.read()).value)).index,i);
  await reader.cancel();
  assert.equal((await runner.fetch(taskRequest({owner}))).status,409);
  assert.equal((await runner.fetch(taskRequest({status:true}))).status,202);
  feed.enqueue(enc.encode(end));feed.close();
  await ctx.wait();
  const back=await runner.fetch(taskRequest({status:true}));
  assert.equal(back.status,200);
  const confirmed=await back.json();
  assert.equal(confirmed.dishes.length,63);
  assert.equal(confirmed.dishes[62].translated_name,'最后一道菜');
  assert.deepEqual(await (await runner.fetch(taskRequest({owner}))).json(),confirmed);
  assert.equal(calls,1);
  assert.equal(reservations(),owner?0:1);
  const second=accountFixture(localStorageFixture()).runner;
  assert.equal((await second.fetch(taskRequest({status:true}))).status,404);
  assert.equal((await runner.fetch(taskRequest({status:true,session:"invalid"}))).status,400);
  ctx.db.exec("UPDATE jobs SET deadline=0");
  await runner.alarm();
  assert.equal((await runner.fetch(taskRequest({status:true}))).status,410);
  assert.equal(ctx.db.prepare("SELECT result FROM jobs").get().result,null);
  assert.equal((await runner.fetch(taskRequest({owner}))).status,410);
  assert.equal(calls,1);
});

test('concurrent session claims are atomic and failures do not repeat inference',async t=>{
  const ctx=localStorageFixture();
  const {runner}=accountFixture(ctx);
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw new Error('offline');});
  const two=await Promise.all([runner.fetch(taskRequest()),runner.fetch(taskRequest())]);
  await ctx.wait();
  assert.equal(calls,1);
  assert.equal(two.filter(r=>r.status===200).length,1);
  assert.equal((await runner.fetch(taskRequest({status:true}))).status,422);
  assert.equal(calls,1);
});

test('model not available falls back to Haiku 4.5 with compatible settings only on denial',async t=>{
  const {runner}=accountFixture(localStorageFixture());
  const calls=[];
  t.mock.method(globalThis,'fetch',async(_,init)=>{
    const body=JSON.parse(init.body);
    calls.push(body);
    if (calls.length===1) return new Response(null,{status:404});
    return new Response(delta(JSON.stringify(fixture))+end,{headers:{'content-type':'text/event-stream'}});
  });
  const data=await readScanStream(await runner.fetch(taskRequest()),()=>{});
  assert.equal(data.headers.get("X-Tavue-Model"),"claude-haiku-4-5-20251001");
  assert.equal((await data.json()).dishes.length,62);
  assert.deepEqual(calls.map(c=>c.model),['claude-haiku-5-5','claude-haiku-4-5-20251001']);
  assert.equal(calls[1].output_config.effort,undefined);
});

test('standard scan continues in the coordinator and replays without another request',async t=>{
  const ctx=localStorageFixture();
  const runner=new StandardScanCoordinator(ctx, {FEEDBACK:{get:async()=>null},
    SCAN_BURST_LIMITER:{limit:async()=>({success:true})}, ANTHROPIC_API_KEY:'fixture'});
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    return Response.json({content:[{type:'text',text:JSON.stringify({dishes:[{original_name:'Soup',translated_name:'汤',flags:[],ingredients:[]}]})}]});
  });
  const result=await runner.fetch(taskRequest());
  assert.equal(result.status,200);
  const recovered=await runner.fetch(taskRequest({status:true}));
  assert.deepEqual(await recovered.json(),await result.json());
  assert.equal(calls,1);
});

test('foreground resumes by lookup only, even with original connection suspended',async()=>{
  let posts=0, reads=0, active, disposed=0;
  const result=followScan(()=>{posts++;return new Promise(()=>{});},async()=>{
    reads++;
    return reads===1?new Response(null,{status:202}):Response.json({dishes:[{}]});
  }, fn=>{active=fn;return ()=>disposed++;},undefined,1);
  active();active();
  assert.equal((await (await result).json()).dishes.length,1);
  assert.deepEqual([posts,reads,disposed],[1,2,1]);
});
test('cold start and lost network only poll and never replay an image',async()=>{
  let posts=0;
  for(const upload of [undefined,async()=>{posts++;throw new Error('drop');}]) {
    const result=await followScan(upload,async()=>Response.json({dishes:[{}]}),()=>()=>{},undefined,1);
    assert.equal(result.status,200);
  }
  assert.equal(posts,1);
});
test('cancel stops resume and clears subscriptions',async()=>{
  const ctl=new AbortController();
  let released=0;
  const result=followScan(undefined,()=>new Promise(()=>{}),()=>()=>released++,ctl.signal);
  ctl.abort();
  await assert.rejects(result,{name:'AbortError'});
  assert.equal(released,1);
});

import { attachPhotoJob } from '../worker/src/photo-dispatch.ts';
test('55 dishes on a separately deployed queue use the registered job and skip unsupported alias RPC', async () => {
  const job = {id:'a'.repeat(64),images:Array.from({length:55},(_,i)=>i===3?'asset':null),pending:54};
  let calls=0, aliases=0;
  const result = await attachPhotoJob(true,async()=>{calls++;return job;},async()=>{
    aliases++;throw new Error('unsupported RPC');
  });
  assert.equal(calls,1);
  assert.equal(aliases,0);
  assert.deepEqual(result,job);
  assert.equal(result.images[3],'asset');
});
test('local photo enqueue recovers null and rejected dispatch without rerunning the scanner',async()=>{
  for(const deferred of [async()=>null,async()=>{throw new Error('offline');}]) {
    const result=await attachPhotoJob(false,async()=>({id:'registered'}),deferred);
    assert.equal(result.id,'registered');
  }
  const result=await attachPhotoJob(false,async()=>assert.fail(),async()=>({id:'alias'}));
  assert.equal(result.id,'alias');
});

import { formatPrintedPrice, parseMoney } from '../src/lib/printedPrice.ts';
import { menuAudit } from '../src/lib/menuAudit.ts';
import { compactPrompt } from '../worker/src/scan-compact.mjs';

test('keep quantity pairs, unit denominators, unlabelled alternatives and market prices intact', () => {
  const gbp = value => formatPrintedPrice(value, 'GBP', '£');
  assert.equal(gbp('three 9 / six 17.5 / dozen 33'), 'three £9 / six £17.50 / dozen £33');
  assert.equal(gbp('£8.5/100g'), '£8.50 / 100g');
  assert.equal(gbp('6/9.5'), '£6 / £9.50');
  assert.equal(gbp('Market price'), 'Market price');
  assert.equal(gbp('3.5 per person'), '£3.50 per person');
  assert.equal(gbp('€6.5 / €12'), '€6.5 / €12');
  assert.equal(gbp('100g / 200g'), '100g / 200g');
  assert.equal(formatPrintedPrice('9.5/100g', '', ''), 'Price 9.5 / 100g');
  assert.equal(formatPrintedPrice('1,200', 'JPY', '¥'), '¥1,200');
  assert.equal(parseMoney('€8,5'), 8.5);
  assert.equal(parseMoney('$1,200'), 1200);
});

test('price column on the left of a three-column page supports fractional and unit prices in previews', () => {
  const names = ['Roast roots', 'Herb salad', 'Grilled fish'];
  const rows = names.flatMap((text,i) => [
    {text,x:.04,y:.12+i*.05,width:.14,height:.02,confidence:.98},
    {text:['8.5','11/13.5','9.5/100g'][i],x:.23,y:.12+i*.05,width:.07,height:.02,confidence:.98}
  ]);
  assert.deepEqual(previewNames(rows), names);
  assert.deepEqual(previewNames(rows.slice(0,4)), []);
});

test('compact instructions distinguish shared sections, meal boxes and dish-specific extras', () => {
  const prompt = compactPrompt('French');
  assert.match(prompt,/shared EACH price/);
  assert.match(prompt,/quantity\/price pairs/);
  assert.match(prompt,/set meals even in footer boxes/);
  assert.match(prompt,/dish-specific modifiers/);
});

test('dense synthetic menu keeps same-name rows by section and counts attached options separately', () => {
  const sections = [4,2,11,9,4,4,5,9,14,2].map((size,i) => ({
    o:'Section '+i, t:'Section '+i, r:Array.from({length:size},(_,j)=>({
      o:'Choice '+j,t:'Choice '+j,p:i===6?'4':String(i+1),n:''
    }))
  }));
  sections[1].r[0].p='three 9 / six 17 / dozen 32';
  sections[3].r[0].p='7/100g';
  sections[4].r[0].p='8/100g';
  sections[7].r[0].a=[{o:'Add garnish',t:'Add garnish',p:'+1'}];
  const {dishes}=expandCompactScan(expandLiveMenu({l:'en',c:'GBP',s:sections}),'GBP');
  assert.equal(dishes.length,64);
  assert.deepEqual(dishes.filter(d=>d.original_name==='Choice 0').slice(3,5).map(d=>d.price),['7/100g','8/100g']);
  const view=menuAudit(dishes);
  assert.match(view,/Rows · 64 · Attached options · 1/);
  assert.match(view,/Unit prices · 2 · Multi-price · 1/);
  assert.match(view,/Section 5 · 4\nSection 6 · 5/);
  assert.match(view,/No job attached/);
  assert.doesNotMatch(view,/Choice|garnish/);
});

test('menu audit separates queued, failed and available assets without revealing job identifiers', () => {
  const job = {id:'private-token',images:['private-asset',null,null],pending:1,unavailable:1,states:['ready','queued','failed']};
  const rows=[{},{},{}];
  const view=menuAudit(rows,job);
  assert.match(view,/Server images · 1 \/ 3/);
  assert.match(view,/queued 1 · failed 1/);
  assert.doesNotMatch(view,/private/);
  assert.match(menuAudit(rows.slice(1),job),/mismatch/);
});

test('parse checkpoints are cumulative and omit malformed or unrelated values', () => {
  assert.deepEqual(serverTimingLines('modelheaders;dur=2400, firstrow;dur=3400, secret;dur=10'),
    ['Parse to model headers · 2.4 s','Parse to first row · 3.4 s']);
  assert.deepEqual(serverTimingLines('modelheaders;dur=bad, firstrow;dur=-1'),[]);
});

import { mergePrintedNotes } from '../src/lib/printedMenuCopy.ts';
test('out of order note batches preserve earlier translations and skip dishes with no note', () => {
  const indices = [1,4,6];
  const first = mergePrintedNotes(new Map(),indices,2,[{printed_note_translated:'柠檬'}]);
  const next = mergePrintedNotes(first,indices,0,[{printed_note_translated:'葱'}, {printed_note_translated:' '}]);
  assert.deepEqual([...first],[[6,'柠檬']]);
  assert.deepEqual([...next],[[6,'柠檬'],[1,'葱']]);
});

import { queueFixture } from './photo-queue-fixture.mjs';
import { availableSlots, backOffPhotos, photoSlots } from '../worker/src/photo-capacity.ts';
import { initialPhotoJob } from '../src/lib/photoRefresh.ts';

test('same 55 cold photos, six versus three slots, with identical simulated generation time and no repeat calls', async t => {
  for (const slots of [3,6]) await t.test('slots '+slots, async sub => {
    sub.mock.timers.enable({apis:['Date','setTimeout'],now:1_800_000_000_000});
    const q = queueFixture(sub,String(slots),()=>new Promise(resolve=>setTimeout(resolve,4000)));
    const initial = await q.enqueue(55);
    const start = Date.now();
    let first, firstScreen, max=0;
    const step=async()=>{
      const snapshot=q.queue.status(initial.id);
      max=Math.max(max,snapshot.states.filter(s=>s==='running').length);
      if(snapshot.images.some(Boolean)) first??=Date.now()-start;
      if(snapshot.images.slice(0,4).every(Boolean)) firstScreen??=Date.now()-start;
    };
    let loops=0;
    while(q.alarm()!==null && ++loops<10) {
      sub.mock.timers.tick(Math.max(0,q.alarm()-Date.now()));
      let done=false;
      const run=q.queue.alarm().then(()=>{done=true;});
      await tick();
      for(let i=0;!done && i<40;i++) {
        await step();
        sub.mock.timers.tick(4000);
        await tick();
      }
      assert.ok(done);
      await run;
      await step();
    }
    const final=q.queue.status(initial.id);
    assert.equal(max,slots);
    assert.equal(first,4000);
    assert.equal(firstScreen,slots===3?8000:4000);
    assert.equal(final.pending,0);
    assert.equal(new Set(final.images.filter(Boolean)).size,55);
    assert.equal(q.calls.length,55);
    sub.diagnostic(JSON.stringify({slots,first,firstScreen,all:Date.now()-start,ready:55}));
    const cached=await q.enqueue(55);
    assert.deepEqual(cached.images,final.images);
    await q.queue.alarm();
    assert.equal(q.calls.length,55);
  });
});

test('provider overload pauses the entire queue across restart and limits the next round', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_800_000_000_000});
  const q=queueFixture(t,'6',n=>n<=6 ? new Response(null,{status:429,headers:{'Retry-After':'20'}}) : null);
  const job=await q.enqueue(12);
  await q.queue.alarm();
  assert.equal(q.calls.length,6);
  assert.equal(q.alarm(),Date.now()+20000);
  const next=q.create();
  await next.alarm();
  assert.equal(q.calls.length,6);
  t.mock.timers.tick(20000);
  const run=next.alarm();
  await Promise.resolve();
  assert.equal(q.calls.length,9);
  await run;
  assert.equal(next.status(job.id).pending,0);
  assert.equal(q.calls.length,18);
  assert.equal(q.db.prepare('SELECT count(*) AS n FROM photo_attempt_retries').get().n,6);
});

test('explicit tap beats new first screen and older backlog still finishes',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
  const q=queueFixture(t,'1');
  const old=await q.enqueue(10);
  t.mock.timers.tick(25000);
  await q.enqueue(8,'other');
  assert.equal(await q.queue.prioritize('fixture-client',old.id,8),true);
  await q.queue.alarm();
  assert.deepEqual(q.calls.slice(0,6),['dish8','other0','other1','other2','other3','dish0']);
  assert.equal(q.calls.length,18);
});

test('parallelism remains bounded and overload decays without increasing retries',()=>{
  assert.equal(photoSlots('12'),3);
  assert.equal(photoSlots(undefined),3);
  assert.equal(photoSlots('6'),6);
  assert.equal(photoSlots('3'),3);
  const limited=backOffPhotos(6,undefined,0,null);
  assert.equal(availableSlots(6,limited,1),0);
  assert.equal(availableSlots(6,limited,10000),3);
  const twice=backOffPhotos(6,limited,11000,null);
  assert.equal(availableSlots(6,twice,41000),1);
  assert.equal(availableSlots(6,twice,101000),6);
});

test('a fresher job snapshot wins and a quick check publishes first-screen images',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const cold={...waiting,images:[null,null],pending:2};
  assert.equal(initialPhotoJob(waiting,cold),waiting);
  assert.equal(initialPhotoJob(cold,waiting),waiting);
  assert.equal(initialPhotoJob(cold,{...ready,id:'another'}),cold);
  const frames=[];
  let reads=0;
  const watcher=watchPhotos(cold,2,async()=>++reads===1?cold:waiting,s=>frames.push(s));
  await tick();
  t.mock.timers.tick(800);
  await tick();
  assert.equal(frames.at(-1).images[0],'first');
  watcher.stop();
});

test('six slots reserve only the remaining daily and monthly attempts', async t=>{
  const q=queueFixture(t,'6');
  const day=new Date().toISOString().slice(0,10);
  const month='month:'+day.slice(0,7);
  const add=q.db.prepare('INSERT INTO attempts VALUES (?, ?)');
  add.run(day,398);
  add.run(month,4998);
  const job=await q.enqueue(18);
  await q.queue.alarm();
  assert.equal(q.calls.length,2);
  assert.equal(q.queue.status(job.id).pending,16);
  assert.equal(q.db.prepare('SELECT count FROM attempts WHERE id=?').get(day).count,400);
  assert.equal(q.db.prepare('SELECT count FROM attempts WHERE id=?').get(month).count,5000);
  assert.ok(q.alarm()>Date.now());
  await q.queue.alarm();
  assert.equal(q.calls.length,2);
});

test('duplicate enqueue during generation shares work, while blocked and repeated failures stop', async t=>{
  t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const q=queueFixture(t,'6',async n=>{
    await gate;
    return new Response(null,{status:n===1?403:503});
  });
  const job=await q.enqueue(2);
  const run=q.queue.alarm();
  await tick();
  const duplicate=await q.enqueue(2);
  assert.equal(duplicate.id,job.id);
  assert.equal(q.calls.length,2);
  release();
  await run;
  t.mock.timers.tick(10000);
  await q.queue.alarm();
  assert.equal(q.calls.length,3);
  assert.equal(q.queue.status(job.id).unavailable,2);
  assert.equal(q.alarm(),null);
});

const pastaRows = [
  ['À la Carbonara, recette italienne authentique', '正宗意式培根蛋面', '140 Dhs'],
  ['Carbonara, Authentic Italian Recipe', '经典意式培根蛋面', ''],
  ['À la Bolognaise, sauce mijotée maison', '自制慢炖肉酱面', '160 Dhs'],
  ['Bolognese with Homemade Slow-Cooked Sauce', '意式肉酱配慢炖酱', ''],
  ['Ravioles fraîches farcies aux épinards & ricotta crémeuse', '菠菜乳清干酪意大利面饺', '160 Dhs'],
  ['Fresh Ravioli Stuffed with Spinach & Creamy Ricotta', '菠菜乳清干酪馅意大利面饺', ''],
  ['Au saumon fumé, parfum d’aneth frais', '烟熏三文鱼配新鲜莳萝香气', '180 Dhs'],
  ['With Smoked Salmon & Fresh Dill', '烟熏三文鱼和新鲜莳萝', ''],
].map(([o,t,p]) => ({o,t,p,n:'',a:[],f:[],d:[],m:[]}));
const pastaMenu = rows => ({l:'French', c:'MAD', s:[{o:'Pâtes / Pasta',t:'意面',r:rows}]});
test('French and English captions share one orderable pasta row and one price', () => {
  const menu = expandCompactScan(pastaMenu(pastaRows),'GBP');
  assert.deepEqual(menu.dishes.map(d=>d.price), ['140 Dhs','160 Dhs','160 Dhs','180 Dhs']);
  assert.deepEqual(menu.dishes.map(d=>d.original_name), pastaRows.filter(r=>r.p).map(r=>r.o));
  assert.equal(menu.currency,'MAD');
});

import { orderableDishes } from '../shared/bilingualMenu.mjs';
import { resumePrintedNotes } from '../src/lib/printedMenuCopy.ts';

test('legacy menus keep original row references and photo and translation offsets', () => {
  const originals = pastaRows.map(r => expandCompactScan(pastaMenu([r]),'GBP').dishes[0]);
  const displayed = orderableDishes(originals);
  assert.deepEqual(displayed.map(d => originals.indexOf(d)), [0,2,4,6]);
  assert.equal(originals.length,8);
  assert.deepEqual(orderableDishes(displayed),displayed);
});

test('a shared price or similar translation cannot remove independent choices or evidence', () => {
  const [dish, caption] = pastaRows.slice(4,6);
  for (const change of [
    {p:'160 Dhs'}, {p:'180 Dhs'}, {o:caption.o + ' 250g'}, {o:caption.o + ' & truffle'},
    {o:dish.o}, {o:'Fresh Ravioli with Mushrooms',t:dish.t}, {o:'Gluten-free ravioli'},
    {a:[{o:'Extra cheese',t:'加芝士',p:'10'}]}, {n:'Different filling'}, {f:['milk']}, {d:['vegan']}, {m:['V']},
  ]) {
    assert.equal(expandCompactScan(pastaMenu([dish,{...caption,...change}]),'GBP').dishes.length,2);
  }
  const separate = pastaMenu([dish]);
  separate.s.push({...separate.s[0],o:'Specials',r:[caption]});
  assert.equal(expandCompactScan(separate,'GBP').dishes.length,2);
  assert.equal(expandCompactScan(pastaMenu([{...dish,p:''},caption]),'GBP').dishes.length,2);
  const retained = {...dish,a:[{o:'Cheese',t:'芝士',p:'10 Dhs'}],f:['milk'],m:['V']};
  const rows = expandCompactScan(pastaMenu([retained,caption]),'GBP').dishes;
  assert.equal(rows.length,1);
  assert.equal(rows[0].menu_addons[0].price,'10 Dhs');
  assert.deepEqual(rows[0].menu_allergens,['milk']);
  assert.deepEqual(rows[0].printed_markers,['V']);
});

test('live captions do not shift subsequent stream indexes or reach the saved scan', async t => {
  let calls=0;
  t.mock.method(globalThis,'fetch',async (_,init)=>{
    calls++;
    assert.match(JSON.parse(init.body).system,/bilingual or multilingual/);
    return new Response(delta(JSON.stringify(pastaMenu(pastaRows)))+end,{headers:{'content-type':'text/event-stream'}});
  });
  const saved=[], frames=[];
  const response = await scanner.fetch(new Request('https://example.invalid/scan',{
    method:'POST', headers:{accept:'application/x-ndjson','x-tavue-live':'rows-v1','x-tavue-client':'offline_fixture_123'},
    body:JSON.stringify({images:[{base64:'QUJD',mediaType:'image/jpeg'}],targetLanguage:language,
      scanSessionId:'scan-pasta123456-12345',scanResultMode:'compact-first-v1',menuDietaryVersion:1})
  }),{SCAN_TEXT_FIRST:'true',SCAN_TEXT_FIRST_ONLY:'true',ANTHROPIC_API_KEY:'fixture',
    SCAN_BURST_LIMITER:{limit:async()=>({success:true})},
    SCAN_LIMITS:{get:async()=>null,put:async(k,v)=>{if(v.startsWith('{'))saved.push(JSON.parse(v));}}});
  const final = await (await readScanStream(response,(_,__,frame)=>frames.push(frame.dishes.length))).json();
  assert.equal(calls,1);
  assert.deepEqual(frames,[1,2,3,4]);
  assert.equal(final.dishes.length,4);
  assert.deepEqual(saved[0].dishes,final.dishes);
});

const noteDishes = ['one',null,'two','three'].map((printed_note,i)=>({original_name:'Dish '+i,printed_note}));
const noteRow = printed_note_translated => ({printed_note_translated});
test('interrupted note batches resume only missing rows, then cold reopen makes zero translation calls', async () => {
  let raw=null, display, calls=[];
  const save=value=>{raw=value;};
  const show=values=>{display=values;};
  const first=new AbortController();
  await resumePrintedNotes(noteDishes,language,first.signal,raw,async (missing,publish)=>{
    calls.push(missing.map(d=>d.printed_note));
    publish(1,[noteRow('二'),noteRow('三')]);
    first.abort();
    return [noteRow('late')];
  },show,save);
  assert.deepEqual([...display],[[2,'二'],[3,'三']]);
  const signal=new AbortController().signal;
  await resumePrintedNotes(noteDishes,language,signal,raw,async missing=>{
    calls.push(missing.map(d=>d.printed_note));
    return [noteRow('一')];
  },show,save);
  display=null;
  await resumePrintedNotes(noteDishes,language,signal,raw,assert.fail,show,assert.fail);
  assert.deepEqual([...display],[[0,'一'],[2,'二'],[3,'三']]);
  assert.deepEqual(calls,[['one','two','three'],['one']]);
});

test('legacy note cache works offline and invalid entries never cross languages or slots', async () => {
  const signal=new AbortController().signal;
  const old=rows=>JSON.stringify({choice:language,translated:{[language]:rows}});
  const complete=old(['一','二','三'].map(noteRow));
  await resumePrintedNotes(noteDishes,language,signal,complete,assert.fail,
    values=>assert.deepEqual([...values],[[0,'一'],[2,'二'],[3,'三']]),assert.fail);
  for(const [lang,raw,expected] of [
    ['Japanese',complete,3],[language,'{',3],[language,old([noteRow('错误')]),3],
    [language,old([noteRow('一'),noteRow(123),noteRow(' ')]),2],
  ]) {
    let sent;
    await resumePrintedNotes(noteDishes,lang,signal,raw,async missing=>{
      sent=missing.length;
      return [];
    },()=>{},assert.fail);
    assert.equal(sent,expected);
  }
});
