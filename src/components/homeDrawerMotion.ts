
export type DrawerAxis = "wait" | "reject" | "claim";
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));

export function homeDrawerWidth(windowWidth: number) {
  return Math.min(360, Math.max(1, windowWidth * 0.84));
}

export function decideDrawerAxis(dx: number, dy: number, wasOpen: boolean): DrawerAxis {
  const travel = wasOpen ? -dx : dx;
  if (travel < -8 || (Math.abs(dy) >= 9 && Math.abs(dy) >= Math.max(0, travel))) return "reject";
  return travel >= 12 && travel >= Math.abs(dy) * 1.5 ? "claim" : "wait";
}

export function dragDrawerProgress(from: number, dx: number, width: number) {
  return clamp(from + dx / Math.max(1, width), 0, 1);
}

export function settleDrawer(progress: number, vx: number, dx: number, wasOpen: boolean) {
  if (Math.abs(vx) >= 0.5 && Math.abs(dx) >= 22) return vx > 0;
  return wasOpen ? progress > 0.65 : progress >= 0.35;
}

export function drawerSnapMs(progress: number, opening: boolean, reduced: boolean) {
  const remainder = Math.abs(Number(opening) - progress);
  if (reduced || remainder < 0.005) return 0;
  return Math.round(clamp(remainder * (opening ? 285 : 220), 92, 285));
}
