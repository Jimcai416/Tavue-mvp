const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, imports, extra = {}) {
  const source = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
     jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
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
const currency=load("src/lib/currency.ts",{"@react-native-async-storage/async-storage":{},"./storage":{}});
const {menuPrice}=currency;
for (const [price,expected] of [["6","£6"],["14/20","£14 / £20"],["£14/20","£14 / £20"],["each 4","each £4"],["£9","£9"],["28","£28"],["MP","MP"],["£12 per 100g","£12 per 100g"],["€12","€12"]]) {
  assert.equal(menuPrice(price,"GBP"),expected);
  assert.equal(menuPrice(expected,"GBP"),expected);
}
assert.equal(menuPrice("14/20",null,"价格"),"价格 14 / 20");
assert.equal(menuPrice("14,50","EUR"),"€14,50");
const {previewNames}=load("src/lib/scanPreview.ts",{});
const line=(text,y,x=.25,width=.23)=>({text,x,y,width,height:.012,confidence:.93});
const dishes=["Marinated Olives","Bucatini Cacio e Pepe","Agnolotti Carbonara","Wild Mushroom Gnocchi"];
const amounts=["6","14/20","18/24","16/22"];
for (const style of ["inline","split","dots"]) {
  const lines=dishes.flatMap((d,i)=>{
    const y=.21+i*.05;
    if(style==="split")return [line(d,y),line(amounts[i],y+.003,.81,.04)];
    return [line(d+(style==="dots"?"........":" ")+amounts[i],y,.25,.60)];
  });
  assert.deepEqual([...previewNames([line("Snacks",.21,.1,.08),...lines])],dishes);
}
assert.equal(previewNames([line("Table 12",.3),line("Telephone 080001232",.5)]).length,0);
console.log("Menu prices and OCR column previews OK");
const cart = load('src/components/OrderCart.tsx', {
  '../lib/currency':currency,'react/jsx-runtime':{},'../components/MuffinPage':{},
  '../lib/useReducedMotion':{},react:{},'react-native':{},'expo-brightness':{},
  'expo-keep-awake':{},'react-native-safe-area-context':{},'../lib/i18n':{},
  './DraggableSheet':{},'../theme':{},'../appearance':{}
});
const olives={dish:{price:'6',converted_price:'£6'},qty:2};
const pasta={dish:{price:'14/20',converted_price:'£14/£20'},qty:1};
assert.equal(cart.orderTotals([olives]).converted,12);
assert.equal(cart.originalOrderTotal([olives],'GBP'),'£12.00');
assert.equal(cart.originalOrderTotal([olives,pasta],'GBP'),null);
assert.equal(cart.orderTotals([olives,pasta]).converted,0);
