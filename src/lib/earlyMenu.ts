import type { SavedScan } from "./history";

// This index is built only for the current preview. Never reuse a historical
// price, ingredient, allergen, category or order line on a newly scanned menu.
const key = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const reviewed = new Map<string, [string, string]>([
  ["sticky toffee pudding", ["太妃糖布丁","太妃糖布丁"]],
  ["peanut butter shortbread", ["花生酱黄油酥饼","花生醬奶油酥餅"]],
  ["lemon and yoghurt pavlova", ["柠檬酸奶帕芙洛娃","檸檬優格帕芙洛娃"]],
  ["blackcurrant whipped cheesecake", ["黑加仑轻盈芝士蛋糕","黑醋栗輕乳酪蛋糕"]],
  ["rib-eye (400g)", ["肋眼牛排（400克）","肋眼牛排（400克）"]],
  ["longhorn feast rib-eye (400g)", ["长角牛盛宴 · 肋眼牛排（400克）","長角牛盛宴 · 肋眼牛排（400克）"]],
  ["porterhouse", ["红屋牛排","紅屋牛排"]],
  ["chateaubriand", ["夏多布里昂牛排","夏多布里昂牛排"]],
  ["prime rib", ["上等肋排","上等肋排"]],
  ["t-bone", ["丁骨牛排","丁骨牛排"]],
  ["hot chocolate tart", ["热巧克力挞","熱巧克力塔"]],
  ["sticky toffee sundae", ["太妃糖圣代","太妃糖聖代"]],
  ["mince pies", ["英式果干馅饼","英式果乾餡餅"]],
  ["artisan british cheeses", ["英式手工奶酪","英式手工起司"]],
  ["chocolate mousse", ["巧克力慕斯","巧克力慕斯"]],
  ["apple crumble", ["苹果酥粒烤布丁","蘋果酥粒烤布丁"]],
  ["bread and butter pudding", ["黄油面包布丁","奶油麵包布丁"]],
  ["marinated olives", ["腌橄榄","醃橄欖"]],
  ["wildfarmed focaccia", ["Wildfarmed 佛卡夏面包","Wildfarmed 佛卡夏麵包"]],
  ["focaccia", ["佛卡夏面包","佛卡夏麵包"]],
  ["whipped cod's roe", ["打发鳕鱼籽酱","打發鱈魚卵醬"]],
  ["anchovies", ["鳀鱼","鯷魚"]],
  ["ricotta toasts", ["乳清奶酪烤面包","乳清起司烤麵包"]],
  ["italian salumi", ["意式腌肉","義式醃肉"]],
  ["sea bream crudo", ["生切鲷鱼","生切鯛魚"]],
  ["bucatini cacio e pepe", ["奶酪黑胡椒空心意面","起司黑胡椒空心義大利麵"]],
  ["rigatoni cavolo nero", ["黑羽衣甘蓝粗管面","黑羽衣甘藍粗管麵"]],
  ["agnolotti carbonara", ["卡邦尼意式小饺","卡邦尼義式小餃"]],
  ["wild mushroom gnocchi", ["野菌意式团子","野菇義式麵疙瘩"]],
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

// Strip menu dot leaders and tilde separators only in lookup keys.
const trimPrice = (name: string) => name.replace(/\s*[~～]\s*(?:[£€$]?\s*\d+(?:[.,]\d{1,2})?)?\s*$/u,"").trim();
const normalizeName = (name: string) => key(trimPrice(name)).replace(/[’‘]/g, "'").replace(/[.·…]+$/, "").trim();
export function reviewedName(name: string, target: string) {
  if (!name) return undefined;
  const pair = reviewed.get(normalizeName(name));
  return target === "Chinese (Simplified)" ? pair?.[0] : target === "Chinese (Traditional)" ? pair?.[1] : undefined;
}

// Match reviewed labels only against full titles. Two variants may share a prefix.
export function previewTitle(text: string) {
  return trimPrice(text);
}

export function previewLabels(value: unknown, count: number) {
  if (!Array.isArray(value) || value.length !== count) return null;
  // Preserve indices. One unusable label must not erase other translations.
  return value.map(label => typeof label === "string" && label.length <= 100 &&
    !/[0-9£€$¥₩]/.test(label) ? label.trim() : "");
}

export function quickLabels(names: string[], history: SavedScan[], target: string) {
  const wanted = new Set(names.map(normalizeName));
  const seen = new Map<string, string | null>();
  for (const scan of history.slice(0, 250)) {
    if (scan?.language !== target || !Array.isArray(scan.result?.dishes)) continue;
    for (const dish of scan.result.dishes) {
      if (typeof dish?.original_name !== "string" || typeof dish.translated_name !== "string") continue;
      const id = normalizeName(dish.original_name);
      const label = dish.translated_name.trim();
      if (!wanted.has(id) || !label || key(label) === id || label.length > 90 || /[0-9£€$¥₩]/.test(label)) continue;
      seen.set(id, seen.has(id) && seen.get(id) !== label ? null : label);
    }
  }
  return names.map(name => {
    const id = normalizeName(name);
    const fixed = reviewedName(name, target);
    const pair = previewTerms.get(id);
    const offline = target === "Chinese (Simplified)" ? pair?.[0] : target === "Chinese (Traditional)" ? pair?.[1] : undefined;
    return fixed ?? offline ?? seen.get(id) ?? "";
  });
}

// Offline preview only. Never replace the final menu, evidence or prices.
const previewTerms = new Map<string, [string, string]>([
  ["old spot belly ribs", ["老斑点猪腹肋排","老斑點豬腹肋排"]],
  ["potted beef & bacon", ["罐封牛肉配培根","罐封牛肉配培根"]],
  ["fillet carpaccio", ["生切菲力薄片","生切菲力薄片"]],
  ["roasted bone marrow", ["烤骨髓","烤骨髓"]],
  ["charcoal chicken ana mari", ["安娜玛丽炭烤鸡","安娜瑪麗炭烤雞"]],
  ["dover sole", ["多佛鳎鱼","多佛鰨魚"]],
  ["charcoal-roasted hake", ["炭烤无须鳕","炭烤無鬚鱈"]],
  ["winslade wellington (v)", ["温斯莱德惠灵顿酥皮卷（素）","溫斯萊德威靈頓酥皮卷（素）"]],
  ["cast-iron fillet steak", ["铸铁锅煎菲力牛排","鑄鐵鍋煎菲力牛排"]],
  ["seasonal set menu", ["时令套餐","時令套餐"]],
]);

export function combinePreview(
  local: {name:string; label:string}[], remote: {name:string; label:string; price?:string}[]
) {
  const keys = new Set(remote.map(row => normalizeName(row.name)));
  return [...remote, ...local.filter(row => !keys.has(normalizeName(row.name)))
    .sort((a,b) => Number(!!b.label) - Number(!!a.label))].slice(0,12);
}

// Only request installed English translation when several distinct English
// menu terms agree. Unsupported or uncertain menus keep their printed names.
export function likelyEnglish(names: string[]) {
  const hits = names.join(" ").toLowerCase().match(/\b(?:lobster|crab|cakes|seared|scallops|shrimp|oysters|baked|braised|fillet|ribs|greens|onions|beans|fries|wings|puddings?|sticky|toffee|peanut|butter|shortbread|hot|chocolate|tart|sundae|cheeses|marinated|whipped|toasts|wild|grilled|roasted|roast|chicken|beef|pork|steak|duck|salad|fish|fried|rice|cheese|garlic|mushroom|steamed|bread|soup|potatoes|chips|noodles|prawns|vegetables|lamb|spicy|smoked|with)\b/g);
  return new Set(hits).size >= 3;
}
