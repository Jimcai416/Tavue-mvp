import type { SavedScan } from "./history";

// This index is built only for the current preview. Never reuse a historical
// price, ingredient, allergen, category or order line on a newly scanned menu.
const key = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const reviewed = new Map<string, [string, string]>([
  ["vietnamese spring rolls", ["越南春卷","越南春捲"]],
  ["summer rolls", ["越南生春卷","越南生春捲"]],
  ["chicken pho", ["鸡肉河粉","雞肉河粉"]],
  ["beef pho", ["牛肉河粉","牛肉河粉"]],
  ["roast duck", ["烤鸭","烤鴨"]],
  ["tuna salad", ["金枪鱼沙拉","鮪魚沙拉"]],
  ["grilled chicken breast", ["烤鸡胸肉","烤雞胸肉"]],
  ["grilled salmon", ["烤三文鱼","烤鮭魚"]],
  ["salmon", ["三文鱼","鮭魚"]],
  ["fish and chips", ["炸鱼薯条","炸魚薯條"]],
  ["fish & chips", ["炸鱼薯条","炸魚薯條"]],
  ["sunday roast beef", ["周日烤牛肉","週日烤牛肉"]],
  ["sunday roast chicken", ["周日烤鸡","週日烤雞"]],
  ["ribeye steak", ["肋眼牛排","肋眼牛排"]],
  ["garlic bread", ["蒜香面包","蒜香麵包"]],
  ["gnocchi", ["意式团子","義式麵疙瘩"]],
  ["lasagne", ["千层面","千層麵"]],
  ["creamy lasagne", ["奶油千层面","奶油千層麵"]],
  ["tiramisu", ["提拉米苏","提拉米蘇"]],
  ["tiramisù", ["提拉米苏","提拉米蘇"]],
  ["panna cotta", ["意式奶冻","義式奶酪"]],
  ["caesar salad", ["凯撒沙拉","凱撒沙拉"]],
  ["fried rice", ["炒饭","炒飯"]],
  ["egg fried rice", ["蛋炒饭","蛋炒飯"]],
  ["chicken wings", ["鸡翅","雞翅"]],
  ["french fries", ["薯条","薯條"]],
  ["mashed potatoes", ["土豆泥","馬鈴薯泥"]],
  ["steamed rice", ["米饭","白飯"]],
]);

export function quickLabels(names: string[], history: SavedScan[], target: string) {
  const wanted = new Set(names.map(key));
  const seen = new Map<string, string | null>();
  for (const scan of history.slice(0, 20)) {
    if (scan?.language !== target || !Array.isArray(scan.result?.dishes)) continue;
    for (const dish of scan.result.dishes) {
      if (typeof dish?.original_name !== "string" || typeof dish.translated_name !== "string") continue;
      const id = key(dish.original_name);
      const label = dish.translated_name.trim();
      if (!wanted.has(id) || !label || key(label) === id || label.length > 90 || /[0-9£€$¥₩]/.test(label)) continue;
      seen.set(id, seen.has(id) && seen.get(id) !== label ? null : label);
    }
  }
  return names.map(name => {
    const id = key(name);
    const pair = reviewed.get(id);
    const fixed = target === "Chinese (Simplified)" ? pair?.[0] : target === "Chinese (Traditional)" ? pair?.[1] : undefined;
    return fixed ?? seen.get(id) ?? "";
  });
}

// Only request installed English translation when several distinct English
// menu terms agree. Unsupported or uncertain menus keep their printed names.
export function likelyEnglish(names: string[]) {
  const hits = names.join(" ").toLowerCase().match(/\b(?:grilled|roasted|roast|chicken|beef|pork|steak|duck|salad|fish|fried|rice|cheese|garlic|mushroom|steamed|bread|soup|potatoes|chips|noodles|prawns|vegetables|lamb|spicy|smoked|with)\b/g);
  return new Set(hits).size >= 3;
}
