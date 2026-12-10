import assert from "node:assert/strict";
import { test } from "node:test";
import { originalMenuCopy, polishMenuCopy } from "../src/lib/savedMenuCopy.ts";

const menuDish = {
  original_name: "Grilled vegetables", translated_name: "Grilled vegetables",
  original_category: "Sides", category: "Sides", description: "Seasonal vegetables.",
  ingredients: ["carrot"], price: "£6.99", worth_it: null,
};
const copy = {
  category: "側面", translated_name: "烤蔬菜", description: "時令蔬菜。",
  ingredients: ["紅蘿蔔"], worth_it: null,
};
test("reviewed restaurant heading reads 配菜 in both Chinese variants", () => {
  for (const language of ["Chinese (Simplified)", "Chinese (Traditional)"]) {
    assert.deepEqual(polishMenuCopy(copy, menuDish, language), { ...copy, category: "配菜" });
    assert.deepEqual(polishMenuCopy({ ...copy, category: "other" }, { ...menuDish, original_category: "Sides:" }, language), { ...copy, category: "配菜" });
  }
});
test("do not overwrite original text, prices, ingredients, or non-Chinese headings", () => {
  assert.equal(menuDish.price, "£6.99");
  assert.equal(originalMenuCopy(menuDish).category, "Sides");
  assert.equal(polishMenuCopy(copy, menuDish, "English"), copy);
  const unrelated = { ...copy, category: "甜品" };
  assert.equal(polishMenuCopy(unrelated, { ...menuDish, original_category: "Desserts", category: "Desserts" }, "Chinese (Traditional)"), unrelated);
});
