import assert from "node:assert/strict";
import { test } from "node:test";
import { planInstalledMenuCopy, applyInstalledMenuCopy } from "../src/lib/installedMenuCopy.ts";

const rows = Array.from({ length: 20 }, (_, i) => ({
  original_name: `Original item ${i}`, translated_name: `English item ${i}`,
  category: i < 15 ? "Lunch & Dinner" : "Sides",
  original_category: "原始栏目", description: `Description ${i}`,
  ingredients: i === 2 ? [] : ["cashew", "pine nut"], worth_it: null,
  price: i === 4 ? "+ £3.00" : "£12.45", flags: ["contains_nuts"],
}));
test("20 rows: deduplicate headings without deleting repeated ingredients or changing row order", () => {
  const plan = planInstalledMenuCopy(rows);
  assert.ok(plan);
  assert.equal(plan.texts.filter(v => v === "Lunch & Dinner").length, 1);
  assert.equal(plan.texts.filter(v => v === "cashew").length, 1);
  assert.ok(!plan.texts.some(v => /£|Original|原始栏目/.test(v)));
  const translated = applyInstalledMenuCopy(plan, plan.texts.map(v => "✓ " + v));
  assert.equal(translated.length, 20);
  for (let i = 0; i < 20; i++) {
    assert.equal(translated[i].translated_name, "✓ English item " + i);
    assert.deepEqual(translated[i].ingredients, rows[i].ingredients.map(v => "✓ " + v));
    assert.equal(translated[i].worth_it, null);
    assert.equal(translated[i].price, undefined);
    assert.equal(translated[i].flags, undefined);
  }
});
test("reject partial, blank or malformed output and fall back without mixing payloads", () => {
  const plan = planInstalledMenuCopy(rows);
  assert.equal(applyInstalledMenuCopy(plan, plan.texts.slice(1)), null);
  assert.equal(applyInstalledMenuCopy(plan, plan.texts.map((v,i) => i ? v : "  ")), null);
  assert.equal(applyInstalledMenuCopy(plan, plan.texts.map((v,i) => i ? v : {})), null);
  assert.equal(planInstalledMenuCopy([{ ...rows[0], translated_name: "" }]), null);
  assert.equal(planInstalledMenuCopy([{ ...rows[0], description: "x".repeat(1025) }]), null);
});
