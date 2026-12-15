import type { Dish } from "../types";
import type { DishCopy } from "./savedMenuCopy";

const printedOptions = (dish: Dish) => (dish.menu_addons ?? []).slice(0, 12);
export const compactMenuNeedsPrintedCopy = (dishes: readonly Dish[], copies: readonly DishCopy[]) =>
  dishes.some((dish, index) => {
    const copy = copies[index];
    return (!!dish.printed_note?.trim() && !copy?.printed_note_translated) ||
      (!!printedOptions(dish).length && copy?.printed_option_names?.length !== printedOptions(dish).length);
  });

const languageNames: Record<string, string> = {
  english: "English", en: "English", "en-gb": "English", "en-us": "English",
  french: "French", fr: "French", spanish: "Spanish", es: "Spanish",
  italian: "Italian", it: "Italian", japanese: "Japanese", ja: "Japanese",
  korean: "Korean", ko: "Korean", thai: "Thai", th: "Thai",
  "simplified chinese": "Chinese (Simplified)", "chinese (simplified)": "Chinese (Simplified)", "zh-hans": "Chinese (Simplified)", "zh-cn": "Chinese (Simplified)",
  "traditional chinese": "Chinese (Traditional)", "chinese (traditional)": "Chinese (Traditional)", "zh-hant": "Chinese (Traditional)", "zh-tw": "Chinese (Traditional)",
};
export function printedSourceLanguage(value: string) {
  const key = value?.trim().toLowerCase().replace(/_/g, "-");
  return Object.prototype.hasOwnProperty.call(languageNames, key) ? languageNames[key] : undefined;
}

// Reuse the translation service’s description and ordered text-snippet slots.
// Compact scans have no synthetic descriptions/ingredients in these slots.
export function compactTranslationInput(dish: Dish): Dish {
  return {
    ...dish, translated_name: dish.original_name,
    category: dish.original_category || dish.category,
    description: dish.printed_note?.trim() || "",
    ingredients: printedOptions(dish).map(option => option.original_name),
    worth_it: null,
  };
}

export function restoreCompactTranslation(dish: Dish, copy: DishCopy): DishCopy {
  if (printedOptions(dish).length !== (copy.ingredients?.length ?? 0) ||
    (dish.printed_note?.trim() && !copy.description.trim())) throw new Error("Incomplete printed menu translation");
  return {
    translated_name: copy.translated_name, category: copy.category, description: "", ingredients: [], worth_it: null,
    printed_note_translated: dish.printed_note ? copy.description : null,
    printed_option_names: copy.ingredients ?? [],
  };
}

export function presentTranslatedCopy(dish: Dish, copy: DishCopy): Dish {
  const { printed_option_names: labels, ...fields } = copy;
  const options = dish.menu_addons;
  return {
    ...dish, ...fields,
    ...(options?.length && labels?.length === options.length
      ? { menu_addons: options.map((option, index) => ({ ...option, translated_name: labels[index] })) }
      : {}),
  };
}

// Note translation batches exclude dishes without notes and may finish out of order.
export function mergePrintedNotes(
  previous: ReadonlyMap<number, string>, indices: readonly number[], start: number,
  batch: readonly Pick<DishCopy, "printed_note_translated">[],
) {
  const next = new Map(previous);
  batch.forEach((copy, offset) => {
    const index = indices[start + offset];
    const note = copy.printed_note_translated?.trim();
    if (index !== undefined && note) next.set(index, note);
  });
  return next;
}
