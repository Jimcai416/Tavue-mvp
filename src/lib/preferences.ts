import AsyncStorage from "@react-native-async-storage/async-storage";
import { readMigratedValue } from "./storage";
import { EMPTY_FOOD_PROFILE, normalizeFoodProfile, type FoodProfile } from "./dietary";
export * from "./dietary";

const KEY = "tavue.foodProfile.v1";
const LEGACY_KEYS = ["carte.foodProfile.v1"];

export async function getFoodProfile(): Promise<FoodProfile> {
  try {
    const raw = await readMigratedValue(KEY, LEGACY_KEYS);
    return raw ? normalizeFoodProfile(JSON.parse(raw)) : EMPTY_FOOD_PROFILE;
  } catch {
    return EMPTY_FOOD_PROFILE;
  }
}

export async function saveFoodProfile(profile: FoodProfile): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(normalizeFoodProfile(profile)));
}
