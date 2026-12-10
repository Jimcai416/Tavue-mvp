import type { DishPhotoState, PhotoJobSource, PhotoJobStatus } from "../types";
import { getClientId } from "./identity";

export const photoPreviewOrigin = process.env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW;
export const LEGACY_PHOTO_PREVIEW = "https://tavue-gemini-preview.jimcai416.workers.dev";

export function photoJobSourceForScan(origin: string | undefined): PhotoJobSource | undefined {
  if (origin === LEGACY_PHOTO_PREVIEW) return "legacy";
  if (photoPreviewOrigin && origin === photoPreviewOrigin) return "configured";
  return undefined;
}

function photoOriginForJob(source?: PhotoJobSource): string | undefined {
  if (!photoPreviewOrigin) return undefined;
  return source === "legacy" ? LEGACY_PHOTO_PREVIEW : photoPreviewOrigin;
}
export const PHOTO_PROCESSING_CONSENT_KEY = "tavue.aiProcessingConsent.gemini.v1";
const itemStates = new Set<DishPhotoState>(["queued", "running", "ready", "failed", "limit", "not_requested"]);
const assetId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export function previewImageUrl(asset: string | null | undefined, source?: PhotoJobSource) {
  const origin = photoOriginForJob(source);
  return origin && asset && assetId.test(asset)
    ? `${origin}/dish-photos/${asset}`
    : undefined;
}

export async function getPhotoJobStatus(id: string, signal: AbortSignal, source?: PhotoJobSource): Promise<PhotoJobStatus | null> {
  const origin = photoOriginForJob(source);
  if (!origin || !/^[a-f0-9]{64}$/.test(id)) return null;
  const response = await fetch(`${origin}/photo-jobs/${id}`, { signal });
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

export async function prioritizeDishPhoto(id: string, index: number, source?: PhotoJobSource): Promise<void> {
  const origin = photoOriginForJob(source);
  if (!origin || !/^[a-f0-9]{64}$/.test(id) || !Number.isInteger(index) || index < 0 || index >= 160) return;
  const clientId = await getClientId();
  await fetch(`${origin}/photo-jobs/${id}/priority/${index}`, {
    method: "POST",
    headers: { "x-tavue-client": clientId },
  });
}
