const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync(path.join(__dirname, "../src/components/BottomTabBar.tsx"), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const springs = [];
const refs = [];
const states = [];
const effects = [];
const memos = [];
let nextRef, nextState, nextEffect, nextMemo;
let effectQueue = [];
let responder;
let reducedListener;
const changes = [];
class Value {
  constructor(current) { this.current = current; this.listeners = new Map(); }
  setValue(current) {
    this.current = current;
    this.listeners.forEach(fn => fn({ value: current }));
  }
  stopAnimation(callback) { callback?.(this.current); }
  interpolate() { return this; }
  addListener(fn) { this.listeners.set(fn, fn); return fn; }
  removeListener(fn) { this.listeners.delete(fn); }
}
const animation = (value, toValue) => ({
  start: () => springs.push({ value, from: value.current, to: toValue }),
  stop: () => {},
});
const jsx = (type, props) => ({ type, props });
const depsMatch = (before, after) =>
  before && before.length === after.length && before.every((item, i) => Object.is(item, after[i]));
const React = {
  useRef(initial) { const i = nextRef++; return refs[i] ??= { current: initial }; },
  useState(initial) {
    const i = nextState++;
    states[i] ??= initial;
    return [states[i], value => { states[i] = value; }];
  },
  useEffect(callback, deps) {
    const i = nextEffect++;
    if (depsMatch(effects[i]?.deps, deps)) return;
    effectQueue.push(() => {
      effects[i]?.cleanup?.();
      effects[i] = { deps, cleanup: callback() };
    });
  },
  useMemo(callback, deps) {
    const i = nextMemo++;
    if (!depsMatch(memos[i]?.deps, deps)) memos[i] = { deps, value: callback() };
    return memos[i].value;
  },
  useCallback(callback, deps) { return React.useMemo(() => callback, deps); },
};
const imports = {
  react: React,
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "react-native": {
    AccessibilityInfo: {
      addEventListener(_, listener) {
        reducedListener = listener;
        return { remove() { reducedListener = undefined; } };
      },
      isReduceMotionEnabled: async () => false,
    },
    Animated: {
      Value, View: "Animated.View", multiply: a => a,
      spring: (value, { toValue }) => animation(value, toValue),
      parallel: list => ({ start: () => list.forEach(a => a.start()), stop: () => list.forEach(a => a.stop()) }),
    },
    PanResponder: { create: handlers => { responder = handlers; return { panHandlers: handlers }; } },
    Pressable: "Pressable",
    StyleSheet: { absoluteFill: {}, create: styles => styles },
    View: "View",
  },
  "react-native-safe-area-context": { useSafeAreaInsets: () => ({ left: 0, right: 0, top: 0, bottom: 0 }) },
  "../lib/i18n": { useT: () => key => key },
  "../theme": { space: value => value * 4 },
  "../appearance": { useThemeStyles: () => ({}) },
  "./AdaptiveLayout": { useAdaptiveLayout: () => ({ sideNavigation: false }) },
  "./GlassSurface": { default: "GlassSurface" },
};
const mod = { exports: {} };
vm.runInNewContext(js, { exports: mod.exports, require: name => imports[name] });
function render(activeTab, compact = false) {
  nextRef = nextState = nextEffect = nextMemo = 0;
  effectQueue = [];
  const tree = mod.exports.default({ activeTab, compact, onSelect: tab => changes.push(tab) });
  effectQueue.forEach(run => run());
  return tree;
}
function findLayout(node) {
  if (!node || typeof node !== "object") return null;
  if (node.props?.onLayout) return node.props.onLayout;
  const children = node.props?.children;
  return [].concat(children ?? []).map(findLayout).find(Boolean);
}
const motion = (dx, dy = 0, vx = 0, numberActiveTouches = 1) => ({ dx, dy, vx, numberActiveTouches });

(async () => {
  const layout = findLayout(render("scan"));
  layout({ nativeEvent: { layout: { width: 304 } } });
  await Promise.resolve();
  render("scan");
  const indicator = refs[0].current;
  springs.length = 0;
  assert.equal(responder.onMoveShouldSetPanResponder(null, motion(6, 18)), false);
  assert.equal(responder.onMoveShouldSetPanResponder(null, motion(8, 0, 0, 2)), false);
  assert.equal(responder.onMoveShouldSetPanResponder(null, motion(8)), true);

  render("profile");
  const activeAnimation = springs.filter(x => x.value === indicator);
  assert.deepEqual(activeAnimation.map(({ from, to }) => [from, to]), [[0, 2]]);
  indicator.setValue(0.7); // simulate the exact displayed in-flight frame
  responder.onPanResponderGrant(null, motion(0));
  responder.onPanResponderMove(null, motion(0));
  assert.equal(indicator.current, 0.7, "grab doesn't jump to the old or target tab");
  responder.onPanResponderMove(null, motion(30));
  const dragged = indicator.current;
  assert.ok(dragged > 0.95 && dragged < 1.05);
  responder.onPanResponderRelease(null, motion(30));
  assert.deepEqual(changes, ["orderHistory"]);
  const beforeAck = springs.filter(x => x.value === indicator);
  assert.equal(beforeAck.at(-1).from, dragged, "release starts exactly at the dragged frame");
  render("orderHistory");
  assert.equal(springs.filter(x => x.value === indicator).length, beforeAck.length, "parent echo doesn't re-spring");

  responder.onPanResponderGrant(null, motion(0));
  responder.onPanResponderMove(null, motion(-500));
  assert.equal(indicator.current, 0, "drag never leaves the rail bounds");
  responder.onPanResponderTerminate();
  assert.deepEqual(changes, ["orderHistory"], "cancel doesn't select a tab");
  assert.equal(springs.filter(x => x.value === indicator).at(-1).to, 1);

  reducedListener(true);
  springs.length = 0;
  render("orderHistory", true);
  assert.equal(indicator.current, 1, "Reduce Motion ends in-flight animation");
  responder.onPanResponderGrant(null, motion(0));
  responder.onPanResponderMove(null, motion(51));
  assert.ok(indicator.current > 1.5, "direct manipulation still follows the compact rail");
  responder.onPanResponderRelease(null, motion(51));
  assert.equal(indicator.current, 2);
  render("profile", true);
  assert.deepEqual(changes, ["orderHistory", "profile"]);
  assert.equal(springs.length, 0, "Reduce Motion uses direct updates, not springs");
  console.log("OK: tab drag, release, parent acknowledgement, cancel, and Reduce Motion");
})().catch(error => { console.error(error); process.exitCode = 1; });
