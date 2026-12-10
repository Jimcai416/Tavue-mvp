const syncableDiets = ["none", "pescatarian", "vegetarian", "vegan", "flexitarian", "lacto", "ovo"] as const;
export type SyncableDiet = typeof syncableDiets[number];
export type AccountPreferenceData = { diet: SyncableDiet; prefer_spicy: boolean };
const allowed = new Set<string>(syncableDiets);

export function accountPreferenceData(local: { diet: string; preferSpicy: boolean }): AccountPreferenceData {
  return {
    diet: allowed.has(local.diet) ? local.diet as SyncableDiet : "none",
    prefer_spicy: local.preferSpicy === true,
  };
}

export function withAccountPreferences<T extends { diet: string; preferSpicy: boolean }>(
  local: T, remote: unknown,
): T {
  if (!remote || typeof remote !== "object") return local;
  const data = remote as Record<string, unknown>;
  if (typeof data.diet !== "string" || !allowed.has(data.diet) || typeof data.prefer_spicy !== "boolean") return local;
  return { ...local, diet: data.diet, preferSpicy: data.prefer_spicy };
}
