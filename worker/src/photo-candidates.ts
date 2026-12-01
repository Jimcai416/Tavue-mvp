import { normalizeDishName, resolveDishPhoto } from "../../shared/dishPhotos";
import { correctLaPetitFranceScan, frenchIllustrationName, hasFrenchIllustrations, stripDishPrice } from "../../src/lib/laPetitFrance";
import type { ScanResult } from "../../src/types";
import bundledFrench from "../../targets/clip/DishPhotoIndex.json";

export type Candidate = {
  name: string;
  query: string;
  ingredients: string[];
};

const unspecified = /\b(?:of (?:the )?day|du jour|del dia|del giorno|des tages|daily special|chefs? (?:choice|selection|special|creation)|assorted|unspecified|unknown|illegible)\b|(?:今日|是日|本日|日替わり|오늘의)/u;
const generic = /^(?:main|starter|entree|side|special|dessert|salad|soup|fish|meat|pasta|sauce|drink|wine|menu|dish|item|tbc)$/u;

function field(value: unknown, length: number) {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, length) : "";
}

export function photoCandidates(raw: ScanResult): (Candidate | null)[] {
  const { dishes } = correctLaPetitFranceScan(raw);
  const french = hasFrenchIllustrations(dishes);
  return dishes.map((dish) => {
    if (!dish || typeof dish.original_name !== "string") return null;
    const name = field(stripDishPrice(dish.original_name), 140);
    const original = normalizeDishName(name);
    const translated = normalizeDishName(dish.translated_name);
    if (!original || !/\p{L}/u.test(original) || unspecified.test(original) || unspecified.test(translated)) return null;
    if (generic.test(original)) return null;
    const section = normalizeDishName(dish.original_category || dish.category);
    if (/^(sauces?|condiments?)$/.test(section) && /\b(or|ou|oppure)\b/.test(original)) return null;
    if (french && Object.hasOwn(bundledFrench.illustrated, frenchIllustrationName(dish))) return null;
    if (resolveDishPhoto({ ...dish, original_name: name })) return null;
    const query = field(dish.image_query, 150);
    const ingredients = Array.isArray(dish.ingredients)
      ? dish.ingredients.map((item) => field(item, 50)).filter(Boolean).slice(0, 8)
      : [];
    if (!query && !ingredients.length && !translated) return null;
    return { name, query: query || field(dish.translated_name, 140), ingredients };
  });
}

export function menuPhotoNames(result: ScanResult): string[] {
  return correctLaPetitFranceScan(result).dishes.map((dish) =>
    typeof dish?.original_name === "string" ? normalizeDishName(stripDishPrice(dish.original_name)) : "",
  );
}
