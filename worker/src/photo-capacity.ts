// One shared queue. Keep provider pressure across alarms and object restarts.
export const MAX_PHOTO_SLOTS = 6;
export type PhotoPressure = { pause_until: number; reduced_until: number; slots: number };

export function photoSlots(value: string | undefined): number {
  const slots = Number(value);
  return Number.isInteger(slots) && slots >= 1 && slots <= MAX_PHOTO_SLOTS ? slots : 3;
}

export function availableSlots(max: number, pressure: PhotoPressure | undefined, now: number) {
  if (!pressure || now >= pressure.reduced_until) return max;
  if (now < pressure.pause_until) return 0;
  return Math.min(max, pressure.slots);
}

export function backOffPhotos(max: number, previous: PhotoPressure | undefined, now: number, retryAfter: string | null): PhotoPressure {
  // Concurrent failures for the same burst count as a single reduction.
  const current = availableSlots(max, previous, now);
  const slots = current ? Math.max(1, Math.floor(current / 2)) : previous!.slots;
  const hint = retryAfter?.trim() ?? "";
  const wait = /^\d+$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - now;
  const delay = current && current < max ? 30_000 : 10_000;
  const pause_until = Math.max(previous?.pause_until ?? 0,
    now + Math.max(delay, Number.isFinite(wait) ? Math.min(wait, 86_400_000) : 0));
  return { slots, pause_until, reduced_until: pause_until + 60_000 };
}
