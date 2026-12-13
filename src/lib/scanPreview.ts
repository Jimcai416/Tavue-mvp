import type { CropLocatorLine } from "./compactScanCropPlan";

// Display only. Never create order lines, prices or dietary information from OCR.
export function previewNames(lines: (CropLocatorLine & {confidence?: number})[]) {
  const names = new Set<string>();
  for (const line of lines) {
    if ((line.confidence ?? 0) < 0.65 || typeof line.text !== "string") continue;
    const text = line.text.trim();
    const match = text.match(/^(.{3,64}?)\s*[.·…\s-]*[£€$¥₩]\s*\d+(?:[.,]\d{1,2})?$/u);
    const separatePrice = !match && lines.some(other => other.x >= line.x + line.width - .005
      && other.x - line.x - line.width < .28 && Math.abs(other.y + other.height/2 - line.y - line.height/2) < line.height * .52
      && /^\s*[£€$¥₩]\s*\d+(?:[.,]\d{1,2})?\s*$/.test(other.text));
    const name = (match?.[1] ?? (separatePrice ? text : "")).trim();
    if (name.length >= 3 && name.length <= 64 && /\p{L}/u.test(name) && !/[0-9£€$¥₩@+]/.test(name)) names.add(name);
    if (names.size === 12) break;
  }
  return [...names];
}
