import type { Dish } from "../types";

export type DishCopy = Pick<Dish, "translated_name" | "category" | "description" | "worth_it" | "ingredients"> & {
  printed_note_translated?: string | null;
  printed_option_names?: string[];
};

// This is a projection, not a reconstructed menu. Untrusted cache/provider
// fields never replace dish identity, prices, flags or evidence.
export function pickDishCopy(copy: DishCopy): DishCopy {
  const { translated_name, category, description, worth_it, ingredients } = copy;
  const { printed_note_translated, printed_option_names } = copy;
  return { translated_name, category, description, worth_it, ingredients,
    ...(typeof printed_note_translated === "string" || printed_note_translated === null ? { printed_note_translated } : {}),
    ...(Array.isArray(printed_option_names) && printed_option_names.length <= 12
      && printed_option_names.every(label => typeof label === "string" && label.length > 0 && label.length <= 240)
      ? { printed_option_names } : {}),
  };
}

export function originalMenuCopy(dish: Dish): DishCopy {
  return {
    translated_name: dish.original_name,
    category: dish.original_category?.trim() || null,
    description: "", worth_it: null, ingredients: [],
    printed_note_translated: null,
    ...(dish.menu_addons?.length ? { printed_option_names: dish.menu_addons.map(option => option.original_name) } : {}),
  };
}

// Headings are a small, reviewed menu vocabulary, not a general dictionary.
// Never use these rules to edit the printed original or anything in the order.
const sideHeadings = new Set([
  "sides", "side dishes", "side orders", "accompagnements", "contorni", "guarniciones",
]);
function headingKey(value: string | null | undefined) {
  return value?.trim().toLowerCase().replace(/[:：]$/, "").trim() ?? "";
}

const sections = new Map<string, string[]>([
  ["starter", ["前菜"]], ["starters", ["前菜"]], ["appetizers", ["开胃菜","開胃菜"]],
  ["appetisers", ["开胃菜","開胃菜"]], ["light bites", ["小食"]],
  ["mains", ["主菜"]], ["main courses", ["主菜"]], ["main dishes", ["主菜"]],
  ["house specials", ["招牌菜"]], ["desserts", ["甜点","甜點"]], ["drinks", ["饮品","飲品"]],
  ["soups", ["汤类","湯類"]], ["salads", ["沙拉"]], ["noodles", ["面食","麵食"]],
]);
const cuisines = new Map<string, string[]>([
  ["vietnamese", ["越南菜"]], ["italian", ["意大利菜","義大利菜"]], ["french", ["法国菜","法國菜"]],
  ["chinese", ["中餐"]], ["japanese", ["日本料理"]], ["korean", ["韩国料理","韓國料理"]],
  ["british", ["英式料理"]], ["spanish", ["西班牙菜"]], ["thai", ["泰国菜","泰國菜"]],
  ["indian", ["印度菜"]], ["mexican", ["墨西哥菜"]], ["greek", ["希腊菜","希臘菜"]],
]);
const chinese = (lang: string) => lang === "Chinese (Simplified)" || lang === "Chinese (Traditional)";
const localized = (values: string[] | undefined, lang: string) =>
  (lang === "Chinese (Traditional)" && values?.[1]) || values?.[0];
export function cuisineTitle(title: string | null | undefined, lang: string) {
  return chinese(lang) ? localized(cuisines.get(headingKey(title).replace(/ (cuisine|food|menu)$/, "")), lang) || title : title;
}

export function polishMenuCopy(copy: DishCopy, dish: Dish, language: string): DishCopy {
  if (language !== "Chinese (Simplified)" && language !== "Chinese (Traditional)") return copy;
  // A printed source heading wins; fall back to the scanner's heading only
  // for older menus that did not preserve the original heading separately.
  const heading = headingKey(dish.original_category) || headingKey(dish.category);
  if (sideHeadings.has(heading)) {
    return { ...copy, category: "配菜" };
  }
  if (heading === "desserts" && copy.category === "甜品") return copy;
  const category = localized(sections.get(heading), language);
  return category ? { ...copy, category } : copy;
}
