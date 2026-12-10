import type { PrintedMenuAddon } from "../types";

export function printedMenuAddons(value: unknown): PrintedMenuAddon[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap(addon => {
    if (!addon || typeof addon !== "object" || typeof addon.original_name !== "string"
      || !addon.original_name.trim() || addon.original_name.length > 160) return [];
    const price = typeof addon.price === "string" && addon.price.trim() && addon.price.length <= 40
      ? addon.price.trim() : null;
    // Display the exact printed amount in its own field, never add it to the
    // main dish price or infer the total if the portion/upgrade is unclear.
    const translated_name = typeof addon.translated_name === "string" && addon.translated_name.trim()
      && addon.translated_name.length <= 240 ? addon.translated_name.trim() : null;
    return [{ original_name: addon.original_name.trim(), ...(translated_name ? { translated_name } : {}), price }];
  });
}
