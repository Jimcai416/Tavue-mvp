type HorizontalDrag = { dx: number; dy: number; vx: number; numberActiveTouches?: number };

export function canSwipeHistoryRow(startX: number, gesture: HorizontalDrag) {
  const { dx, dy, numberActiveTouches } = gesture;
  if ((numberActiveTouches ?? 1) !== 1 || Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.45) return false;
  return dx < 0 || startX < -2;
}
export function historyRowPosition(startX: number, dx: number, width: number) {
  return Math.max(-width, Math.min(0, startX + dx));
}
export function historyRowSnap(startX: number, gesture: HorizontalDrag, width: number) {
  const position = historyRowPosition(startX, gesture.dx, width);
  const projected = position + Math.min(2.4, Math.max(-2.4, gesture.vx)) * 20;
  return projected <= -width * 0.45 ? -width : 0;
}
