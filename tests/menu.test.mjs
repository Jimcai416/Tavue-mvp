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
