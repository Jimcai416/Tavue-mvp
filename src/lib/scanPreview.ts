import type { CropLocatorLine } from "./compactScanCropPlan";

// Keep bare integers out (often menu indices). Accept decimal prices and
// currency marks on either side, including a separate OCR column.
const amount = /(?:[£€$¥₩]\s*\d{1,6}(?:[.,]\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?\s*[£€$¥₩]|\d{1,3}[.,]\d{2})/u;
const inline = new RegExp('^(.{3,64}?)[.·…\\s-]*' + amount.source + '$', 'u');
const price = new RegExp('^' + amount.source + '$', 'u');

// Display only. Never create order lines, prices or dietary information from OCR.
export function previewNames(lines: (CropLocatorLine & {confidence?: number})[]) {
  // With repeated price separators we can distinguish dish titles from
  // section headings and unpriced ingredient lines even when digits are lost.
  const separated = lines.flatMap(line => {
    if ((line.confidence ?? 0) < .55 || typeof line.text !== "string") return [];
    const hit = line.text.trim().match(/^(.{3,72}?)\s+[~～]\s*(?:[£€$]?\s*\d+(?:[.,]\d{1,2})?)?$/u);
    return hit && /\p{L}/u.test(hit[1]) && !/[@+]|https?:/i.test(hit[1]) ? [hit[1].trim()] : [];
  });
  if (new Set(separated).size >= 2) return [...new Set(separated)].slice(0,12);
  const names = new Set<string>();
  // Bare prices need layout evidence: dot leaders, or at least three
  // distinct rows ending in the same numeric column. Never use these
  // numbers as final prices or to populate the cart.
  const plain = /^(?:(.{3,72}?)(?:\s+|[.·…]{2,}))?(\d{1,3}(?:[.,]\d{1,2})?(?:\s*[/／]\s*\d{1,3}(?:[.,]\d{1,2})?(?:g|ml|oz)?)?)$/iu;
  const column = new Map<typeof lines[number],string>();
  const candidates = lines.filter(l => (l.confidence ?? 0) >= .65 && typeof l.text === "string" &&
    l.x + l.width > .22 && plain.test(l.text.trim()));
  for (const p of candidates) {
    const [, title] = p.text.trim().match(plain)!;
    const aligned = candidates.filter(q => Math.abs(q.x + q.width - p.x - p.width) < .04);
    if (new Set(aligned.map(q => Math.round(q.y * 100))).size < 3) continue;
    if (title) column.set(p,title);
    else {
      const nearest = lines.filter(l => l.x + l.width <= p.x + .005 &&
        Math.abs(l.y + l.height/2 - p.y - p.height/2) < l.height * .65 &&
        typeof l.text === "string" && /\p{L}/u.test(l.text) && (l.confidence ?? 0) >= .65)
        .sort((a,b) => (b.x+b.width)-(a.x+a.width))[0];
      if (nearest) column.set(nearest,nearest.text);
    }
  }
  for (const line of lines) {
    if ((line.confidence ?? 0) < 0.65 || typeof line.text !== "string") continue;
    const text = line.text.trim();
    const match = text.match(inline);
    const separatePrice = !match && lines.some(other => other.x >= line.x + line.width - .005
      && other.x - line.x - line.width < .28 && Math.abs(other.y + other.height/2 - line.y - line.height/2) < line.height * .52
      && (other.confidence ?? 1) >= .65 && typeof other.text === "string" && price.test(other.text.trim()));
    const leader = text.match(/^(.{3,72}?)[.·…]{3,}\s*\d{1,3}(?:\s*[/／]\s*\d{1,3})?$/u);
    const name = (match?.[1] ?? leader?.[1] ?? column.get(line) ?? (separatePrice ? text : ""))
      .replace(/[.·…\s]+$/u, "").trim();
    if (name.length >= 3 && name.length <= 64 && /\p{L}/u.test(name) && !/[0-9£€$¥₩@+]/.test(name)) names.add(name);
    if (names.size === 12) break;
  }
  if (names.size >= 8) return [...names];

  // A faded or distant price column can disappear entirely. Require several
  // distinct rows sharing a left edge and exclude headings and contact text.
  const rows = lines.flatMap(l => {
    if (typeof l.text !== "string" || (l.confidence ?? 0) < .55 || l.height <= 0) return [];
    const text = l.text.trim().replace(/^(?:[A-Z] +)?(?:snacks|starters|primi|mains|steaks|sides|desserts|antipasti)\s+/i, "")
      .replace(/(?:[.·…]{2,}|\s+\d{1,3}(?:[/／]\d{1,3})?\s*$).*$/u, "").trim().replace(/[.,]+$/, "");
    if (text.length < 4 || text.length > 64 || !/\p{L}/u.test(text) || /[0-9@+£€$¥₩©%]|https?|www\.|\b(?:allergies|allergens|service charge|please|telephone|opening hours)\b/iu.test(text) ||
      /^(?:menu|snacks|starters|primi|mains|steaks|sauces|sides|desserts|antipasti|drinks|appetizers|小吃|前菜|主菜|配菜)$/i.test(text)) return [];
    return [{text,x:l.x,y:l.y}];
  });
  const ordered = new Set<string>();
  for (const row of rows) {
    if (new Set(rows.filter(r => Math.abs(r.x-row.x)<.05).map(r=>Math.round(r.y*100))).size >= 4)
      ordered.add(row.text);
  }
  return [...new Set([...ordered,...names])].slice(0,12);
}
