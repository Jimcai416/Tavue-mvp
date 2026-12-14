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
const {previewNames}=load("src/lib/scanPreview.ts",{});
const {previewTitle,quickLabels,likelyEnglish,reviewedName}=load("src/lib/earlyMenu.ts",{});
const zh="Chinese (Simplified)";
const lines=["PUDDINGS","Sticky Toffee Pudding ~","Peanut Butter Shortbread ~","salted caramel ice cream, Original Beans chocolate","Hot Chocolate Tart ~","lemon curd, yoghurt sorbet","blackcurrant compote, lemon granita","bourbon custard"].map((text,i)=>({text,x:.12,y:i*.05,width:.6,height:.03,confidence:.95}));
const names=Array.from(previewNames(lines),previewTitle);
assert.deepEqual(names,["Sticky Toffee Pudding","Peanut Butter Shortbread","Hot Chocolate Tart"]);
assert.ok(likelyEnglish(names));
assert.deepEqual([...quickLabels(names,[],zh)],["太妃糖布丁","花生酱黄油酥饼","热巧克力挞"]);
assert.equal(reviewedName("Sticky Toffee Pudding ~ 10",zh),"太妃糖布丁");
assert.equal(quickLabels(["Lemon Cake ~"],[{language:zh,result:{dishes:[{original_name:"Lemon Cake ~ 10",translated_name:"柠檬蛋糕"}]}}],zh)[0],"柠檬蛋糕");
const {menuPrice}=load("src/lib/currency.ts",{"@react-native-async-storage/async-storage":{},"./storage":{}});
assert.equal(menuPrice("3.50 for 3","GBP"),"£3.50 for 3");
assert.equal(menuPrice("4 per slice","GBP"),"£4 per slice");
console.log("Dessert preview and grouped prices passed");
