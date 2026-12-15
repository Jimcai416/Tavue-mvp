import React, { createContext, useContext, useCallback, useEffect, useMemo, useState } from "react";
import { watchPhotos, downloadDelays, initialPhotoJob } from "../lib/photoRefresh";
import { AppState, Image, StyleSheet, Text, View } from "react-native";
import type { ImageProps, ImageResizeMode, ImageSourcePropType, StyleProp, ViewStyle } from "react-native";
import type { Dish, DishPhotoState, PhotoJob } from "../types";
import { fonts } from "../theme";
import { resolveDishPhoto } from "../../shared/dishPhotos";
import { dishPhotoAssets } from "../lib/dishPhotoAssets";
import { frenchIllustrationName, hasFrenchIllustrations, stripDishPrice } from "../lib/laPetitFrance";
import { getPhotoJobStatus, previewImageUrl, prioritizeDishPhoto } from "../lib/photoPreview";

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
type DisplayPhotoState = DishPhotoState | "unavailable" | "waiting";

const GeneratedPhotoContext = createContext<{
  french: boolean;
  previews: ReadonlyMap<Dish, string>;
  pending: number;
  status?: PhotoJob;
  states: ReadonlyMap<Dish, DisplayPhotoState>;
  prioritize: (dish: Dish) => void;
}>({ french: false, previews: new Map(), states: new Map(), pending: 0, prioritize: () => {} });

export function useDishPhotoJob() {
  return useContext(GeneratedPhotoContext).status;
}

export function usePendingDishPhotos() {
  return useContext(GeneratedPhotoContext).pending;
}

export function useDishPhotoState(dish: Dish) {
  return useContext(GeneratedPhotoContext).states.get(dish);
}

export function usePrioritizeDishPhoto() {
  return useContext(GeneratedPhotoContext).prioritize;
}

// Reopen a menu without waiting for the next status poll. Only job-scoped
// asset identifiers are kept here, never a fuzzy match across dish names.
const recentJobs = new Map<string, PhotoJob>();
function remember(job: PhotoJob) {
  recentJobs.delete(job.id);
  recentJobs.set(job.id, job);
  if (recentJobs.size > 24) recentJobs.delete(recentJobs.keys().next().value!);
}

export function GeneratedDishPhotoProvider({ dishes, job, children }: React.PropsWithChildren<{
  dishes: Dish[];
  job?: PhotoJob;
}>) {
  const [latest, setLatest] = useState<PhotoJob>();
  const french = useMemo(() => hasFrenchIllustrations(dishes), [dishes]);
  const status = latest && latest.id === job?.id ? latest : job ? initialPhotoJob(job, recentJobs.get(job.id)) : undefined;
  const assets = status?.images;
  const states = useMemo(() => {
    const result = new Map<Dish, DisplayPhotoState>();
    const values = status?.states;
    if (values?.length === dishes.length) {
      dishes.forEach((dish, index) => result.set(dish, values[index]));
    } else if (status && status.images.length === dishes.length) {
      // The established photo queue exposes only aggregate counts. Once it
      // settles, a blank slot has no image; don't guess a per-dish failure reason.
      dishes.forEach((dish, index) => {
        if (status.images[index]) result.set(dish, "ready");
        else if (status.pending) result.set(dish, "waiting");
        else if (status.unavailable > 0) result.set(dish, "unavailable");
      });
    }
    return result;
  }, [dishes, status]);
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
    if (!job) return;
    const cached = recentJobs.get(job.id);
    const initial = initialPhotoJob(job, cached);
    setLatest(initial);
    const watcher = watchPhotos(initial, dishes.length, getPhotoJobStatus, snapshot => {
      remember(snapshot);
      setLatest(snapshot);
    });
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") watcher.resume();
    });
    return () => {
      subscription.remove();
      watcher.stop();
    };
  }, [job, dishes.length]);

  const prioritize = useCallback((dish: Dish) => {
    if (!status?.pending || !status.states || previews.has(dish)) return;
    const index = dishes.indexOf(dish);
    if (index >= 0) void prioritizeDishPhoto(status.id, index).catch(() => {});
  }, [status, previews, dishes]);

  return <GeneratedPhotoContext.Provider value={{ french, previews, states, status, pending: status?.pending ?? 0, prioritize }}>
    {children}
  </GeneratedPhotoContext.Provider>;
}

export function useDishImage(dish: Dish | null) {
  const { french, previews } = useContext(GeneratedPhotoContext);
  const [failedApprovedId, setFailedApprovedId] = useState<string>();
  const [failedGenerated, setFailedGenerated] = useState<ImageSourcePropType | string>();
  const remote = dish ? previews.get(dish) : undefined;
  useEffect(() => {
    if (!remote || failedGenerated !== remote) return;
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") setFailedGenerated(undefined);
    });
    return () => subscription.remove();
  }, [remote, failedGenerated]);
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
  const uri = remote;
  if (uri && failedGenerated !== uri) {
    return { source: { uri }, generated: true, attribution: null, onError: () => setFailedGenerated(uri) };
  }
  return null;
}

export default function DishPhoto({ source, generated, style, resizeMode = "cover", onError, onLoad }: {
  source: ImageSourcePropType;
  generated: boolean;
  style: StyleProp<ViewStyle>;
  resizeMode?: ImageResizeMode;
  onError: () => void;
  onLoad?: ImageProps["onLoad"];
}) {
  const uri = typeof source === "object" && "uri" in source ? source.uri : undefined;
  return <RetryImage key={uri || String(source)} {...{source, generated, style, resizeMode, onError, onLoad}} />;
}

function RetryImage({source, generated, style, resizeMode, onError, onLoad}: React.ComponentProps<typeof DishPhoto>) {
  const [attempt, setAttempt] = useState(0);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  function clearRetry() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  useEffect(() => clearRetry, []);
  function failed() {
    if (timer.current !== null) return;
    if (typeof source === "number" || attempt >= downloadDelays.length) { onError(); return; }
    timer.current = setTimeout(() => {
      timer.current = null;
      setAttempt(n => n + 1);
    }, downloadDelays[attempt]);
  }
  return (
    <View style={[styles.frame, style]}>
      <Image key={attempt} source={attempt && typeof source === "object" && "uri" in source
        ? { ...source, cache: "reload" } : source} style={styles.image} resizeMode={resizeMode} onError={failed}
        onLoad={event => { clearRetry(); onLoad?.(event); }}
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
