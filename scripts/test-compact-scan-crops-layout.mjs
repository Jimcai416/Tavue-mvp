import assert from "node:assert/strict";
import {test} from "node:test";
import {planCompactScanCrops} from "../src/lib/compactScanCropPlan.ts";
const line=(text,x,y,width=.12,height=.01)=>({text,x,y,width,height});

test("chooses rectangles by geometry, captures weighted parent, and outputs no OCR text or numbers",()=>{
  const rows = [
    line("Dishes",.05,.20), line("Soup",.05,.24), line("£4.99",.37,.24),
    line("Bowl 225g/300g",.05,.29,.21), line("£10.99",.37,.29),
    line("Reported fake OCR price in pixels",.05,.31,.35),
    line("+ 300g £999",.05,.34), line("Fish",.05,.38), line("£8",.37,.38),
    line("Sides",.54,.53,.08), line("Salad",.54,.55), line("£7",.78,.55,.04),
    line("Bread",.54,.57), line("£2",.78,.57,.04), line("Mash",.54,.59), line("£4",.78,.59,.04),
  ];
  const crops = planCompactScanCrops(rows);
  assert.equal(crops.length,2);
  assert.ok(crops[0].y < .29 && crops[0].y+crops[0].height > .34);
  assert.ok(crops[1].y < .53 && crops[1].y+crops[1].height > .59);
  assert.ok(crops.every(c => Object.keys(c).sort().join(",") === "height,width,x,y"));
  assert.deepEqual(crops, planCompactScanCrops(rows.map(r => ({...r,text:r.text.replace("£999","£1")}))));
});
test("does not guess when there are too few valid layout lines", () => {
  assert.deepEqual(planCompactScanCrops([line("+ Mash £3",.2,.3),line("item",NaN,0)]),[]);
});
