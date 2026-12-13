const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, imports, extra = {}) {
  const source = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, process, setTimeout, AbortController, ...extra,
    require(name) {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
  });
  return exports;
}
const copy = load('src/lib/savedMenuCopy.ts', {});
const zh = 'Chinese (Simplified)', tw = 'Chinese (Traditional)';
const {quickLabels, likelyEnglish} = load('src/lib/earlyMenu.ts',{});
const history = label => ({language:zh,result:{dishes:[{original_name:'Tofu',translated_name:label,price:9}]}});
assert.deepEqual([...quickLabels(['  SALMON ','Tofu','Tofu roll'],[history('豆腐')],zh)],['三文鱼','豆腐','']);
assert.equal(quickLabels(['Tofu'],[history('豆腐'),history('炸豆腐')],zh)[0],'');
assert.equal(quickLabels(['Tofu'],[history('豆腐 £8')],zh)[0],'');
assert.deepEqual([...quickLabels(['Tofu','Chicken pho'],[history('豆腐')],tw)],['','雞肉河粉']);
assert.ok(likelyEnglish(['Fried chicken','Steamed rice']));
assert.ok(!likelyEnglish(['Roast','Roast','Roast']));
const {previewNames} = load('src/lib/scanPreview.ts',{});
const line=(text,x=0,confidence=.95)=>({text,x,y:0,width:.25,height:.04,confidence});
assert.deepEqual([...previewNames([line('Risotto 14,50 €'),line('Burrata … 12€'),line('Soup 3.50'),line('Table 12'),line('Tel 0800123456')])],['Risotto','Burrata','Soup']);
assert.equal(previewNames([line('Duck'),line('14,50 €',.32,.3)]).length,0);
assert.equal(previewNames([line('Duck'),line('14,50 €',.32)])[0],'Duck');

const printed=load('src/lib/printedMenuCopy.ts',{}), batch=load('src/lib/menuTranslationBatches.ts',{});
const translate = fetch => load('src/lib/savedMenuLanguage.ts',{
  '@react-native-async-storage/async-storage':{},'../config':{API_CLIENT_HEADER:'test'},
  './identity':{getClientId:async()=>'c'},'./installedMenuTranslation':{},
  './menuTranslationBatches':batch,'./savedMenuCopy':copy,'./printedMenuCopy':printed
},{process:{env:{EXPO_PUBLIC_TAVUE_MENU_TRANSLATION_ORIGIN:'https://example.invalid'}},fetch}).translateSavedMenu;
const dishes = Array.from({length:31},(_,i)=>({original_name:'Dish '+i,original_category:'Starters',price:7}));
const response=rows=>({ok:true,json:async()=>({rows:rows.map(row=>({...row,translated_name:'菜'+row.id,category:'启动器'}))})});
(async()=>{
  let release;
  const wait=new Promise(resolve=>{release=resolve});
  const calls=[], starts=[];
  const run=translate(async(_,req)=>{
    const {rows}=JSON.parse(req.body);
    calls.push(rows.length);
    if(!rows[0].id) await wait;
    return response(rows);
  });
  const pending=run(dishes,'English',zh,new AbortController().signal,undefined,{forceOnline:true,onBatch(start,rows){
    starts.push(start);
    assert.equal(rows[0].translated_name,'菜'+start);
    assert.equal(rows[0].category,'前菜');
    assert.ok(!('price' in rows[0]));
  }});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[16,15]);
  assert.deepEqual(starts,[16]);
  release();
  const result=await pending;
  assert.deepEqual(Array.from(result.rows,row=>row.translated_name),dishes.map((_,i)=>'菜'+i));
  calls.length=0;
  await run(dishes.map(d=>({...d,description:'x'.repeat(100)})),'English',zh,new AbortController().signal,undefined,{forceOnline:true});
  assert.deepEqual(calls,[10,10,10,1]);
  for(const cancel of [true,false]){
    const ctrl=new AbortController();
    let published=false;
    const bad=translate(async(_,req)=>{
      const {rows}=JSON.parse(req.body);
      if(cancel)ctrl.abort();
      else rows[0].id=999;
      return response(rows);
    });
    await assert.rejects(bad(dishes,'English',zh,ctrl.signal,undefined,{forceOnline:true,onBatch(){published=true}}),cancel?/cancelled/i:/Incomplete/);
    assert.equal(published,false);
  }
  console.log('Local previews, batch offsets, cancellation and invalid IDs passed');
})().catch(error=>{console.error(error);process.exitCode=1});
