import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_CLIENT_HEADER } from "../config";
import type { Dish } from "../types";
import { getClientId } from "./identity";
import { hasInstalledMenuTranslation, tryInstalledMenuTranslationDetailed } from "./installedMenuTranslation";
import { runMenuTranslationBatches, type TranslationProgress } from "./menuTranslationBatches";

const origin = process.env.EXPO_PUBLIC_TAVUE_MENU_TRANSLATION_ORIGIN?.replace(/\/+$/, "");
// Smaller two-way parallel batches reduce the wait for a complete menu.
const BATCH_SIZE = 10;
const prefix = "tavue.savedMenuLanguage.v1:";
export const ORIGINAL_MENU = "__original";
export const canTranslateSavedMenu = !!origin || hasInstalledMenuTranslation;
import { originalMenuCopy, pickDishCopy, polishMenuCopy, type DishCopy } from "./savedMenuCopy";
import { compactMenuNeedsPrintedCopy, compactTranslationInput, resumePrintedNotes, restoreCompactTranslation } from "./printedMenuCopy";
export { originalMenuCopy, pickDishCopy };
export type SavedLanguageView = { choice: string; translated: Record<string, DishCopy[]> };

const storageKey = (id: string) => prefix + id;
const validCopy = (x: unknown): x is DishCopy => {
  if (!x || typeof x !== "object") return false;
  const v = x as Record<string, unknown>;
  return typeof v.translated_name === "string" && v.translated_name.trim().length > 0
    && typeof v.description === "string" && (v.category === null || typeof v.category === "string")
    && (v.worth_it === null || typeof v.worth_it === "string")
    && Array.isArray(v.ingredients) && v.ingredients.every((item: unknown) => typeof item === "string");
};

export async function readSavedMenuLanguage(id: string, dishCount: number, compactDishes?: readonly Dish[]): Promise<SavedLanguageView | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(id));
    if (!raw) return null;
    const { choice, translated } = JSON.parse(raw);
    if (typeof choice !== "string" || !translated || typeof translated !== "object") return null;
    return { choice, translated: Object.fromEntries(Object.entries(translated)
      .filter(([, rows]) => Array.isArray(rows) && rows.length === dishCount && rows.every(validCopy)
        && (!compactDishes || !compactMenuNeedsPrintedCopy(compactDishes, rows)))) as Record<string, DishCopy[]> };
  } catch { return null; }
}

export async function saveMenuLanguage(id: string, next: SavedLanguageView) {
  await AsyncStorage.setItem(storageKey(id), JSON.stringify(next));
}

// Serialize snapshots so a slower early batch cannot overwrite later progress.
let noteWrites = Promise.resolve();
export async function loadPrintedNotes(
  id: string, dishes: Dish[], source: string, language: string, signal: AbortSignal,
  publish: (values: Map<number, string>) => void,
) {
  const key = storageKey(id + ":printed-notes");
  await noteWrites;
  if (signal.aborted) return;
  const raw = await AsyncStorage.getItem(key).catch(() => null);
  await resumePrintedNotes(dishes, language, signal, raw,
    async (missing, onBatch) => {
      if (!canTranslateSavedMenu) return [];
      return (await translateSavedMenu(missing, source, language, signal, undefined, { compact: true, onBatch })).rows;
    },
    publish,
    snapshot => {
      noteWrites = noteWrites.then(() => AsyncStorage.setItem(key, snapshot)).catch(() => {});
    });
  await noteWrites;
}

export async function clearSavedMenuLanguages(): Promise<void> {
  await noteWrites;
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
  if (keys.length) await AsyncStorage.multiRemove(keys);
}

export type InstalledFallback = "missing_languages" | "unsupported" | "timed_out" | "engine_failure";

export async function translateSavedMenu(
  dishes: Dish[],
  sourceLanguage: string,
  language: string,
  signal: AbortSignal,
  onProgress?: (value: TranslationProgress) => void,
  options?: { forceOnline?: boolean; compact?: boolean; onBatch?: (start: number, rows: DishCopy[]) => void },
): Promise<{ rows: DishCopy[]; route: "iphone" | "cloud" | "original"; fallbackReason?: InstalledFallback }> {
  const input = options?.compact ? dishes.map(compactTranslationInput) : dishes;
  const polish = (rows: DishCopy[], start = 0) => rows.map((copy, index) => {
    const dish = dishes[start + index];
    return polishMenuCopy(options?.compact ? restoreCompactTranslation(dish, copy) : copy, dish, language);
  });
  if (signal.aborted) throw new Error("Translation cancelled");
  if (options?.compact && sourceLanguage === language) {
    return { rows: polish(input.map(dish => ({ ...dish, category: dish.category ?? null }))), route: "original" };
  }
  const installed = options?.forceOnline ? null : await tryInstalledMenuTranslationDetailed(input, sourceLanguage, language, signal);
  if (signal.aborted) throw new Error("Translation cancelled");
  if (installed?.ok) return { rows: polish(installed.dishes), route: "iphone" };
  if (!origin) throw new Error("Translation unavailable");
  const clientId = await getClientId();
  // Size batches by content. Short name-only menus can use the full 20-row
  // endpoint capacity. Long descriptions retain the conservative limit.
  const batchSize = input.every(dish => !dish.ingredients?.length && !dish.worth_it &&
    (dish.description?.length ?? 0) <= 64 && dish.original_name.length <= 64 &&
    (dish.translated_name?.length ?? 0) <= 64 && (dish.original_category || dish.category || "").length <= 48)
    ? (input.length <= 20 ? BATCH_SIZE : Math.min(20, Math.ceil(input.length / 2))) : BATCH_SIZE;
  const rows = await runMenuTranslationBatches(dishes.length, batchSize, signal, async start => {
    const rows = input.slice(start, start + batchSize).map((dish, i) => ({
      id: start + i, original_name: dish.original_name.slice(0, 200),
      translated_name: (dish.translated_name ?? "").slice(0, 200),
      category: (dish.original_category || dish.category || "").slice(0, 100),
      description: (dish.description ?? "").slice(0, 500),
      worth_it: dish.worth_it?.slice(0, 300) ?? null,
      ingredients: (Array.isArray(dish.ingredients) ? dish.ingredients : []).filter(item => typeof item === "string").slice(0, 16).map(item => item.slice(0, 80)),
    }));
    const response = await fetch(origin + "/translate-menu", {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", [API_CLIENT_HEADER]: clientId },
      body: JSON.stringify({ language, rows }),
    });
    if (!response.ok) throw new Error("Translation unavailable");
    const payload = await response.json() as { rows?: Array<DishCopy & { id: number }> };
    if (!Array.isArray(payload.rows) || payload.rows.length !== rows.length
      || rows.some(({ id }, index) => payload.rows?.[index]?.id !== id || !validCopy(payload.rows[index]))) {
      throw new Error("Incomplete translation");
    }
    if (signal.aborted) throw new Error("Translation cancelled");
    const verified = polish(payload.rows.map(pickDishCopy), start);
    options?.onBatch?.(start, verified);
    return verified;
  }, onProgress);
  return { rows, route: "cloud", fallbackReason: installed?.reason };
}

const labelCopy = {
  en: { title: "Menu language", original: "Original", wait: "Translating", background: "Keep browsing while we translate.", iphone: "Translated on iPhone", cloud: "Translated online", retry: "Retry", cancel: "Cancel", error: "Couldn’t change the menu language. Try again.", unavailable: "New translations aren’t available in this build.", saved: "Saved translation", originalNote: "Shows the names and section headings saved from the original menu. Some older scans did not save the original headings." },
  zh: { title: "菜单语言", original: "原文", wait: "正在翻译", background: "翻译期间可以继续看菜单。", iphone: "已在 iPhone 本机翻译", cloud: "已在线翻译", retry: "重试", cancel: "取消", error: "暂时无法切换菜单语言，请再试一次。", unavailable: "此版本暂不支持新的翻译。", saved: "已保存的译文", originalNote: "显示扫描时保存的菜名和原文栏目。一些旧记录没有保存原文栏目。" },
  hk: { title: "餐牌語言", original: "原文", wait: "正在翻譯", background: "翻譯期間可以繼續看餐牌。", iphone: "已在 iPhone 本機翻譯", cloud: "已在線翻譯", retry: "重試", cancel: "取消", error: "暫時無法切換餐牌語言，請再試一次。", unavailable: "此版本暫不支援新的翻譯。", saved: "已儲存的譯文", originalNote: "顯示掃描時儲存的菜名和原文欄目。有些舊紀錄沒有儲存原文欄目。" },
};
export function menuLanguageCopy(uiLanguage: string) {
  return uiLanguage === "Chinese (Simplified)" ? labelCopy.zh : uiLanguage === "Chinese (Traditional)" ? labelCopy.hk : labelCopy.en;
}
