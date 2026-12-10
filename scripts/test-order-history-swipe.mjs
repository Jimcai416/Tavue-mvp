import assert from "node:assert/strict";
import {test} from "node:test";
import {canSwipeHistoryRow, historyRowPosition, historyRowSnap} from "../src/lib/orderHistorySwipe.ts";
const g=(dx,dy=0,vx=0,numberActiveTouches=1)=>({dx,dy,vx,numberActiveTouches});
test("a closed row only claims a left drag with clear horizontal intent",()=>{
  assert.equal(canSwipeHistoryRow(0,g(26)),false);
  assert.equal(canSwipeHistoryRow(0,g(-25,25)),false);
  assert.equal(canSwipeHistoryRow(0,g(-26,6,0,2)),false);
  assert.equal(canSwipeHistoryRow(0,g(-12,4)),true);
  assert.equal(canSwipeHistoryRow(-60,g(12,4)),true);
});
test("translation follows your finger within bounds, including interrupted reversals",()=>{
  assert.equal(historyRowPosition(0,-25,88),-25);
  assert.equal(historyRowPosition(-65,21,88),-44);
  assert.equal(historyRowPosition(-65,-95,88),-88);
  assert.equal(historyRowPosition(-20,30,88),0);
});
test("snap balances distance and velocity and never opens from a short reversed drag",()=>{
  assert.equal(historyRowSnap(0,g(-50),88),-88);
  assert.equal(historyRowSnap(0,g(-20),88),0);
  assert.equal(historyRowSnap(0,g(-18,0,-1.6),88),-88);
  assert.equal(historyRowSnap(-55,g(20,0,0.5),88),0);
});
