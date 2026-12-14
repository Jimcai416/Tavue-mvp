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
