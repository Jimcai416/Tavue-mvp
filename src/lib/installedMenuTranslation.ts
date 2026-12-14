import { requireOptionalNativeModule } from "expo";
import { previewLabels } from "./earlyMenu";
import { Platform } from "react-native";
import type { Dish } from "../types";
import { applyInstalledMenuCopy, installedMenuLocales, planInstalledMenuCopy } from "./installedMenuCopy";
import type { DishCopy } from "./savedMenuCopy";

type Bridge = {
  translateInstalled(source: string, target: string, texts: string[]): Promise<unknown>;
  translationStatus?(source: string, target: string): Promise<unknown>;
  prepareTranslation?(source: string, target: string, labels: PreparationLabels | null): Promise<unknown>;
};
type PreparationLabels = { title: string; message: string; close: string };
export type InstalledMenuTranslationStatus = "installed" | "supported" | "unsupported" | "unavailable";
export type InstalledMenuTranslationReason = "missing_languages" | "unsupported" | "timed_out" | "engine_failure";
type TranslationResult = { ok: true; dishes: DishCopy[] } | { ok: false; reason: InstalledMenuTranslationReason };

const enabled = (process.env.EXPO_PUBLIC_APP_ENV === "testflight-accounts" ||
  process.env.EXPO_PUBLIC_APP_ENV === "production-accounts")
  && process.env.EXPO_PUBLIC_TAVUE_INSTALLED_MENU_TRANSLATION === "1";
export const hasInstalledMenuTranslation = enabled && Platform.OS === "ios" && Number.parseInt(String(Platform.Version), 10) >= 26;
const fallbackMs = 5_000;

function nativeBridge() {
  return hasInstalledMenuTranslation ? requireOptionalNativeModule<Bridge>("TavueMenuTranslation") : null;
}
function getPair(from: string, to: string): [string, string] | null {
  const source = installedMenuLocales[from], target = installedMenuLocales[to];
  return source && target && source !== target ? [source, target] : null;
}
function validStatus(value: unknown): InstalledMenuTranslationStatus {
  return value === "installed" || value === "supported" || value === "unsupported" ? value : "unavailable";
}
export async function getInstalledMenuTranslationStatus(from: string, to: string): Promise<InstalledMenuTranslationStatus> {
  const bridge = nativeBridge();
  if (!bridge?.translationStatus) return "unavailable";
  const pair = getPair(from, to);
  if (!pair) return "unsupported";
  try { return validStatus(await bridge.translationStatus(...pair)); } catch { return "unavailable"; }
}

// This can present Apple's system download confirmation. Only call after a user taps Download.
export async function prepareInstalledMenuTranslation(from: string, to: string, labels?: PreparationLabels): Promise<InstalledMenuTranslationStatus> {
  const bridge = nativeBridge();
  if (!bridge?.prepareTranslation) return "unavailable";
  const pair = getPair(from, to);
  if (!pair) return "unsupported";
  try {
    return validStatus(await bridge.prepareTranslation(...pair, labels ?? null));
  } catch { return "unavailable"; }
}

function boundedNativeCall(run: () => Promise<unknown>, signal: AbortSignal) {
  return new Promise<{ kind: "value"; value: unknown } | { kind: "timed_out" | "engine_failure" }>((resolve) => {
    if (signal.aborted) { resolve({ kind: "engine_failure" }); return; }
    const finish = (value: Parameters<typeof resolve>[0]) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      resolve(value);
    };
    const cancel = () => finish({ kind: "engine_failure" });
    const timer = setTimeout(() => finish({ kind: "timed_out" }), fallbackMs);
    signal.addEventListener("abort", cancel, { once: true });
    Promise.resolve().then(run).then(value => finish({ kind: "value", value }), cancel);
  });
}

export async function tryInstalledMenuTranslationDetailed(dishes: Dish[], from: string, to: string, signal: AbortSignal): Promise<TranslationResult> {
  const bridge = nativeBridge();
  const pair = getPair(from, to);
  if (!bridge || !pair) return { ok: false, reason: "unsupported" };
  const plan = planInstalledMenuCopy(dishes);
  if (!plan) return { ok: false, reason: "engine_failure" };
  const [source, target] = pair;
  const result = await boundedNativeCall(() => bridge.translateInstalled(source, target, plan.texts), signal);
  if (result.kind !== "value") return { ok: false, reason: result.kind };
  if (signal.aborted) return { ok: false, reason: "engine_failure" };
  const native = result.value;
  const packet = native && typeof native === "object" && !Array.isArray(native)
    ? native as Record<string, unknown>
    : null;
  if (packet && "missing_languages" in packet) return { ok: false, reason: "missing_languages" };
  if (packet && "unsupported" in packet) return { ok: false, reason: "unsupported" };
  const copy = applyInstalledMenuCopy(plan, packet ? packet.translated : native);
  return copy ? { ok: true, dishes: copy } : { ok: false, reason: "engine_failure" };
}

export async function tryInstalledMenuTranslation(dishes: Dish[], from: string, to: string, signal: AbortSignal) {
  const result = await tryInstalledMenuTranslationDetailed(dishes, from, to, signal);
  return result.ok ? result.dishes : null;
}

// Names only, using the existing installed-only bridge. A preview must never
// start a language download, cloud request or a second scan.
export async function previewEnglishNames(names: string[], target: string, signal: AbortSignal, report?: (reason: string) => void) {
  const bridge = nativeBridge();
  const pair = getPair("English", target);
  if (!bridge || !pair || !names.length || signal.aborted) {
    report?.(!bridge ? "bridge unavailable" : !pair ? "unsupported pair" : "skipped");
    return null;
  }
  const result = await boundedNativeCall(() => bridge.translateInstalled(pair[0], pair[1], names), signal);
  if (signal.aborted || result.kind !== "value") {
    report?.(signal.aborted ? "cancelled" : result.kind);
    return null;
  }
  if (result.value && typeof result.value === "object") {
    if ("missing_languages" in result.value) { report?.("pack missing"); return null; }
    if ("unsupported" in result.value) { report?.("unsupported pair"); return null; }
  }
  const value = result.value as { translated?: unknown };
  const labels = Array.isArray(value) ? value : value?.translated;
  const checked = previewLabels(labels, names.length);
  report?.(!checked ? "invalid response" :
    checked.some((s,i) => s && s !== names[i]) ? "translated" : "unchanged");
  return checked;
}
