const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const mod = { exports: {} };
const code = fs.readFileSync(require("node:path").join(__dirname, "../src/components/sheetDrag.ts"), "utf8");
vm.runInNewContext(ts.transpile(code, { module: ts.ModuleKind.CommonJS }), { exports: mod.exports });
const { shouldCaptureSheetDrag: capture, sheetDragOffset: offset, shouldDismissSheetDrag: dismiss, shouldDismissSheetOverscroll: overscroll, sheetOverscrollOffset: pullOffset } = mod.exports;
const drag = (dy, dx = 0, vy = 0, numberActiveTouches = 1) => ({ dx, dy, vy, numberActiveTouches });
assert.equal(capture(drag(8)), true);
assert.equal(capture(drag(-20)), false);
assert.equal(capture(drag(20, 30)), false);
assert.equal(capture(drag(25, 0, 0, 2)), false);
assert.equal(offset(-2), 0);
assert.equal(offset(41), 41);
assert.equal(dismiss(drag(42), 400), false);
assert.equal(dismiss(drag(100), 400), true);
assert.equal(dismiss(drag(100, 0, -0.4), 400), false);
assert.equal(dismiss(drag(30, 0, 0.7), 400), true);
assert.equal(dismiss(drag(35, 40, 1), 400), false);
assert.equal(overscroll(null, -70), false);
assert.equal(overscroll(180, -72), false, "scrolling back from lower content does not dismiss");
assert.equal(overscroll(0, -14), false, "a short bounce does not dismiss");
assert.equal(overscroll(0, -45), true, "deliberate top overscroll dismisses");
assert.equal(overscroll(0, 65), false, "scrolling to lower content never dismisses");
assert.equal(pullOffset(0, -25), 20, "sheet follows the pull with controlled native damping");
assert.equal(pullOffset(0, 12), 0, "scrolling up leaves the card stationary");
assert.equal(pullOffset(160, -50), 0, "scrolling back to top cannot move the sheet");
assert.equal(pullOffset(null, -50), 0);
assert.equal(pullOffset(0, NaN), 0);
console.log("OK: sheet captures downward intent, tracks movement, and dismisses deliberately");

const path = require("node:path");
const events = [];
let reduceMotionEvent;
let deferredClose;
let completeDismissImmediately = true;
const mockRN = {
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener(_, listener) {
      reduceMotionEvent = listener;
      return { remove() { if (reduceMotionEvent === listener) reduceMotionEvent = undefined; } };
    },
  },
  Animated: {
    View: "Animated.View",
    Value: class {
      stopAnimation() {}
      setValue(value) { events.push(["offset", value]); }
    },
    spring: (_, {toValue}) => ({start: () => events.push(["spring", toValue])}),
    timing: (_, {toValue}) => ({start: cb => {
      events.push(["dismiss", toValue]);
      if (completeDismissImmediately) cb({finished: true});
      else deferredClose = cb;
    }}),
  },
  Easing: {out: x => x, cubic: x => x},
  PanResponder: {create: handlers => ({panHandlers: handlers})},
  Platform: {OS: "ios"},
  StyleSheet: {create: styles => styles},
  View: "View",
};
const factory = (type, props) => ({type, props});
const imports = {
  react: {useCallback: fn => fn, useEffect: (effect, deps) => { if (deps?.length === 0) effect(); }, useImperativeHandle: (ref, accessor) => { if (ref) ref.current = accessor(); }, useMemo: fn => fn(), useRef: current => ({current})},
  "react/jsx-runtime": {jsx: factory, jsxs: factory},
  "react-native": mockRN,
  "./sheetDrag": mod.exports,
};
const sheetModule = {exports: {}};
const component = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/components/DraggableSheet.tsx"), "utf8"), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
}).outputText;
vm.runInNewContext(component, {exports: sheetModule.exports, require: name => imports[name]});
const render = (props = {}) => sheetModule.exports.default({
  style: {}, handleStyle: {}, onClose: () => events.push(["close"]), children: "scrollable body", ...props,
});
const touches = count => ({nativeEvent: {touches: Array(count).fill({})}});
const getGrip = view => view.props.children[0].props;
const view = render();
view.props.onLayout({nativeEvent: {layout: {height: 400}}});
const grip = getGrip(view);
assert.equal(grip.collapsable, false);
assert.equal(grip.pointerEvents, "box-only");
assert.equal(view.props.onStartShouldSetPanResponderCapture, undefined, "body controls do not yield to the grip");
assert.equal(grip.onStartShouldSetPanResponderCapture(touches(1)), true, "the native grip must claim touch-down before the parent can steal a move");
assert.equal(grip.onStartShouldSetPanResponderCapture(touches(2)), false);
assert.equal(getGrip(render({disabled: true})).onStartShouldSetPanResponderCapture(touches(1)), false);
assert.equal(getGrip(render({active: false})).onStartShouldSetPanResponderCapture(touches(1)), false);
grip.onPanResponderMove(null, drag(50));
grip.onPanResponderRelease(null, drag(50));
grip.onPanResponderMove(null, drag(110));
grip.onPanResponderRelease(null, drag(110));
assert.deepEqual(events, [["offset", 50], ["spring", 0], ["offset", 110], ["dismiss", 424], ["close"]]);
mockRN.Platform.OS = "web";
assert.equal(getGrip(render()).onStartShouldSetPanResponderCapture(touches(1)), false, "web retains move-to-start");
console.log("OK: native grip captures touch-down, springs back on a short drag, and closes on a full drag");

events.length = 0;
const sheetRef = {};
const dismissableView = render({dismissRef: sheetRef});
dismissableView.props.onLayout({nativeEvent: {layout: {height: 400}}});
sheetRef.current.dismiss();
assert.deepEqual(events, [["dismiss", 424], ["close"]], "body dismissal reuses grip close animation");
events.length = 0;
render({disabled: true, dismissRef: sheetRef});
sheetRef.current.dismiss();
assert.deepEqual(events, [], "disabled sheet cannot close from a child gesture");

events.length = 0;
const bodyRef = {};
const bodyView = render({dismissRef: bodyRef});
bodyView.props.onLayout({nativeEvent: {layout: {height: 400}}});
bodyRef.current.previewDrag(32);
bodyRef.current.cancelPreviewDrag();
assert.deepEqual(events, [["offset", 32], ["spring", 0]], "partial pull moves then snaps the whole card home");
events.length = 0;
completeDismissImmediately = false;
bodyRef.current.previewDrag(41);
bodyRef.current.dismiss(41);
bodyRef.current.previewDrag(2);
bodyRef.current.cancelPreviewDrag();
deferredClose({finished:true});
assert.deepEqual(events, [["offset", 41], ["dismiss", 424], ["close"]], "late rebound must not interrupt close from last dragged position");
events.length = 0;
const noMotionRef = {};
render({dismissRef: noMotionRef});
reduceMotionEvent(true);
noMotionRef.current.previewDrag(31);
noMotionRef.current.cancelPreviewDrag();
noMotionRef.current.dismiss();
assert.deepEqual(events, [["offset", 31], ["offset", 0], ["offset", 160], ["close"]], "reduce motion retains direct finger tracking but skips settling animations");
console.log("OK: child pull moves card, native settle begins from last offset, reduce motion skips custom settle animations");

const dishModule = {exports: {}};
const dishSource = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/components/DishDetailSheet.tsx"), "utf8"), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true},
}).outputText;
const previewImports = {
  react: { useMemo: fn => fn(), useRef: current => ({current}), useState: current => [current, ()=>{}], useEffect: ()=>{} },
  "react/jsx-runtime": {jsx: factory, jsxs: factory, Fragment: "Fragment"},
  "react-native": {
    ...mockRN,
    Platform: {OS:"ios"},
    useWindowDimensions: () => ({height:800,width:420}),
    ScrollView: "ScrollView", Modal: "Modal", Text: "Text", Pressable: "Pressable",
  },
  "react-native-safe-area-context": {},
  "../lib/useReducedMotion": { useReducedMotion: () => true },
  "../lib/i18n": { getUiLanguage: ()=>"English", useT: ()=>key=>key },
  "../lib/dietaryLabels": { dietaryLabel: () => "dietaryLabel" },
  "../lib/currency": { menuPrice: value=>value, convertedPriceForDish: ()=>null },
  "../lib/printedMenuAddons": { printedMenuAddons: ()=>[] },
  "../lib/compactDishReference": { compactDishReference: ()=>null },
  "../lib/wineProducerInfo": { getWineProducerInfo: ()=>null, wineDetailLabels: ()=>({}) },
  "../appearance": { useThemeStyles: ()=>({}) },
  "../theme": { space: n=>n },
  "./DraggableSheet": { __esModule:true, default:"DraggableSheet" },
  "./sheetDrag": mod.exports,
  "./DishCard": {},
  "./GeneratedDishPhoto": { __esModule:true, useDishImage: ()=>null },
  "./DishPhotoCredit": {},
};
vm.runInNewContext(dishSource, { exports:dishModule.exports, require:name=>previewImports[name] });
function find(node, test) {
  if (!node) return;
  if (Array.isArray(node)) return node.map(n=>find(n,test)).find(Boolean);
  if (typeof node!=="object" || !node.props) return;
  return test(node) ? node : find(node.props.children,test);
}
const actualEvents=[];
const dishTree = dishModule.exports.default({
  dish: { flags:[], original_name:"Latte", translated_name:"Latte", price:"£4" },
  qty:0,
  onShowServer:()=>actualEvents.push(["server"]),
  onAdd:()=>actualEvents.push(["add"]),
  onClose:()=>actualEvents.push(["close"]),
});
assert.equal(dishTree.props.animationType, "none", "reduced motion skips the detail modal slide");
const actualSheet = find(dishTree,n=>n.type==="DraggableSheet");
actualSheet.props.dismissRef.current = {
  previewDrag:dy=>actualEvents.push(["move",dy]),
  cancelPreviewDrag:()=>actualEvents.push(["reset"]),
  dismiss:dy=>actualEvents.push(["dismiss",dy]),
};
const body = find(dishTree,n=>n.props.testID==="tavue.dish.scroll").props;
const point = y => ({nativeEvent:{contentOffset:{y}}});
body.onScrollBeginDrag(point(125)); body.onScroll(point(0)); body.onScrollEndDrag(point(-70));
assert.deepEqual(actualEvents, [], "content swipes starting below top don't move or dismiss the card");
body.onScrollBeginDrag(point(0)); body.onScroll(point(-15)); body.onScrollEndDrag(point(-15));
assert.deepEqual(actualEvents, [["move",12],["reset"]]);
actualEvents.length = 0;
body.onScrollBeginDrag(point(0)); body.onScroll(point(-45)); body.onScrollEndDrag(point(-45)); body.onScroll(point(-12));
assert.deepEqual(actualEvents, [["move",36],["dismiss",36]], "drag tracks and subsequent native bounce isn't forwarded");
const footer = find(dishTree,n=>typeof n.props.onMoveShouldSetPanResponderCapture==="function").props;
assert.equal(footer.onStartShouldSetPanResponderCapture, undefined);
body.onScroll(point(0));
assert.equal(footer.onMoveShouldSetPanResponderCapture(null,drag(20,45)), false);
assert.equal(footer.onMoveShouldSetPanResponderCapture(null,drag(20)), true);
const actionNodes=footer.children;
find(actionNodes,n=>n.type==="Pressable").props.onPress();
find(actionNodes[1],n=>n.type==="Pressable").props.onPress();
assert.deepEqual(actualEvents.slice(-2),[["server"],["add"]], "buttons keep ordinary tap handlers");
console.log("OK: DishDetailSheet only moves a deliberate top pull and leaves sticky action taps intact.");
