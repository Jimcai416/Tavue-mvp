import AsyncStorage from "@react-native-async-storage/async-storage";
import { Dish, ScanResult } from "../types";
import { readMigratedValue } from "./storage";

export const CURRENCY_KEY = "tavue.targetCurrency";
const ORIGINAL_PRICES_KEY = "tavue.originalPricesOnly";
let originalPricesOnly = false;

export function getOriginalPricesOnly(): boolean { return originalPricesOnly; }
export function setOriginalPricesOnly(value: boolean): void {
  originalPricesOnly = value;
  void AsyncStorage.setItem(ORIGINAL_PRICES_KEY, value ? "1" : "0").catch(() => {});
}
const LEGACY_CURRENCY_KEYS = ["carte.targetCurrency"];

export const CURRENCIES = [
  { code: "GBP", symbol: "£", label: "British Pound" },
  { code: "USD", symbol: "$", label: "US Dollar" },
  { code: "EUR", symbol: "€", label: "Euro" },
  { code: "CNY", symbol: "¥", label: "Chinese Yuan" },
  { code: "HKD", symbol: "HK$", label: "Hong Kong Dollar" },
  { code: "JPY", symbol: "¥", label: "Japanese Yen" },
  { code: "KRW", symbol: "₩", label: "South Korean Won" },
  { code: "THB", symbol: "฿", label: "Thai Baht" },
  { code: "SGD", symbol: "S$", label: "Singapore Dollar" },
  { code: "AUD", symbol: "A$", label: "Australian Dollar" },
  { code: "CAD", symbol: "C$", label: "Canadian Dollar" },
  { code: "AED", symbol: "د.إ", label: "UAE Dirham" },
  { code: "CHF", symbol: "CHF", label: "Swiss Franc" },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]["code"];

const DEFAULT_CURRENCY: CurrencyCode = "GBP";
const CURRENCY_CODES = new Set<string>(CURRENCIES.map((item) => item.code));

let currentCurrency: CurrencyCode = DEFAULT_CURRENCY;

export function getCurrency(): CurrencyCode {
  return currentCurrency;
}

export function getCurrencySymbol(code: string | null | undefined): string {
  return CURRENCIES.find((item) => item.code === code)?.symbol ?? code ?? "";
}

// Never infer the printed currency from the conversion preference.
// A slash does not establish portion sizes.
export function printedTitle(name:string, price?:string|null) {
  const suffix = name.match(/\s+[~～–—-]\s*([£€$¥₩]?\s*\d+(?:[.,]\d+)?)\s*$/u);
  if (!suffix || !price) return name;
  const digits = (s:string)=>s.replace(/^[£€$¥₩]\s*/u,"").trim();
  return digits(suffix[1])===digits(price) ? name.slice(0,suffix.index) : name;
}

export function menuPrice(value: string | null | undefined, currency?: string | null, label = "Price"): string {
  const raw = value?.trim() ?? "";
  const code = currency?.trim().toUpperCase();
  if (!raw) return "";
  if (!code || !/^[A-Z]{3}$/.test(code)) {
    if (/\p{Sc}|\b[A-Z]{3}\b/u.test(raw)) return raw;
    return label + " " + raw.replace(/\s*[/／]\s*/g, " / ");
  }
  const symbol = getCurrencySymbol(code);
  const prefix = symbol + (/^[A-Z]{3}$/.test(symbol) || code === "AED" ? " " : "");
  if (/^\d+(?:[.,]\d{1,2})?\s+(?:for\s+\d+|per\s+[a-z]+)$/i.test(raw)) return prefix + raw;
  const parts = raw.split(/\s*[/／]\s*/);
  const amounts = parts.map(p => p.startsWith(symbol) ? p.slice(symbol.length).trim() : p);
  if (amounts.every(p => /^\d+(?:[.,]\d+)*$/.test(p))) {
    return amounts.map(p => prefix + p).join(" / ");
  }
  return raw.replace(/^(each\s+|[+]\s*)(\d+(?:[.,]\d+)?)$/i, (_, label, n) => label + prefix + n);
}

export function setCurrency(code: string): CurrencyCode {
  if (!CURRENCY_CODES.has(code)) return currentCurrency;
  currentCurrency = code as CurrencyCode;
  AsyncStorage.setItem(CURRENCY_KEY, currentCurrency).catch(() => {});
  return currentCurrency;
}

export async function initCurrency(): Promise<CurrencyCode> {
  try {
    const [saved, savedOriginal] = await Promise.all([
      readMigratedValue(CURRENCY_KEY, LEGACY_CURRENCY_KEYS),
      AsyncStorage.getItem(ORIGINAL_PRICES_KEY),
    ]);
    originalPricesOnly = savedOriginal === "1";
    if (saved && CURRENCY_CODES.has(saved)) {
      currentCurrency = saved as CurrencyCode;
    }
  } catch {
    // The default remains available even when storage cannot be read.
  }
  return currentCurrency;
}

export function convertedPriceForDish(dish: Dish): string | null {
  return dish.converted_price ?? dish.price_gbp ?? null;
}

export function displayCurrencyForResult(result: ScanResult): string {
  if (result.display_currency) return result.display_currency;

  // Results created by the pre-currency Worker only contain price_gbp.
  // Keep those scans honestly labelled as GBP, regardless of the user's
  // current preference.
  if (result.dishes.some((dish) => !!dish.price_gbp)) return "GBP";
  return result.currency ?? getCurrency();
}

export function parseMoney(value: string | null | undefined): number {
  if (!value) return 0;
  let numeric = value.replace(/[^0-9,.\-]/g, "");
  if (!numeric) return 0;

  const comma = numeric.lastIndexOf(",");
  const dot = numeric.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    numeric =
      comma > dot
        ? numeric.replace(/\./g, "").replace(",", ".")
        : numeric.replace(/,/g, "");
  } else if (comma >= 0) {
    const decimals = numeric.length - comma - 1;
    numeric = decimals === 2 ? numeric.replace(",", ".") : numeric.replace(/,/g, "");
  }

  const amount = Number.parseFloat(numeric);
  return Number.isFinite(amount) ? amount : 0;
}

export function formatMoney(amount: number, code: string): string {
  const symbol = getCurrencySymbol(code);
  const zeroDecimal = code === "JPY" || code === "KRW";
  const formatted = zeroDecimal ? Math.round(amount).toString() : amount.toFixed(2);
  return symbol ? `${symbol}${formatted}` : `${code} ${formatted}`;
}
