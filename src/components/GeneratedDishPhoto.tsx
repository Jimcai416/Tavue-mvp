import React, { createContext, useContext, useMemo, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { ImageResizeMode, ImageSourcePropType, StyleProp, ViewStyle } from "react-native";
import type { Dish } from "../types";
import { fonts } from "../theme";
import { resolveDishPhoto } from "../../shared/dishPhotos";
import { dishPhotoAssets } from "../lib/dishPhotoAssets";

const photos = new Map<string, ImageSourcePropType>([
  ["pate maison", require("../../assets/generated-dishes/fr-pate-maison.jpg")],
  ["crepe au fromage de chevre", require("../../assets/generated-dishes/fr-crepe-chevre.jpg")],
  ["crepe au fromage de brie", require("../../assets/generated-dishes/fr-crepe-brie.jpg")],
  ["crevettes sauce boursin", require("../../assets/generated-dishes/fr-crevettes-boursin.jpg")],
  ["champignon portabella au quatre fromages", require("../../assets/generated-dishes/fr-portabella-quatre-fromages.jpg")],
  ["moules marinieres ou a la creme", require("../../assets/generated-dishes/fr-moules-marinieres.jpg")],
  ["escargots bourguignon", require("../../assets/generated-dishes/fr-escargots-bourguignon.jpg")],
  ["saumon fume", require("../../assets/generated-dishes/fr-saumon-fume.jpg")],
  ["bruschetta de flageolets", require("../../assets/generated-dishes/fr-bruschetta-flageolets.jpg")],
  ["poulet au porto", require("../../assets/generated-dishes/fr-poulet-au-porto.jpg")],
]);
const menuSignatures = [
  "crepe au fromage de chevre",
  "crepe au fromage de brie",
  "crevettes sauce boursin",
  "champignon portabella au quatre fromages",
  "bruschetta de flageolets",
];
const GeneratedPhotoContext = createContext(false);

function stripPrice(name: string): string {
  return name.replace(/(?:\s*[,·:–—-]\s*|\s+)(?:[$€£]\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*(?:USD|CAD|GBP|EUR))\s*$/iu, "");
}

function dishName(dish: Dish): string {
  return stripPrice(dish.original_name)
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function GeneratedDishPhotoProvider({ dishes, children }: React.PropsWithChildren<{ dishes: Dish[] }>) {
  const enabled = useMemo(() => {
    const names = new Set(dishes.map(dishName));
    return menuSignatures.filter(name => names.has(name)).length >= 3;
  }, [dishes]);
  return <GeneratedPhotoContext.Provider value={enabled}>{children}</GeneratedPhotoContext.Provider>;
}

export function useDishImage(dish: Dish | null) {
  const enabled = useContext(GeneratedPhotoContext);
  const [failedApprovedId, setFailedApprovedId] = useState<string>();
  const [failedGenerated, setFailedGenerated] = useState<ImageSourcePropType>();
  const approved = dish && resolveDishPhoto({ ...dish, original_name: stripPrice(dish.original_name) });
  const generatedSource = enabled && dish ? photos.get(dishName(dish)) : undefined;

  if (approved && failedApprovedId !== approved.id && dishPhotoAssets[approved.id]) {
    return { source: dishPhotoAssets[approved.id], generated: false, attribution: approved,
      onError: () => setFailedApprovedId(approved.id) };
  }
  if (generatedSource && failedGenerated !== generatedSource) {
    return { source: generatedSource, generated: true, attribution: null,
      onError: () => setFailedGenerated(generatedSource) };
  }
  return null;
}

export default function DishPhoto({ source, generated, style, resizeMode = "cover", onError }: {
  source: ImageSourcePropType;
  generated: boolean;
  style: StyleProp<ViewStyle>;
  resizeMode?: ImageResizeMode;
  onError: () => void;
}) {
  return (
    <View style={[styles.frame, style]}>
      <Image source={source} style={styles.image} resizeMode={resizeMode} onError={onError}
        accessibilityLabel={generated ? "AI-generated dish illustration by Gemini" : undefined} />
      {generated && <Text style={styles.badge} accessible={false}>AI</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: "hidden" },
  image: { width: "100%", height: "100%" },
  badge: {
    position: "absolute",
    right: 4,
    bottom: 4,
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
    backgroundColor: "rgba(20,16,12,0.76)",
    color: "#fff",
    fontFamily: fonts.bodySemibold,
    fontSize: 9,
    lineHeight: 13,
    includeFontPadding: false,
  },
});
