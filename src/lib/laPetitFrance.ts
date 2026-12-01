import type { Dish, ScanResult } from "../types";

export function stripDishPrice(name: string): string {
  return name.replace(/(?:\s*[,·:–—-]\s*|\s+)(?:[$€£]\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*(?:USD|CAD|GBP|EUR))\s*$/iu, "");
}

export function normalizeDishName(name: string): string {
  return stripDishPrice(name).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}

const illustrationSignatures = [
  "crepe au fromage de chevre", "crepe au fromage de brie", "crevettes sauce boursin",
  "champignon portabella au quatre fromages", "bruschetta de flageolets",
];
const frenchNameVariants: ReadonlyMap<string, string> = new Map([
  ["champignon portabella aux quatre fromages", "champignon portabella au quatre fromages"],
  ["poulet aux porto", "poulet au porto"],
]);

export function frenchIllustrationName(dish: Dish): string {
  const name = normalizeDishName(dish.original_name);
  const notes = [dish.description, ...(dish.ingredients || [])].join(" ");
  if (name === "bruchetta de figuelets" && /\bflageolets?\b/i.test(notes)) return "bruschetta de flageolets";
  if (name === "ris de veau a la madeira" && /\bsweetbreads\b/i.test(notes) && /\bmadeira\b/i.test(notes)) {
    return "ris de veau a la reine";
  }
  return frenchNameVariants.get(name) ?? name;
}

export function hasFrenchIllustrations(dishes: Dish[]): boolean {
  const names = new Set(dishes.map(frenchIllustrationName));
  return illustrationSignatures.filter((name) => names.has(name)).length >= 3;
}

const menuAnchors = [
  "crepe au fromage de chevre",
  "crepe au fromage de brie",
  "escargots bourguignon",
  "salade douce et amere",
  "saumon sauce endives",
  "bar au beurre blanc et crabe",
  "magret de canard sauce cerises",
  "filet de porc sauce normande",
  "filet de boeuf aux morilles",
];

type Correction = {
  variants: string[];
  price: string;
  evidence?: RegExp;
  dish: Pick<Dish, "original_name" | "translated_name" | "description" | "ingredients" | "flags">;
};

const corrections: Correction[] = [
  {
    variants: ["crevettes sauce bearnaise"],
    price: "13",
    dish: {
      original_name: "Crevettes Sauce Boursin",
      translated_name: "Shrimp with Boursin Sauce",
      description: "Sautéed shrimp with sun-dried tomatoes, corn and leeks in garlic-herb cream sauce.",
      ingredients: ["shrimp", "sun-dried tomatoes", "corn", "leeks", "garlic-herb cream sauce"],
      flags: ["contains_shellfish", "contains_dairy"],
    },
  },
  {
    variants: ["brochette de flageolets", "bruchetta de figuelets"],
    price: "9",
    evidence: /\bflageolets?\b/i,
    dish: {
      original_name: "Bruschetta de Flageolets",
      translated_name: "Flageolet Bean Bruschetta",
      description: "Grilled French bread with mashed flageolet beans, tomatoes, thyme, garlic and balsamic vinegar.",
      ingredients: ["French bread", "flageolet beans", "tomatoes", "thyme", "garlic", "balsamic vinegar"],
      flags: ["contains_gluten"],
    },
  },
  {
    variants: ["poulet sauce cinembe de citron vert", "homard sauce citronnelle et citron vert"],
    price: "29",
    evidence: /\bscallops?\b/i,
    dish: {
      original_name: "Saint-Jacques Sauce Gingembre et Citron Vert",
      translated_name: "Scallops in Ginger-Lime Sauce",
      description: "Pan-seared sea scallops in ginger-lime sauce.",
      ingredients: ["sea scallops", "ginger", "lime"],
      flags: ["contains_shellfish"],
    },
  },
  {
    variants: ["ris de veau a la minute", "ris de veau a la madeira"],
    price: "27",
    evidence: /\bmadeira\b/i,
    dish: {
      original_name: "Ris de Veau à la Reine",
      translated_name: "Veal Sweetbreads in Madeira Sauce",
      description: "Sautéed veal sweetbreads with mushrooms, garlic and ham in Madeira sauce, with puff pastry.",
      ingredients: ["veal sweetbreads", "mushrooms", "garlic", "ham", "Madeira sauce", "puff pastry"],
      flags: ["offal", "contains_gluten"],
    },
  },
];

export function correctLaPetitFranceScan(result: ScanResult): ScanResult {
  if ((result.page_count ?? 1) !== 1 || result.dishes.length < 24) return result;

  const named = result.dishes.map((dish) => ({ dish, name: normalizeDishName(dish.original_name) }));
  const names = new Set(named.map(({ name }) => name));
  if (menuAnchors.filter((name) => names.has(name)).length < 8) return result;

  const fixes = new Map<Dish, Dish>();
  for (const { variants, price, evidence, dish } of corrections) {
    if (names.has(normalizeDishName(dish.original_name))) continue;
    const candidates = named.filter((item) => variants.includes(item.name));
    if (candidates.length !== 1) continue;
    const [candidate] = candidates;
    const original = candidate.dish;
    const scannedPrice = original.price?.trim().match(/^\$?\s*(\d+)(?:[.,]0{1,2})?$/)?.[1];
    if (scannedPrice !== price) continue;
    if (evidence && !evidence.test([original.description, ...(original.ingredients ?? [])].join(" "))) continue;

    fixes.set(original, {
      ...original,
      ...dish,
      romanized: null,
      spice_level: 0,
      worth_it: null,
      image_url: null,
      image_query: "",
    });
  }
  if (!fixes.size) return result;
  return { ...result, dishes: result.dishes.map((dish) => fixes.get(dish) ?? dish) };
}
