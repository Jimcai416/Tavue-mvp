
import assert from "node:assert/strict";
import { test } from "node:test";
import { decideDrawerAxis, dragDrawerProgress, drawerSnapMs, homeDrawerWidth, settleDrawer } from "../src/components/homeDrawerMotion.ts";

test("point-for-point translation matches the actual measured drawer width, with reversals and clamps", () => {
  for (const screenWidth of [320, 390, 466, 800]) {
    const width = homeDrawerWidth(screenWidth);
    assert.equal(width, Math.min(360, screenWidth * .84));
    assert.ok(Math.abs(dragDrawerProgress(0, 90, width) * width - 90) < 1e-9);
    assert.ok(Math.abs(dragDrawerProgress(0, 37, width) * width - 37) < 1e-9);
    assert.ok(Math.abs(dragDrawerProgress(1, -84, width) * width - (width - 84)) < 1e-9);
    assert.equal(dragDrawerProgress(0, 600, width), 1);
    assert.equal(dragDrawerProgress(1, -600, width), 0);
  }
});

test("horizontal admission does not steal taps, leftward starts when closed, or vertical drags", () => {
  assert.equal(decideDrawerAxis(0, 0, false), "wait");
  assert.equal(decideDrawerAxis(12, 5, false), "claim");
  assert.equal(decideDrawerAxis(18, 13, false), "wait");
  assert.equal(decideDrawerAxis(18, 20, false), "reject");
  assert.equal(decideDrawerAxis(-19, 0, false), "reject");
  assert.equal(decideDrawerAxis(-19, 4, true), "claim");
  assert.equal(decideDrawerAxis(18, 5, true), "reject");
  assert.equal(decideDrawerAxis(-6, 13, true), "reject");
});

test("settle uses distance or an intentional flick; last-direction reversal works", () => {
  assert.equal(settleDrawer(.34, .1, 110, false), false);
  assert.equal(settleDrawer(.35, .1, 120, false), true);
  assert.equal(settleDrawer(.20, .6, 40, false), true);
  assert.equal(settleDrawer(.52, -.6, 120, false), false);
  assert.equal(settleDrawer(.68, -.1, -90, true), true);
  assert.equal(settleDrawer(.65, -.1, -130, true), false);
  assert.equal(settleDrawer(.85, -.6, -42, true), false);
  assert.equal(settleDrawer(.10, .9, 4, false), false);
  assert.equal(drawerSnapMs(.5, true, true), 0);
  assert.equal(drawerSnapMs(1, true, false), 0);
  assert.ok(drawerSnapMs(.6, true, false) < drawerSnapMs(0, true, false));
});

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as math from "../src/components/homeDrawerMotion.ts";

function mockDrawer({ open = false, blocked = () => false } = {}) {
  const calls = [];
  const animation = [];
  class Value {
    constructor(value) { this.value = value; }
    setValue(value) { this.value = value; this.listener?.({ value }); }
    addListener(listener) { this.listener = listener; return "position"; }
    stopAnimation() {}
  }
  const react = {
    useRef: (current) => ({ current }),
    useState: (value) => [value, () => {}],
    useCallback: (callback) => callback,
    useMemo: (factory) => factory(),
    useEffect: (effect) => { effect(); },
  };
  const rn = {
    AccessibilityInfo: { isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
    Animated: { Value, timing: (value, config) => ({ start: callback => animation.push(() => {
      value.setValue(config.toValue);
      callback({ finished: true });
    }) }) },
    Easing: { cubic: () => {}, out: (e) => e, inOut: (e) => e },
    PanResponder: { create: (panHandlers) => ({ panHandlers }) },
  };
  const mod = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL("../src/components/useHomeDrawerMotion.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const normalRequire = createRequire(import.meta.url);
  runInNewContext(code, {
    module: mod, exports: mod.exports,
    require: name => name === "react" ? react : name === "react-native" ? rn : name === "./homeDrawerMotion" ? math : normalRequire(name),
    requestAnimationFrame: f => f(),
  });
  const drawer = mod.exports.useHomeDrawerMotion({ open, width: 300, blocked, onOpenChange: next => calls.push(next) });
  const touch = (pageX, pageY, timestamp, fingers = 1) => ({
    nativeEvent: { pageX, pageY, timestamp, touches: Array.from({ length: fingers }, () => ({ pageX, pageY })) },
  });
  return { ...drawer, calls, touch, finishSnap: () => animation.shift()?.() };
}

test("mocked sidebar responder updates Animated.Value while held and commits native open only on release", () => {
  const d = mockDrawer();
  const h = d.panHandlers, e = d.touch;
  assert.equal(h.onStartShouldSetPanResponderCapture(e(80, 120, 0)), false);
  assert.equal(h.onMoveShouldSetPanResponderCapture(e(94, 124, 20)), true);
  h.onPanResponderGrant(e(94, 124, 20));
  assert.equal(d.progress.value, 14 / 300);
  h.onPanResponderMove(e(225, 123, 70));
  assert.equal(d.progress.value, 145 / 300);
  h.onPanResponderMove(e(184, 123, 110));
  assert.equal(d.progress.value, 104 / 300);
  assert.deepEqual(d.calls, []);
  h.onPanResponderMove(e(210, 123, 125));
  h.onPanResponderRelease(e(210, 123, 135, 0), { vx: .1 });
  assert.deepEqual(d.calls, [true]);
  assert.equal(d.progress.value, 130 / 300);
  d.finishSnap();
  assert.equal(d.progress.value, 1);
});

test("mocked sidebar leaves gesture alone during modals and cancels partial pulls on second touch", () => {
  let held = true;
  const d = mockDrawer({ blocked: () => held });
  const h = d.panHandlers, e = d.touch;
  h.onStartShouldSetPanResponderCapture(e(80, 120, 0));
  assert.equal(h.onMoveShouldSetPanResponderCapture(e(130, 124, 25)), false);
  held = false;
  h.onStartShouldSetPanResponderCapture(e(80, 120, 30));
  assert.equal(h.onMoveShouldSetPanResponderCapture(e(95, 124, 45)), true);
  h.onPanResponderGrant(e(95, 124, 45));
  h.onStartShouldSetPanResponderCapture(e(110, 124, 60, 2));
  h.onPanResponderStart(e(110, 124, 60, 2));
  assert.deepEqual(d.calls, []);
  d.finishSnap();
  assert.equal(d.progress.value, 0);
});

test("mocked fully opened sidebar follows leftward drag and commits native close after settling", () => {
  const d = mockDrawer({ open: true });
  d.finishSnap();
  const h = d.panHandlers, e = d.touch;
  h.onStartShouldSetPanResponderCapture(e(210, 120, 0));
  assert.equal(h.onMoveShouldSetPanResponderCapture(e(190, 122, 15)), true);
  h.onPanResponderGrant(e(190, 122, 15));
  h.onPanResponderMove(e(70, 123, 85));
  assert.ok(Math.abs(d.progress.value - 160 / 300) < 1e-9);
  h.onPanResponderRelease(e(70, 123, 90, 0), { vx: -.2 });
  assert.deepEqual(d.calls, []);
  d.finishSnap();
  assert.deepEqual(d.calls, [false]);
  assert.equal(d.progress.value, 0);
});
