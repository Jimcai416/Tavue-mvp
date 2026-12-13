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
const {previewNames}=load('src/lib/scanPreview.ts',{});
const {quickLabels,reviewedName,previewTitle}=load('src/lib/earlyMenu.ts',{});
const zh='Chinese (Simplified)';
const line=(text,i)=>({text,x:.24+i*.001,y:.08+i*.035,width:.42,height:.015,confidence:.93});
const rows=['Wildfarmed Focaccia Sicilian olive oil','Whipped Cod’s Roe olive oil crisps',
  'Anchovies pickled shallots, salmoriglio.', 'Ricotta Toasts trevise, pistachio','Italian Salumi',
  'Please ask about allergens','Service charge','www.restaurant.test','Menu','Primi'].map(line);
const names=Array.from(previewNames(rows),previewTitle);
assert.deepEqual(names,['Wildfarmed Focaccia','Whipped Cod’s Roe','Anchovies','Ricotta Toasts','Italian Salumi']);
assert.equal(quickLabels(names,[],zh).filter(Boolean).length,5);
assert.equal(reviewedName('Wildfarmed Focaccia',zh),'Wildfarmed 佛卡夏面包');
assert.equal(reviewedName('Wildfarmed Focaccia pizza',zh),undefined);
assert.equal(reviewedName('Wildfarmed Focaccia','English'),undefined);
assert.equal(previewNames(rows.slice(0,2)).length,0);
assert.equal(previewNames(Array.from({length:20},(_,i)=>line('Soup '+String.fromCharCode(65+i),i))).length,12);
const bridge={};
const crop=load('src/lib/compactScanCrops.ts',{
  './accountChannel':{},expo:{requireOptionalNativeModule:()=>bridge},
  'react-native':{Platform:{OS:'ios'}},'expo-file-system/legacy':{},
  'expo-image-manipulator':{},'./compactScanCropPlan':{}
});
(async()=>{
 const page={uri:'file:///menu.jpg',width:1200,height:1600};
 assert.equal((await crop.accuratePreview(page)).length,0);
 bridge.readPreviewText=async()=>rows;
 assert.equal((await crop.accuratePreview(page)).length,rows.length);
 assert.equal((await crop.accuratePreview({uri:'https://example.invalid'})).length,0);
 bridge.readPreviewText=async()=>{throw new Error('Vision unavailable')};
 assert.equal((await crop.accuratePreview(page)).length,0);
 console.log('Preview without price OCR, reviewed names, and optional native retry passed');
})().catch(e=>{console.error(e);process.exitCode=1});
