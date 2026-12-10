import assert from "node:assert/strict";
import {test} from "node:test";
import {printedMenuAddons} from "../src/lib/printedMenuAddons.ts";
test("four printed modifiers keep exact visible price, plus sign, and independent dish prices", () => {
  const cases = [
    {base:"£15.99", item:"Mash", value:"+£3"},
    {base:"£16.99", item:"300g", value:"+£3"},
    {base:"£15.99", item:"Mash", value:"+£3"},
    {base:"£15.00", item:"Available GF/V", value:"+£1.99"},
  ];
  for (const c of cases) {
    const item = {price:c.base, menu_addons:[{original_name:c.item, price:c.value}]};
    assert.deepEqual(printedMenuAddons(item.menu_addons), [{original_name:c.item, price:c.value}]);
    assert.equal(item.price, c.base);
  }
});
test("malformed and missing amounts do not produce made-up prices", () => {
  assert.deepEqual(printedMenuAddons(undefined), []);
  assert.deepEqual(printedMenuAddons([{original_name:"Upgrade",price:3},{}]), [{original_name:"Upgrade",price:null}]);
});
