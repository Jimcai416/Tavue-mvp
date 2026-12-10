import type { DishPhotoState, PhotoJobStatus } from "../types";
import { getClientId } from "./identity";

export const photoPreviewOrigin = process.env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW;
export const PHOTO_PROCESSING_CONSENT_KEY = "tavue.aiProcessingConsent.gemini.v1";
const itemStates = new Set<DishPhotoState>(["queued", "running", "ready", "failed", "limit", "not_requested"]);
const assetId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export function previewImageUrl(asset: string | null | undefined) {
  return photoPreviewOrigin && asset && assetId.test(asset)
    ? `${photoPreviewOrigin}/dish-photos/${asset}`
    : undefined;
}

export async function getPhotoJobStatus(id: string, signal: AbortSignal): Promise<PhotoJobStatus | null> {
  if (!photoPreviewOrigin || !/^[a-f0-9]{64}$/.test(id)) return null;
  const response = await fetch(`${photoPreviewOrigin}/photo-jobs/${id}`, { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not refresh dish photos");
  const data = (await response.json()) as PhotoJobStatus;
  if (!Array.isArray(data.images) || !Number.isInteger(data.pending)) throw new Error("Invalid dish photo status");
  if (data.states !== undefined && (!Array.isArray(data.states)
    || data.states.length !== data.images.length || !data.states.every(value => itemStates.has(value)))) {
    delete data.states;
  }
  return data;
}

export async function prioritizeDishPhoto(id: string, index: number): Promise<void> {
  if (!photoPreviewOrigin || !/^[a-f0-9]{64}$/.test(id) || !Number.isInteger(index) || index < 0 || index >= 160) return;
  const clientId = await getClientId();
  await fetch(`${photoPreviewOrigin}/photo-jobs/${id}/priority/${index}`, {
    method: "POST",
    headers: { "x-tavue-client": clientId },
  });
}
