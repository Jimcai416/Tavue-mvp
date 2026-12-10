const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync("src/lib/wineProducerInfo.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, strict: true },
}).outputText;
const exportsObject = {};
vm.runInNewContext(js, { exports: exportsObject });
const { getWineProducerInfo, shouldReplaceGenericWineIngredients, wineDetailLabels } = exportsObject;
const url = "https://www.mumm.com/en-gb/product/cordon-rouge-new-design/";

for (const recognized of [
  '2WW003 Mumm, "Cordon Rouge", Remis, France',
  '2WW003 Mumm,"Cordon Rouge, Remis, France',
  'G.H. Mumm « Cordon Rouge » Reims, France',
  'MUMM CORDON ROUGE',
  'Mumm Cordon Rouge, France',
]) {
  const info = getWineProducerInfo(recognized);
  assert.equal(info?.id, "gh-mumm-cordon-rouge", recognized);
  assert.equal(info.sourceUrl, url);
  assert.deepEqual(Array.from(info.grapes), ["Pinot Noir", "Chardonnay", "Meunier"]);
}
for (const rejected of [
  'Cordon Rouge', 'Mumm', 'Mumm Rouge', 'Mumm Cordon Rosé', 'Other Cordon Rouge',
  'Mumm Napa Cordon Rouge', 'Mumm Grand Cordon Rouge', 'Mumm Cordon Rouge 2015',
  '2015 Mumm Cordon Rouge', 'Mumm Cordon Rouge Mathusalem', 'Mumm Cordon Rouge Cocktail',
  'Mumm Cordon Rouge & orange juice', 'Mumm Cordon Rouge, California',
  'Mumm Cordon Rouge, Remis, France et Moet', 'Mumm Cordon Rouge Riserva',
  'Champagne', 'Riesling', '',
]) assert.equal(getWineProducerInfo(rejected), null, rejected);

for (const generic of [undefined, [], ["葡萄"], ["Grape"], ["raisins"], ["uva"]])
  assert.equal(shouldReplaceGenericWineIngredients(generic), true);
for (const useful of [["Pinot Noir"], ["葡萄", "二氧化硫"], ["grapes and sugar"], ["牛乳"]])
  assert.equal(shouldReplaceGenericWineIngredients(useful), false);
assert.equal(wineDetailLabels("Chinese (Simplified)").menuUnspecified, "酒单未注明");
assert.equal(wineDetailLabels("Chinese (Simplified)").producerLabel, "酒庄资料");
assert.deepEqual(Array.from(wineDetailLabels("Chinese (Simplified)").grapes), ["黑皮诺", "霞多丽", "莫尼耶"]);
assert.equal(wineDetailLabels("unsupported").grapesTitle, "Grape varieties");
console.log("OK: exact Mumm matches, unsafe variants rejected, localized producer source and ingredient display rules");
