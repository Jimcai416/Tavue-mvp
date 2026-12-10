const allergens = ["gluten","crustaceans","eggs","fish","peanuts","soy","milk","tree_nuts","celery","mustard","sesame","sulphites","lupin","molluscs"];
const evidence = ["pescatarian","vegetarian","vegan","meat","seafood","animal_products","pork","pork_free","alcohol","alcohol_free","egg_free","dairy_free","cooked","offal_free"];
const legacyFlags = ["spicy","raw","offal","contains_nuts","contains_shellfish","contains_gluten","contains_dairy","vegetarian","vegan","house_special"];
const meatWords = /\b(?:chicken|beef|pork|turkey|veal|lamb|duck|goose|bacon|ham|lard|pancetta|guanciale|prosciutto|chorizo|gelatin|gelatine)\b|(?:鸡高汤|雞高湯|牛肉汤|牛肉湯|猪油|豬油|培根|火腿)|\b(?:bouillon de (?:poulet|bœuf)|brodo di (?:pollo|manzo)|caldo de (?:pollo|carne))\b/iu;
const porkWords = /\b(?:pork|bacon|ham|lard|pancetta|guanciale|prosciutto)\b|(?:猪肉|豬肉|猪油|豬油|培根|火腿)/iu;
const alcoholWords = /\b(?:brandy|sherry|vodka|whisky|whiskey|cognac|vermouth|madeira wine|white wine|red wine|rice wine|cooking wine|dark beer|dry cider|hard cider|beer batter|sake)\b|(?:料酒|紹興酒|绍兴酒|白兰地|白蘭地|清酒|啤酒)/iu;
function positiveClues(dish, tags) {
  for (const raw of Array.isArray(dish.ingredients) ? dish.ingredients : []) {
    if (typeof raw !== "string") continue;
    // Avoid overriding explicit plant-based substitutes or exclusions.
    if (/\b(?:no|not|without|free|alcohol-free|vegan|vegetarian|plant-based|mock|alternative|imitation|substitute|style)\b|不含|無酒精|无酒精|素肉|素火腿/iu.test(raw)) continue;
    if (meatWords.test(raw)) tags.add("meat");
    if (porkWords.test(raw)) tags.add("pork");
    if (alcoholWords.test(raw)) tags.add("alcohol");
  }
}
export const menuDietaryRules = `
- For every dish, include two arrays: "menu_allergens" using only ${allergens.join(", ")}, and "dietary_evidence" using only ${evidence.join(", ")}.
- Only tag allergens and ingredient clues directly supported by the printed name, description, ingredient list, or the menu's own legend. Include explicit "may contain" allergen clues. Distinguish peanuts from tree nuts; fish, crustaceans and molluscs from one another. When a generic warning is ambiguous, retain the legacy warning in flags instead of guessing the group. A missing tag NEVER means allergen-free. Do not guess undisclosed preparation, "free from" claims, certification, or cross-contact.
- "pescatarian", "vegetarian", "vegan", "pork_free", "alcohol_free", "egg_free", "dairy_free" and "offal_free" are literal menu claims or unambiguous legend markers ONLY. Never infer a free-from claim from an incomplete ingredient list. A vegan claim must not hide conflicting menu clues.
- "meat" is non-seafood meat including meat broth, lard, or meat gravy. For example, a fish chowder with chicken stock must have both "seafood" and "meat". Keep explicitly listed stocks, sauces and alcohol in "ingredients", even when minor. "seafood" includes fish sauce, anchovies, shrimp paste and fish or seafood stock. "animal_products" includes explicitly stated eggs, dairy, honey or animal-derived gelatin. "pork" includes ham, bacon and lard. "alcohol" includes alcohol explicitly listed as an ingredient, even if cooked. "cooked" requires the menu explicitly describes the relevant dish as cooked through; raw or ambiguous preparations cannot receive it. Mark unknowns with empty arrays. Maintain the same item count and order.`;
export const menuDietarySchema = `      "menu_allergens": string[],\n      "dietary_evidence": string[],\n`;
export function sanitizeMenuDietary(dish, enabled) {
  const valid = (value, allowed) => [...new Set((Array.isArray(value) ? value.slice(0, 32) : []).filter(x => allowed.includes(x)))];
  if (enabled) {
    dish.menu_allergens = valid(dish.menu_allergens, allergens);
    const tags = new Set(valid(dish.dietary_evidence, evidence));
    positiveClues(dish, tags);
    dish.dietary_evidence = [...tags];
    dish.flags = valid(dish.flags, legacyFlags);
  } else {
    delete dish.menu_allergens;
    delete dish.dietary_evidence;
  }
  return dish;
}
