import assert from "node:assert/strict";
import { COMPACT_SCAN_SCHEMA, compactPrompt, expandCompactScan } from "../worker/src/scan-compact.mjs";

const row = (o, p, n, m, a = []) => ({ o, t: o, p, n, m, a, f: [], d: [] });
const longNote = "Cashew basil pesto, roasted peppers, spinach, lemon rind, garlic, Parmesan, grilled aubergine, cherry tomatoes, toasted pine nuts, and a drizzle of olive oil.";
const dishes = [
  row("House Ravioli", "£14.99", longNote + " (G/D/N)", ["(G/D/N)"]),
  row("Roast Cod", "£15.99", "Roasted cod, green peas and mixed salad.", ["(D)"], [{ o: "Mash", t: "Mash", p: "£3" }]),
  row("Garden Bowl", "£8.00", "(N/E)", []),
  row("Test Side", "£4.99", "G/D", undefined),
  row("Tea", "£2.99", "", ["(A)"]),
  row("Dish with quantity", "£4.99", "Potatoes (200g) and toasted bread (warm).", []),
];
const payload = { l: "English", c: "GBP", s: [{ o: "Main", t: "Main", r: dishes }] };
const result = expandCompactScan(payload, "GBP");
assert.equal(result.details_pending, true);
assert.equal(result.dishes[0].printed_note, longNote, "full ingredient list survives over the old 90-character cutoff");
assert.deepEqual(result.dishes[0].printed_markers, ["(G/D/N)"]);
assert.equal(result.dishes[1].printed_note, "Roasted cod, green peas and mixed salad.");
assert.deepEqual(result.dishes[1].printed_markers, ["(D)"]);
assert.equal(result.dishes[1].price, "£15.99");
assert.equal(result.dishes[1].menu_addons[0].price, "£3");
assert.equal(result.dishes[2].printed_note, null);
assert.deepEqual(result.dishes[2].printed_markers, ["(N/E)"]);
assert.equal(result.dishes[3].printed_note, null);
assert.deepEqual(result.dishes[3].printed_markers, ["G/D"]);
assert.equal(result.dishes[4].printed_note, null);
assert.deepEqual(result.dishes[4].printed_markers, ["(A)"]);
assert.equal(result.dishes[5].printed_note, "Potatoes (200g) and toasted bread (warm).");
assert.ok(result.dishes.every(d => d.menu_allergens.length === 0 && !d.description && !d.ingredients.length));
assert.ok(COMPACT_SCAN_SCHEMA.properties.s.items.properties.r.items.required.includes("m"));
assert.match(compactPrompt("Chinese (Simplified)"), /for each row, n must contain the exact, readable ingredients/i);
assert.match(compactPrompt("Chinese (Simplified)"), /never summarize, translate, or invent a note/i);
console.log("Compact scans preserve full printed row descriptions; literal markers remain separate with no inferred dietary flags.");
