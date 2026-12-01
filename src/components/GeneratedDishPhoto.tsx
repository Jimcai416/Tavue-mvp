import React, { createContext, useContext, useMemo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { ImageSourcePropType, StyleProp, ViewStyle } from "react-native";
import type { Dish } from "../types";
import { fonts } from "../theme";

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

function dishName(dish: Dish): string {
  return dish.original_name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function GeneratedDishPhotoProvider({ dishes, children }: React.PropsWithChildren<{ dishes: Dish[] }>) {
  const enabled = useMemo(() => {
    const names = new Set(dishes.map(dishName));
    return menuSignatures.filter(name => names.has(name)).length >= 3;
  }, [dishes]);
  return <GeneratedPhotoContext.Provider value={enabled}>{children}</GeneratedPhotoContext.Provider>;
}

export function useGeneratedDishPhoto(dish: Dish | null): ImageSourcePropType | undefined {
  const enabled = useContext(GeneratedPhotoContext);
  return enabled && dish && !dish.image_url ? photos.get(dishName(dish)) : undefined;
}

export default function GeneratedDishPhoto({ source, style }: {
  source: ImageSourcePropType;
  style: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.frame, style]}>
      <Image source={source} style={styles.image} resizeMode="cover"
        accessibilityLabel="AI-generated dish illustration by Gemini" />
      <Text style={styles.badge} accessible={false}>AI</Text>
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
