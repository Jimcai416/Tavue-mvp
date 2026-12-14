import { isolatedAccountChannel } from "./accountChannel";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import { planCompactScanCrops, type CropLocatorLine } from "./compactScanCropPlan";

export type CompactScanLocalPage = { uri: string; width: number; height: number };
export type CompactScanCropAttachment = { pageIndex: number; mediaType: "image/jpeg"; base64: string };
type VisionBridge = {
  readPreviewText?(uri: string): Promise<CropLocatorLine[] | null>;
  recognizeMenuText(uris: string[]): Promise<CropLocatorLine[][] | null>;
};

export const compactScanEnabled = isolatedAccountChannel
  && process.env.EXPO_PUBLIC_TAVUE_COMPACT_SCAN === "1";

// Share Vision work between the early preview and the crop planner for this page only.
const reads = new WeakMap<CompactScanLocalPage, Promise<CropLocatorLine[]>>();
export function readPreviewPage(page: CompactScanLocalPage) {
  const existing = reads.get(page);
  if (existing) return existing;
  const read = Promise.resolve().then(async () => {
    if (Platform.OS !== "ios" || !page.uri.startsWith("file://")) return [];
    const module = requireOptionalNativeModule<VisionBridge>("TavueMenuOCR");
    const lines = await module?.recognizeMenuText([page.uri]);
    return Array.isArray(lines?.[0]) ? lines[0] : [];
  }).catch(() => []);
  reads.set(page, read);
  return read;
}

// This second pass runs only when there is no preview. It cannot hold
// the upload or change the verification crops.
export async function accuratePreview(page: CompactScanLocalPage) {
  try {
    if (Platform.OS !== "ios" || !page.uri.startsWith("file://")) return [];
    return await requireOptionalNativeModule<VisionBridge>("TavueMenuOCR")?.readPreviewText?.(page.uri) ?? [];
  } catch { return []; }
}

async function createCrops(page: CompactScanLocalPage, signal?: AbortSignal) {
  if (signal?.aborted) return [];
  const lines = await readPreviewPage(page);
  if (!lines.length || signal?.aborted) return [];
  const rects = planCompactScanCrops(lines);
  const attachments: CompactScanCropAttachment[] = await Promise.all(rects.map(async (r) => {
    const originX = Math.floor(r.x * page.width), originY = Math.floor(r.y * page.height);
    const width = Math.min(page.width-originX, Math.ceil(r.width * page.width));
    const height = Math.min(page.height-originY, Math.ceil(r.height * page.height));
    const destWidth = Math.round(Math.min(2 * width, 1080));
    const out = await ImageManipulator.manipulateAsync(page.uri, [
      { crop: { originX, originY, width, height } },
      { resize: { width: destWidth } },
    ], { compress: .91, base64: true, format: ImageManipulator.SaveFormat.JPEG });
    if (out.uri !== page.uri) void FileSystem.deleteAsync(out.uri, { idempotent: true }).catch(() => {});
    return { pageIndex: 0, mediaType: "image/jpeg", base64: out.base64 ?? "" };
  }));
  if (attachments.some(a => !a.base64 || a.base64.length > 400_000)
    || attachments.reduce((total,a) => total+a.base64.length,0) > 1_100_000 || signal?.aborted) return [];
  return attachments;
}

// Start optional crops during local review, sharing only this page object.
// The upload still has its own timeout and cancellation.
const prepared = new WeakMap<CompactScanLocalPage, Promise<CompactScanCropAttachment[]>>();
export function warmDetailCrops(page: CompactScanLocalPage) {
  if (!compactScanEnabled || Platform.OS !== "ios" || prepared.has(page) ||
      !page.uri.startsWith("file://") || Math.min(page.width,page.height)<320 || Math.max(page.width,page.height)>1900) return;
  prepared.set(page, createCrops(page).catch(() => []));
}

export async function compactScanCrops(pages: CompactScanLocalPage[] | undefined, signal?: AbortSignal) {
  // Start with the measured case: one normalized photo on an iPhone. Other
  // inputs keep the established full-image scanner and never wait for crops.
  if (!compactScanEnabled || Platform.OS !== "ios" || pages?.length !== 1 || signal?.aborted) return [];
  const page = pages[0];
  if (!page.uri.startsWith("file://") || !Number.isInteger(page.width) || !Number.isInteger(page.height)
      || page.width < 320 || page.height < 320 || Math.max(page.width,page.height) > 1900) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      prepared.get(page) ?? createCrops(page,signal).catch((): CompactScanCropAttachment[] => []),
      new Promise<CompactScanCropAttachment[]>(resolve => { timer = setTimeout(() => resolve([]), 1700); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
