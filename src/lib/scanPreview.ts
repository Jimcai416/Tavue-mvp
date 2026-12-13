import type { CropLocatorLine } from "./compactScanCropPlan";

// Keep bare integers out (often menu indices). Accept decimal prices and
// currency marks on either side, including a separate OCR column.
const amount = /(?:[£€$¥₩]\s*\d{1,6}(?:[.,]\d{1,2})?|\d{1,6}(?:[.,]\d{1,2})?\s*[£€$¥₩]|\d{1,3}[.,]\d{2})/u;
const inline = new RegExp('^(.{3,64}?)[.·…\\s-]*' + amount.source + '$', 'u');
const price = new RegExp('^' + amount.source + '$', 'u');

// Display only. Never create order lines, prices or dietary information from OCR.
export function previewNames(lines: (CropLocatorLine & {confidence?: number})[]) {
  const names = new Set<string>();
  for (const line of lines) {
    if ((line.confidence ?? 0) < 0.65 || typeof line.text !== "string") continue;
    const text = line.text.trim();
    const match = text.match(inline);
    const separatePrice = !match && lines.some(other => other.x >= line.x + line.width - .005
      && other.x - line.x - line.width < .28 && Math.abs(other.y + other.height/2 - line.y - line.height/2) < line.height * .52
      && (other.confidence ?? 1) >= .65 && typeof other.text === "string" && price.test(other.text.trim()));
    const name = (match?.[1] ?? (separatePrice ? text : "")).trim();
    if (name.length >= 3 && name.length <= 64 && /\p{L}/u.test(name) && !/[0-9£€$¥₩@+]/.test(name)) names.add(name);
    if (names.size === 12) break;
  }
  return [...names];
}
