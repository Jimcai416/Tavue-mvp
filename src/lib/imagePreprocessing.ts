import * as ImageManipulator from "expo-image-manipulator";
import type { ImagePickerAsset } from "expo-image-picker";

const MAX_SCAN_EDGE = 1800;

export type PreparedMenuImage = {
  base64: string;
  mediaType: "image/jpeg";
  previewUri: string;
  width: number;
  height: number;
};

function resizeAction(width: number, height: number) {
  const longestEdge = Math.max(width, height);
  if (longestEdge <= MAX_SCAN_EDGE) return [];
  const scale = MAX_SCAN_EDGE / longestEdge;
  return [{ resize: { width: Math.round(width * scale), height: Math.round(height * scale) } }];
}

/** Normalise the whole menu before upload, preserving tall menus. */
export async function prepareMenuImage(
  asset: ImagePickerAsset
): Promise<PreparedMenuImage> {
  const width = Math.max(1, asset.width || 1);
  const height = Math.max(1, asset.height || 1);
  const normalised = await ImageManipulator.manipulateAsync(
    asset.uri,
    resizeAction(width, height),
    {
      base64: true,
      compress: 0.82,
      format: ImageManipulator.SaveFormat.JPEG,
    }
  );

  if (!normalised.base64) {
    throw new Error("This photo could not be prepared. Try taking it again.");
  }

  return {
    base64: normalised.base64,
    mediaType: "image/jpeg",
    previewUri: normalised.uri,
    width: normalised.width,
    height: normalised.height,
  };
}
