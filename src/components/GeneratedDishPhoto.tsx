import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { ImageResizeMode, ImageSourcePropType, StyleProp, ViewStyle } from "react-native";
import type { Dish, PhotoJob } from "../types";
import { fonts } from "../theme";
import { resolveDishPhoto } from "../../shared/dishPhotos";
import { dishPhotoAssets } from "../lib/dishPhotoAssets";
import { frenchIllustrationName, hasFrenchIllustrations, stripDishPrice } from "../lib/laPetitFrance";
import { getPhotoJobStatus, previewImageUrl } from "../lib/photoPreview";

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
  ["soupe a l oignon", require("../../assets/generated-dishes/fr-soupe-oignon.jpg")],
  ["salade douce et amere", require("../../assets/generated-dishes/fr-salade-douce-amere.jpg")],
  ["salade d epinards", require("../../assets/generated-dishes/fr-salade-epinards.jpg")],
  ["salade caesar", require("../../assets/generated-dishes/fr-salade-caesar.jpg")],
  ["moules marinieres ou a la creme avec pommes frites", require("../../assets/generated-dishes/fr-moules-frites.jpg")],
  ["poulet a la provencale", require("../../assets/generated-dishes/fr-poulet-provencale-menu.jpg")],
  ["saint jacques sauce gingembre et citron vert", require("../../assets/generated-dishes/fr-saint-jacques-gingembre-citron-vert.jpg")],
  ["saumon sauce endives", require("../../assets/generated-dishes/fr-saumon-endives.jpg")],
  ["bar au beurre blanc et crabe", require("../../assets/generated-dishes/fr-bar-beurre-blanc-crabe.jpg")],
  ["truite aux amandes", require("../../assets/generated-dishes/fr-truite-amandes.jpg")],
  ["magret de canard sauce cerises", require("../../assets/generated-dishes/fr-magret-canard-cerises.jpg")],
  ["filet de porc sauce normande", require("../../assets/generated-dishes/fr-filet-porc-normande.jpg")],
  ["ris de veau a la reine", require("../../assets/generated-dishes/fr-ris-veau-reine.jpg")],
  ["carre d agneau", require("../../assets/generated-dishes/fr-carre-agneau.jpg")],
  ["filet de boeuf sauce au poivre", require("../../assets/generated-dishes/fr-filet-boeuf-poivre.jpg")],
  ["filet de boeuf aux morilles", require("../../assets/generated-dishes/fr-filet-boeuf-morilles.jpg")],
]);
const GeneratedPhotoContext = createContext<{
  french: boolean;
  previews: ReadonlyMap<Dish, string>;
  pending: number;
}>({ french: false, previews: new Map(), pending: 0 });

export function usePendingDishPhotos() {
  return useContext(GeneratedPhotoContext).pending;
}

export function GeneratedDishPhotoProvider({ dishes, job, children }: React.PropsWithChildren<{
  dishes: Dish[];
  job?: PhotoJob;
}>) {
  const [latest, setLatest] = useState<PhotoJob>();
  const french = useMemo(() => hasFrenchIllustrations(dishes), [dishes]);
  const status = latest && latest.id === job?.id ? latest : job;
  const assets = status?.images;
  const previews = useMemo(() => {
    const urls = new Map<Dish, string>();
    if (assets?.length === dishes.length) {
      dishes.forEach((dish, index) => {
        const url = previewImageUrl(assets[index]);
        if (url) urls.set(dish, url);
      });
    }
    return urls;
  }, [assets, dishes]);

  useEffect(() => {
    if (!job?.pending) return;
    const { id } = job;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    let delay = 1_500;
    let previousPending = job.pending;
    async function poll() {
      try {
        const status = await getPhotoJobStatus(id, controller.signal);
        if (!status || controller.signal.aborted) return;
        setLatest({ id, ...status });
        if (!status.pending) return;
        failures = 0;
        delay = status.pending === previousPending ? Math.min(delay + 500, 5_000) : 1_500;
        previousPending = status.pending;
      } catch {
        failures += 1;
        delay = Math.min(1_500 * 2 ** failures, 20_000);
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, delay);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [job]);

  return <GeneratedPhotoContext.Provider value={{ french, previews, pending: status?.pending ?? 0 }}>
    {children}
  </GeneratedPhotoContext.Provider>;
}

export function useDishImage(dish: Dish | null) {
  const { french, previews } = useContext(GeneratedPhotoContext);
  const [failedApprovedId, setFailedApprovedId] = useState<string>();
  const [failedGenerated, setFailedGenerated] = useState<ImageSourcePropType | string>();
  if (!dish) return null;
  const name = frenchIllustrationName(dish);
  if (french && name === "soupe du jour") return null;

  const approved = resolveDishPhoto({ ...dish, original_name: stripDishPrice(dish.original_name) });
  const generatedSource = french ? photos.get(name) : undefined;

  if (approved && failedApprovedId !== approved.id && dishPhotoAssets[approved.id]) {
    return { source: dishPhotoAssets[approved.id], generated: false, attribution: approved,
      onError: () => setFailedApprovedId(approved.id) };
  }
  if (generatedSource && failedGenerated !== generatedSource) {
    return { source: generatedSource, generated: true, attribution: null,
      onError: () => setFailedGenerated(generatedSource) };
  }
  const uri = previews.get(dish);
  if (uri && failedGenerated !== uri) {
    return { source: { uri }, generated: true, attribution: null, onError: () => setFailedGenerated(uri) };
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
