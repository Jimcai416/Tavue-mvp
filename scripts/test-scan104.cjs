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
const dish = { original_category: 'Starters:', category: '启动器', translated_name: '春卷' };
assert.equal(copy.polishMenuCopy(dish,dish,zh).category,'前菜');
assert.equal(copy.polishMenuCopy(dish,dish,'English'),dish);
assert.equal(copy.originalMenuCopy(dish).category,'Starters:');
assert.equal(copy.cuisineTitle('Vietnamese',zh),'越南菜');
assert.equal(copy.cuisineTitle('Italian cuisine',tw),'義大利菜');
assert.equal(copy.cuisineTitle('Le Viet',zh),'Le Viet');
const {previewNames} = load('src/lib/scanPreview.ts', {});
const line = (text,x=0,confidence=.95)=>({text,x,y:0,width:.25,height:.04,confidence});
assert.deepEqual([...previewNames([line('Ribeye £21.99'),line('Tofu'),line('£7',.38),line('Duck £11',0,.2),line('Tofu')])],['Ribeye','Tofu']);
assert.equal(previewNames([line('Call 08000 £2'),line('£7')]).length,0);
(async()=>{
 let offline = false, saved = 0, recovered = "", release, writes = 0, requests = 0, queue = '[]';
 const blocked = new Promise(resolve=>{release=resolve});
 const api = load("src/lib/api.ts",{
   "./accountChannel":{testAccountChannel:true},
   "@react-native-async-storage/async-storage":{default:{getItem:async()=>queue,setItem:async(k,v)=>{writes++;queue=v}}},
   "react-native":{Platform:{OS:'ios'}},
   "expo-file-system/legacy":{documentDirectory:'file://',makeDirectoryAsync:async()=>{},writeAsStringAsync:async()=>{},deleteAsync:async()=>{},readAsStringAsync:async()=>'x',EncodingType:{Base64:'base64'}},
   "./identity":{getClientId:async()=>'client'},"./accountAuth":{},"./history":{saveScan:async()=>{saved++}},
   "../config":{API_CLIENT_HEADER:'x-tavue-client'},"./photoPreview":{},
   "./compactScanCrops":{compactScanEnabled:true,compactScanCrops:()=>blocked}
 },{process:{env:{EXPO_PUBLIC_TAVUE_SCAN_TEXT_FIRST:"1",EXPO_PUBLIC_TAVUE_INTERNAL_SCAN_ORIGIN:"https://15eb4220-dishlens-api.jimcai416.workers.dev"}},
 setTimeout:()=>0,setInterval:()=>0,fetch:async()=>{requests++;if(offline)return new Response('{}',{status:503});return new Response('{"dishes":[]}')}});
 const run=api.scanMenuPages([{base64:'x', mediaType:'image/jpeg'}]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(writes,1);
 await api.drainQueuedScans();
 assert.equal(requests,0,'resume during OCR must not start a second scan');
 release([]);
 await run;
 assert.equal(requests,1);
 assert.equal(queue,'[]');
 offline=true;
 let id;
 await assert.rejects(api.scanMenuPages([{base64:'x',mediaType:'image/jpeg'}]), error=>{
   id=error.queuedId;
   return !!id && error.code==="scan_queued";
 });
 const unsubscribe=api.onScanRecovered(key=>{recovered=key});
 await api.drainQueuedScans();
 assert.equal(saved,0,"respect retry cooldown");
 const jobs=JSON.parse(queue);
 jobs[0].nextAttemptAt=0;
 queue=JSON.stringify(jobs);
 offline=false;
 await Promise.all([api.drainQueuedScans(),api.drainQueuedScans()]);
 assert.equal(recovered,id);
 assert.equal(saved,1);
 assert.equal(queue,'[]');
 unsubscribe();
 console.log("OK: original preview, menu headings, queue resume during OCR");
})().catch(e=>{ console.error(e); process.exitCode=1 });

// Exercise the actual native tab tree without UIKit. The scan must stay in its
// own keyed stack while another tab is active.
{
 const React = require("react");
 const output = ts.transpileModule(fs.readFileSync("src/components/RootNavigation.ios.tsx","utf8"),{compilerOptions:{
   jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
 }}).outputText;
 const imports = {
   react:{default:React,useState:x=>[x,()=>{}]},
   "react-native":{StyleSheet:{create:x=>x},Platform:{OS:"ios"},useWindowDimensions:()=>({width:390,height:840})},
   "react-native-safe-area-context":{useSafeAreaInsets:()=>({top:40,left:0,right:0})},
   "react-native-screens":{Tabs:{Host:"Host",Screen:"Tab"},ScreenStack:"Stack",ScreenStackItem:"Item"},
   "../lib/i18n":{useT:()=>key=>key},"../appearance":{useAppearance:()=>({colors:{}})},
   "./NativeTabContent":{default:"Content"},"./nativeStatusInsets":{NativeStatusTop:{Provider:"Top"},NativeProfileRail:{Provider:"Rail"}}
 };
 const out={};
 vm.runInNewContext(output,{exports:out,require:name=>imports[name]});
 for (const activeTab of ["scan","orderHistory","profile"]) {
   const host=out.default({activeTab,scanSlot:"live scan",scanState:"running",children:"other"});
   const scan=host.props.children[0];
   assert.equal(scan.key,"scan");
   assert.equal(scan.props.title,"scanWorking");
   assert.equal(scan.props.children.props.children[0].props.children.props.children.props.children,"live scan");
 }
 const ready=out.default({activeTab:"profile",scanState:"ready",children:"profile"});
 assert.equal(ready.props.children[0].props.title,"scanReady");
 console.log("OK: native tab tree keeps scan mounted and announces ready");
}

// A stale thumbnail must not trigger duplicate downloads or retry indefinitely.
{
 const React=require("react");
 let scheduled, cleanup, attempt=0, failures=0;
 const timer={current:null};
 const output=ts.transpileModule(fs.readFileSync("src/components/GeneratedDishPhoto.tsx","utf8"),{
   compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const out={};
 vm.runInNewContext(output,{
   exports:out, require:name=>name==="react"?{default:{...React,useRef:()=>timer},createContext:React.createContext,
     useState:()=>[attempt,fn=>{attempt=fn(attempt)}],useEffect:fn=>{cleanup=fn()}}:
     name==="react-native"?{StyleSheet:{create:v=>v},View:"View",Image:"Image",Text:"Text"}:{fonts:{}},
   setTimeout:(fn,delay)=>{scheduled={fn,delay};return 1},clearTimeout:()=>{scheduled=null}
 });
 const component=out.default({source:{uri:"https://example.invalid/image"},generated:true,onError:()=>{failures++}});
 const render=()=>component.type(component.props).props.children[0].props;
 for(const delay of [900,3000]){
   const props=render();
   props.onError();
   assert.equal(scheduled.delay,delay);
   scheduled.fn();
 }
 render().onError();
 assert.equal(failures,1);
 attempt=0;
 render().onError();
 cleanup();
 assert.equal(scheduled,null);
 console.log("OK: two bounded thumbnail retries, cleanup on unmount");
}
