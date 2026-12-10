// A small verified catalog. Producer records are display-only: never use them
// to supply menu ingredients, dietary evidence, or allergy claims.
type WineProducerInfo = Readonly<{
  id: string;
  sourceName: string;
  sourceUrl: string;
  grapes: readonly [string, string, string];
}>;

const MUMM_CORDON_ROUGE: WineProducerInfo = {
  id: "gh-mumm-cordon-rouge",
  sourceName: "G.H. Mumm",
  sourceUrl: "https://www.mumm.com/en-gb/product/cordon-rouge-new-design/",
  grapes: ["Pinot Noir", "Chardonnay", "Meunier"],
};

function normalizeLabel(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

// Only match the entire printed label. Allow menu item codes at the beginning,
// punctuation/quote differences, and the exact Reims region (including Tim's
// transposed OCR form). Unknown editions, explicit vintages and mixed drinks
// must not receive data from a similarly named wine.
export function getWineProducerInfo(originalName: string): WineProducerInfo | null {
  const label = normalizeLabel(originalName)
    .replace(/^[a-z]{0,2}\d[a-z]{1,4}\d{2,5}(?:\s+|[.,:;–—-]\s*)/, "")
    .replace(/[."“”‘’'«»,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:g\s*h\s*)?mumm cordon rouge(?: (?:(?:reims|remis)(?: france)?|france))?$/.test(label)
    ? MUMM_CORDON_ROUGE : null;
}

const GENERIC_GRAPE = new Set([
  "葡萄", "grape", "grapes", "raisin", "raisins", "uva", "uve", "uvas",
  "ブドウ", "ぶどう", "포도", "องุ่น",
]);

export function shouldReplaceGenericWineIngredients(ingredients?: readonly string[]): boolean {
  return !ingredients?.length || (ingredients.length === 1 && GENERIC_GRAPE.has(normalizeLabel(ingredients[0])));
}

type WineDetailLabels = Readonly<{
  menuIngredients: string;
  menuUnspecified: string;
  grapesTitle: string;
  producerLabel: string;
  sourceLink: string;
  grapes?: WineProducerInfo["grapes"];
}>;

const LABELS: Record<string, WineDetailLabels> = {
  English: { menuIngredients: "Menu ingredients", menuUnspecified: "Not listed on the wine list", grapesTitle: "Grape varieties", producerLabel: "Producer information", sourceLink: "Official website" },
  "Chinese (Simplified)": { menuIngredients: "菜单配料", menuUnspecified: "酒单未注明", grapesTitle: "葡萄品种", producerLabel: "酒庄资料", sourceLink: "官网", grapes: ["黑皮诺", "霞多丽", "莫尼耶"] },
  "Chinese (Traditional)": { menuIngredients: "餐牌配料", menuUnspecified: "酒單未註明", grapesTitle: "葡萄品種", producerLabel: "酒莊資料", sourceLink: "官網", grapes: ["黑皮諾", "霞多麗", "莫尼耶"] },
  French: { menuIngredients: "Ingrédients du menu", menuUnspecified: "Non précisés sur la carte des vins", grapesTitle: "Cépages", producerLabel: "Informations du producteur", sourceLink: "Site officiel" },
  Italian: { menuIngredients: "Ingredienti del menu", menuUnspecified: "Non indicati sulla carta dei vini", grapesTitle: "Vitigni", producerLabel: "Informazioni del produttore", sourceLink: "Sito ufficiale" },
  Spanish: { menuIngredients: "Ingredientes del menú", menuUnspecified: "No indicados en la carta de vinos", grapesTitle: "Variedades de uva", producerLabel: "Información del productor", sourceLink: "Sitio oficial" },
  Japanese: { menuIngredients: "メニューの原材料", menuUnspecified: "ワインリストに記載なし", grapesTitle: "ブドウ品種", producerLabel: "生産者の情報", sourceLink: "公式サイト", grapes: ["ピノ・ノワール", "シャルドネ", "ムニエ"] },
  Korean: { menuIngredients: "메뉴의 재료", menuUnspecified: "와인 목록에 표시되지 않음", grapesTitle: "포도 품종", producerLabel: "생산자 자료", sourceLink: "공식 사이트", grapes: ["피노 누아", "샤르도네", "뫼니에"] },
  Thai: { menuIngredients: "ส่วนผสมในเมนู", menuUnspecified: "ไม่ได้ระบุในรายการไวน์", grapesTitle: "พันธุ์องุ่น", producerLabel: "ข้อมูลจากผู้ผลิต", sourceLink: "เว็บไซต์ทางการ" },
};

export function wineDetailLabels(language: string) {
  return LABELS[language] ?? LABELS.English;
}
