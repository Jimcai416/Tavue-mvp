type SheetDrag = { dx: number; dy: number; vy: number; numberActiveTouches: number };

export function shouldCaptureSheetDrag({ dx, dy, numberActiveTouches }: SheetDrag): boolean {
  return numberActiveTouches === 1 && dy > 6 && dy > Math.abs(dx) * 1.25;
}

export function sheetDragOffset(dy: number): number {
  // Track downward motion directly; absorb upward motion without moving the sheet.
  return Math.max(0, dy);
}

export function shouldDismissSheetDrag({ dx, dy, vy }: SheetDrag, sheetHeight: number): boolean {
  if (dy <= Math.abs(dx) * 1.1) return false;
  const threshold = Math.min(104, Math.max(66, sheetHeight * 0.23));
  return (dy >= threshold && vy > -0.25) || (dy >= 24 && vy >= 0.65);
}

// A native iOS ScrollView dampens overscroll, so don't reuse the raw grip
// travel threshold. The gesture must begin at top to distinguish it from
// quickly scrolling a long dish back to its heading.
export function sheetOverscrollOffset(startY: number | null, currentY: number): number {
  if (startY === null || !Number.isFinite(startY) || !Number.isFinite(currentY) || Math.abs(startY) > 2) return 0;
  // UIKit already dampens this distance. Add only a fraction to the card so
  // the scroll contents' own bounce doesn't combine with a full second drag.
  return Math.max(0, -currentY) * 0.8;
}

export function shouldDismissSheetOverscroll(startY: number | null, endY: number): boolean {
  return sheetOverscrollOffset(startY, endY) >= 42 * 0.8;
}
