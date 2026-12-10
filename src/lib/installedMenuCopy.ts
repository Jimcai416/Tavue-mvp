import type { Dish } from "../types";
import type { DishCopy } from "./savedMenuCopy";

const maxTexts = 180;
const maxLength = 1024;

export const installedMenuLocales: Readonly<Record<string, string>> = {
  English: "en", French: "fr", Italian: "it", Spanish: "es", Japanese: "ja",
  Korean: "ko", Thai: "th", "Chinese (Simplified)": "zh-Hans", "Chinese (Traditional)": "zh-Hant",
};
type IndexedCopy = {
  name: number; description: number | null; category: number | null;
  advice: number | null; ingredients: number[];
};

export function planInstalledMenuCopy(dishes: readonly Dish[]) {
  const texts: string[] = [];
  const byText = new Map<string, number>();
  const rows: IndexedCopy[] = [];
  const slot = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return null;
    const text = value.trim();
    if (text.length > maxLength) return -1;
    const existing = byText.get(text);
    if (existing !== undefined) return existing;
    if (texts.length >= maxTexts) return -1;
    const index = texts.push(text) - 1;
    byText.set(text, index);
    return index;
  };
  for (const dish of dishes) {
    // Use text from the currently saved language. The original menu can be
    // in a different script and is never edited by this path.
    const name = slot(dish.translated_name);
    const description = slot(dish.description);
    const category = slot(dish.category);
    const advice = slot(dish.worth_it);
    const ingredients = Array.isArray(dish.ingredients) ? dish.ingredients.map(slot) : [];
    if (name === null || name < 0 || [description, category, advice].includes(-1)
      || ingredients.some(value => value === null || value < 0)) return null;
    rows.push({ name, description, category, advice, ingredients: ingredients as number[] });
  }
  return texts.length ? { texts, rows } : null;
}

export function applyInstalledMenuCopy(plan: NonNullable<ReturnType<typeof planInstalledMenuCopy>>, translated: unknown): DishCopy[] | null {
  if (!Array.isArray(translated) || translated.length !== plan.texts.length
    || translated.some(value => typeof value !== "string" || !value.trim() || value.length > 2048)) return null;
  const read = (index: number | null) => index === null ? null : translated[index] as string;
  return plan.rows.map(row => ({
    translated_name: translated[row.name],
    description: read(row.description) ?? "",
    category: read(row.category),
    worth_it: read(row.advice),
    ingredients: row.ingredients.map(index => translated[index]),
  }));
}
