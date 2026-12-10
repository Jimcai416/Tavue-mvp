import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { productionAccountChannel } from "./accountChannel";

const host = "https://review.tavuelabs.com";
const path = "/account/photos";
export const photoRewardsEnabled = (Platform.OS === "ios" || Platform.OS === "android") && productionAccountChannel
  && process.env.EXPO_PUBLIC_TAVUE_PHOTO_REWARDS === "1";

export type SubmittedPhoto = { id: string; lineRef: string; status: "pending" | "approved" | "rejected"; withdrawn: boolean };

function readPhoto(value: unknown): SubmittedPhoto {
  const item = value as Partial<SubmittedPhoto> | null;
  if (!item || typeof item.id !== "string" || typeof item.lineRef !== "string" ||
      (item.status !== "pending" && item.status !== "approved" && item.status !== "rejected") ||
      typeof item.withdrawn !== "boolean") throw Error("invalid_photo_status");
  return item as SubmittedPhoto;
}

async function call(token: string, suffix: string, { method = "GET", body }: { method?: string; body?: string } = {}) {
  if (!photoRewardsEnabled || !token) throw Error("photo_sign_in_required");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const reply = await fetch(host + path + suffix, {
      method, body, signal: controller.signal, redirect: "error",
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    });
    if (!reply.ok) throw Error(reply.status === 409 ? "photo_already_submitted_or_limit" : "photo_request_failed");
    return await reply.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function listSubmittedPhotos(token: string, order: string): Promise<SubmittedPhoto[]> {
  const result = await call(token, "?order=" + encodeURIComponent(order));
  if (!Array.isArray(result?.photos)) throw Error("invalid_photo_status");
  return result.photos.map(readPhoto);
}

export async function submitDishPhoto(token: string, data: { orderRef: string; lineRef: string; dish: string; restaurant: string; localUri: string }) {
  const { localUri, ...details } = data;
  if (!localUri.startsWith("file:")) throw Error("photo_read_failed");
  const imageBase64 = await FileSystem.readAsStringAsync(localUri, { encoding: FileSystem.EncodingType.Base64 });
  if (!imageBase64 || imageBase64.length > Math.ceil(2 * 1024 * 1024 * 4 / 3) + 4) throw Error("photo_too_large");
  return readPhoto(await call(token, "", {
    method: "POST", body: JSON.stringify({ ...details, imageBase64, consented: true }),
  }));
}

export async function withdrawDishPhoto(token: string, id: string) {
  await call(token, "/withdraw?id=" + encodeURIComponent(id), { method: "POST" });
}

export async function eraseAccountDishPhotos(token: string) {
  await call(token, "/erase", { method: "POST" });
}
