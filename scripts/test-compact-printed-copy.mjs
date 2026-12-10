import {test} from "node:test";
import assert from "node:assert/strict";
import {
  compactMenuNeedsPrintedCopy, compactTranslationInput, presentTranslatedCopy,
  printedSourceLanguage, restoreCompactTranslation
} from "../src/lib/printedMenuCopy.ts";
import { originalMenuCopy, pickDishCopy } from "../src/lib/savedMenuCopy.ts";
import { printedMenuAddons } from "../src/lib/printedMenuAddons.ts";
import { planInstalledMenuCopy, applyInstalledMenuCopy } from "../src/lib/installedMenuCopy.ts";
import { readFileSync } from "node:fs";

const salmon = {
  original_name: "Salmon", translated_name: "Salmon", category: "Lunch & Dinner",
  original_category: "Lunch & Dinner", description: "", ingredients: [], worth_it: null,
  printed_note: "Grilled Salmon, Green Peas Served With Mixed Salad",
  price: "£15.99", flags: [], menu_allergens: ["fish"], dietary_evidence: [],
  menu_addons: [{original_name: "+ Mash", translated_name: "+ Mash", price: "£3"}],
};
const zh = new Map([
  ["Salmon", "鲑鱼"], ["Lunch & Dinner", "午餐和晚餐"],
  [salmon.printed_note, "烤鲑鱼，配青豌豆和什锦沙拉"], ["+ Mash", "加土豆泥"],
]);
test("salmon uses the printed sentence in the phone translation batch; add-on label stays separate from prices", () => {
  const plan = planInstalledMenuCopy([compactTranslationInput(salmon)]);
  assert.ok(plan);
  assert.ok(!plan.texts.some(value => /£|^fish$/.test(value)));
  const [copy] = applyInstalledMenuCopy(plan, plan.texts.map(value => zh.get(value)));
  const restored = restoreCompactTranslation(salmon, copy);
  assert.equal(restored.printed_note_translated, "烤鲑鱼，配青豌豆和什锦沙拉");
  assert.deepEqual(restored.ingredients, []);
  assert.deepEqual(restored.printed_option_names, ["加土豆泥"]);
  const shown = presentTranslatedCopy(salmon, pickDishCopy(restored));
  assert.equal(shown.printed_note, salmon.printed_note);
  assert.equal(shown.price, "£15.99");
  assert.deepEqual(printedMenuAddons(shown.menu_addons), [
    {original_name: "+ Mash", translated_name: "加土豆泥", price: "£3"},
  ]);
  assert.deepEqual(shown.menu_allergens, ["fish"]);
  assert.deepEqual(salmon.menu_addons[0], {original_name: "+ Mash", translated_name: "+ Mash", price:"£3"});
  assert.equal(presentTranslatedCopy(shown, originalMenuCopy(shown)).menu_addons[0].translated_name, "+ Mash");
  assert.equal(presentTranslatedCopy(shown, originalMenuCopy(shown)).printed_note_translated, null);
});
test("missing copy is not treated as complete, and a row without print stays empty", () => {
  const old = {translated_name:"鲑鱼", category:null, description:"", worth_it:null, ingredients:[]};
  assert.equal(compactMenuNeedsPrintedCopy([salmon], [old]), true);
  assert.throws(() => restoreCompactTranslation(salmon, old));
  const side = {...salmon, original_name:"Mash", printed_note:null, menu_addons:[]};
  assert.equal(compactMenuNeedsPrintedCopy([side], [old]), false);
  assert.equal(restoreCompactTranslation(side, old).printed_note_translated, null);
  assert.equal(printedSourceLanguage("English"), "English");
  assert.equal(printedSourceLanguage("Traditional Chinese"), "Chinese (Traditional)");
  assert.equal(printedSourceLanguage("unknown"), undefined);
});
test("list and detail read the translated note with exact original as fallback", () => {
  for (const name of ["DishCard", "DishDetailSheet"]) {
    const ui = readFileSync(new URL("../src/components/" + name + ".tsx", import.meta.url), "utf8");
    assert.match(ui, /dish\.printed_note_translated \|\| dish\.printed_note/);
  }
});
