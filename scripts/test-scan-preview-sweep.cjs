const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const events = [];
const state = [];
const refs = [];
const effects = [];
let stateIndex, refIndex, effectIndex, motionChange;
let resolveMotion;
const mockReact = {
  useState(initial) {
    const index = stateIndex++;
    if (!(index in state)) state[index] = initial;
    return [state[index], next => { state[index] = next; }];
  },
  useRef(initial) {
    const index = refIndex++;
    return refs[index] ??= { current: initial };
  },
  useEffect(callback, deps) {
    const index = effectIndex++;
    const old = effects[index];
    if (!old || deps.some((value, i) => value !== old.deps[i])) {
      effects[index] = { deps, cleanup: old?.cleanup, callback, pending: true };
    }
  },
};
const mockRN = {
  AccessibilityInfo: {
    addEventListener(name, callback) {
      assert.equal(name, "reduceMotionChanged");
      motionChange = callback;
      return { remove() { motionChange = undefined; } };
    },
    isReduceMotionEnabled() { return new Promise(resolve => { resolveMotion = resolve; }); },
  },
  Animated: {
    Value: class {
      constructor(value) { this.value = value; }
      setValue(value) { this.value = value; }
      interpolate(settings) { return settings; }
    },
    timing(phase, settings) { return { phase, settings }; },
    loop(animation) {
      return {
        start: () => events.push(["start", animation.settings]),
        stop: () => events.push(["stop"]),
      };
    },
    View: "Animated.View",
  },
  Easing: { linear: "linear" },
  Platform: { OS: "ios" },
  StyleSheet: { create: styles => styles, absoluteFill: { fill: true } },
  View: "View",
};
const factory = (type, props) => ({ type, props });
const imports = {
  react: mockReact,
  "react/jsx-runtime": { jsx: factory, jsxs: factory },
  "react-native": mockRN,
  "expo-linear-gradient": { LinearGradient: "LinearGradient" },
  "../appearance": { useColors: () => ({ accent: "#FF927B" }) },
};
const source = fs.readFileSync("src/components/ScanPreviewSweep.tsx", "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
} });
const exportsObject = {};
vm.runInNewContext(outputText, { exports: exportsObject, require: name => imports[name] });
const Sweep = exportsObject.default;

function render() {
  stateIndex = refIndex = effectIndex = 0;
  const tree = Sweep();
  for (const effect of effects) {
    if (effect.pending) {
      effect.cleanup?.();
      effect.cleanup = effect.callback();
      effect.pending = false;
    }
  }
  return tree;
}

(async () => {
  const initial = render();
  assert.equal(initial.props.pointerEvents, "none");
  assert.equal(initial.props.children, null, "wait for the system motion preference");
  initial.props.onLayout({ nativeEvent: { layout: { height: 300 } } });
  assert.equal(render().props.children, null);
  resolveMotion(false);
  await Promise.resolve();
  const moving = render().props.children;
  assert.equal(moving.type, "Animated.View");
  const motion = moving.props.style[1];
  assert.deepEqual(Array.from(motion.opacity.outputRange), [0, 1, 1, 0], "loop wraps while invisible");
  assert.deepEqual(Array.from(motion.transform[0].translateY.outputRange), [-44, 300]);
  assert.equal(events.length, 1);
  assert.equal(events[0][1].duration, 1080);
  assert.equal(events[0][1].useNativeDriver, true);
  assert.equal(events[0][1].isInteraction, false);
  motionChange(true);
  assert.equal(render().props.children.type, "View");
  assert.equal(events.at(-1)[0], "stop");
  motionChange(false);
  assert.equal(render().props.children.type, "Animated.View");
  assert.equal(events.at(-1)[0], "start");
  effects.forEach(effect => effect.cleanup?.());
  assert.equal(motionChange, undefined);
  assert.equal(events.at(-1)[0], "stop");
  console.log("OK: preview follows measured height, hides loop reset, honours Reduce Motion, and cleans up");
})().catch(error => { console.error(error); process.exitCode = 1; });
