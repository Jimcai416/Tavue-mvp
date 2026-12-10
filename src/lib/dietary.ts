import type { Dish } from "../types";

export const ALLERGENS = [
  "gluten", "crustaceans", "eggs", "fish", "peanuts", "soy", "milk",
  "tree_nuts", "celery", "mustard", "sesame", "sulphites", "lupin", "molluscs",
] as const;
export type Allergen = typeof ALLERGENS[number];

export const DIETS = ["none", "flexitarian", "pescatarian", "vegetarian", "vegan", "lacto", "ovo"] as const;
export type Diet = typeof DIETS[number];
export const AVOIDANCES = ["pork", "alcohol", "raw", "offal"] as const;
export type Avoidance = typeof AVOIDANCES[number];
export type DietaryEvidence = "pescatarian" | "vegetarian" | "vegan" | "meat" | "seafood" |
  "animal_products" | "pork" | "pork_free" | "alcohol" | "alcohol_free" | "egg_free" | "dairy_free" | "cooked" | "offal_free";
export type DietaryFit = "possible" | "ask" | "conflict";

export interface FoodProfile {
  diet: Diet;
  avoid: Avoidance[];
  allergens: Allergen[];
  preferSpicy: boolean;
}

export const EMPTY_FOOD_PROFILE: FoodProfile = { diet: "none", avoid: [], allergens: [], preferSpicy: false };

const safeArray = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const stringList = <T extends string>(value: unknown, allowed: readonly T[]): T[] =>
  [...new Set(safeArray(value).filter((key): key is T => allowed.includes(key as T)))];

const LEGACY_ALLERGENS: Record<string, Allergen[]> = {
  contains_nuts: ["peanuts", "tree_nuts"], contains_shellfish: ["crustaceans", "molluscs"],
  contains_gluten: ["gluten"], contains_dairy: ["milk"],
};

export function normalizeFoodProfile(value: unknown): FoodProfile {
  const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const oldPrefer = safeArray(item.prefer);
  const oldAvoid = safeArray(item.avoid);
  return {
    diet: DIETS.includes(item.diet as Diet) ? item.diet as Diet
      : oldPrefer.includes("vegan") ? "vegan" : oldPrefer.includes("vegetarian") ? "vegetarian" : "none",
    avoid: stringList(item.avoid, AVOIDANCES),
    allergens: Array.isArray(item.allergens) ? stringList(item.allergens, ALLERGENS)
      : [...new Set(oldAvoid.flatMap((flag) => typeof flag === "string" ? LEGACY_ALLERGENS[flag] || [] : []))],
    preferSpicy: item.preferSpicy === true || (item.preferSpicy === undefined && oldPrefer.includes("spicy")),
  };
}

export function hasFoodProfile(profile: FoodProfile): boolean {
  return profile.diet !== "none" || !!profile.avoid.length || !!profile.allergens.length || profile.preferSpicy;
}

export function riskFlags(dish: Dish, profile: FoodProfile): Allergen[] {
  const specific = stringList(dish.menu_allergens, ALLERGENS);
  const known = new Set(specific);
  for (const flag of dish.flags) {
    const candidates = LEGACY_ALLERGENS[flag] || [];
    // A legacy broad warning does not identify which subgroup it refers to.
    // A separate specific clue cannot prove the other subgroup is absent.
    candidates.forEach((item) => known.add(item));
  }
  return profile.allergens.filter((item) => known.has(item));
}

export function isPlantForward(dish: Dish): boolean {
  const tags = dish.dietary_evidence;
  return Array.isArray(tags) && (tags.includes("vegan") || tags.includes("vegetarian")) &&
    dietaryFit(dish, { ...EMPTY_FOOD_PROFILE, diet: "vegetarian" }) === "possible";
}

export function dietaryFit(dish: Dish, profile: FoodProfile): DietaryFit | null {
  if ((profile.diet === "none" || profile.diet === "flexitarian") && !profile.avoid.length) return null;
  const tags = new Set(Array.isArray(dish.dietary_evidence) ? dish.dietary_evidence : []);
  const allergens = new Set(Array.isArray(dish.menu_allergens) ? dish.menu_allergens : []);
  const meat = tags.has("meat") || tags.has("pork") || dish.flags.includes("offal");
  const seafood = tags.has("seafood") || dish.flags.includes("contains_shellfish") ||
    allergens.has("fish") || allergens.has("crustaceans") || allergens.has("molluscs");
  const dairy = dish.flags.includes("contains_dairy") || allergens.has("milk");
  const eggs = allergens.has("eggs");
  const vegan = tags.has("vegan");
  const vegetarian = vegan || tags.has("vegetarian");
  let uncertain = false;
  if (profile.diet !== "none" && profile.diet !== "flexitarian") {
    if (meat || (profile.diet !== "pescatarian" && seafood)) return "conflict";
    if (profile.diet === "vegan" && (dairy || eggs || tags.has("animal_products"))) return "conflict";
    if ((profile.diet === "lacto" && eggs) || (profile.diet === "ovo" && dairy)) return "conflict";
    const qualifies = profile.diet === "pescatarian" ? vegetarian || tags.has("pescatarian")
      : profile.diet === "vegan" ? vegan
      : profile.diet === "lacto" ? vegan || (vegetarian && tags.has("egg_free"))
      : profile.diet === "ovo" ? vegan || (vegetarian && tags.has("dairy_free"))
      : vegetarian;
    if (!qualifies) uncertain = true;
  }
  for (const avoidance of profile.avoid) {
    if (avoidance === "raw" || avoidance === "offal") {
      if (dish.flags.includes(avoidance)) return "conflict";
      if (avoidance === "raw" ? !tags.has("cooked") : !(tags.has("offal_free") ||
          (!meat && (vegetarian || tags.has("pescatarian"))))) uncertain = true;
    } else {
      if (tags.has(avoidance)) return "conflict";
      if (avoidance === "pork" ? !(tags.has("pork_free") || (!meat && (vegetarian || tags.has("pescatarian"))))
        : !tags.has("alcohol_free")) uncertain = true;
    }
  }
  return uncertain ? "ask" : "possible";
}

export function isForYou(dish: Dish, profile: FoodProfile): boolean {
  if (riskFlags(dish, profile).length) return false;
  const fit = dietaryFit(dish, profile);
  if (fit === "conflict" || fit === "ask") return false;
  return !profile.preferSpicy || dish.spice_level > 0 || dish.flags.includes("spicy");
}
