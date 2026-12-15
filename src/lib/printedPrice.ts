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
    numeric = (decimals === 1 || decimals === 2) ? numeric.replace(",", ".") : numeric.replace(/,/g, "");
  }

  const amount = Number.parseFloat(numeric);
  return Number.isFinite(amount) ? amount : 0;
}

// Display only. Preserve the source price for ordering and currency conversion.
export function formatPrintedPrice(value: string | null | undefined, code: string, symbol: string, label = "Price"): string {
  const raw = value?.trim() ?? "";
  if (!raw) return "";
  if (!/^[A-Z]{3}$/.test(code) || !symbol) {
    if (/\p{Sc}|\b[A-Z]{3}\b/u.test(raw)) return raw;
    return label + " " + raw.replace(/\s*[/／]\s*/g, " / ");
  }
  const prefix = symbol + (/^[A-Z]{3}$/.test(symbol) || code === "AED" ? " " : "");
  function amount(text: string) {
    const n = text.startsWith(symbol) ? text.slice(symbol.length).trim() : text;
    if (!/^\d+(?:[.,]\d+)*$/.test(n)) return null;
    return prefix + (code === "GBP" && /^\d+[.,]\d$/.test(n) ? n + "0" : n);
  }
  const parts = raw.split(/\s*[/／]\s*/);
  if (parts.length === 2 && /^\d*(?:kg|g|mg|ml|cl|l|oz|lb|pcs?)$/i.test(parts[1])) {
    const price = amount(parts[0]);
    return price ? price + " / " + parts[1] : raw;
  }
  const prices = parts.map(amount);
  if (prices.every(Boolean)) return prices.join(" / ");

  // Only recognize explicit quantity labels. Keep ambiguous prose intact.
  if (parts.length > 1) {
    const tiers = parts.map(part => {
      const pair = part.match(/^((?:one|two|three|four|five|six|eight|ten|twelve|half dozen|dozen|\d+)(?:\s+(?:pcs?|pieces?))?)\s+(.+)$/i);
      const price = pair && amount(pair[2]);
      return pair && price ? pair[1] + " " + price : null;
    });
    return tiers.every(Boolean) ? tiers.join(" / ") : raw;
  }
  const suffix = raw.match(/^(\d+(?:[.,]\d{1,2})?)(\s+(?:for\s+\d+|per\s+[a-z]+|each))$/i);
  if (suffix) return amount(suffix[1]) + suffix[2];
  return raw.replace(/^(each\s+|[+]\s*)(\d+(?:[.,]\d+)?)$/i, (_, lead, n) => lead + amount(n));
}
