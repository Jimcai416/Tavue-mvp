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

export function polishMenuCopy(copy: DishCopy, dish: Dish, language: string): DishCopy {
  if (language !== "Chinese (Simplified)" && language !== "Chinese (Traditional)") return copy;
  // A printed source heading wins; fall back to the scanner's heading only
  // for older menus that did not preserve the original heading separately.
  const heading = headingKey(dish.original_category) || headingKey(dish.category);
  if (sideHeadings.has(heading)) {
    return { ...copy, category: "配菜" };
  }
  return copy;
}
