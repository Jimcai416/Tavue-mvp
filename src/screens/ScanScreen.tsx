import { orderableDishes } from "../../shared/bilingualMenu.mjs";
import { menuPrice } from "../lib/currency";
import Paper from "../components/Paper";
import type { PagePreview } from "../lib/scanStream";
import { scanDiagnostics } from "../lib/api";
import { combinePreview, likelyEnglish, previewTitle, quickLabels } from "../lib/earlyMenu";
import { previewEnglishNames } from "../lib/installedMenuTranslation";
import { accuratePreview, warmDetailCrops, readPreviewPage } from "../lib/compactScanCrops";
import { previewNames } from "../lib/scanPreview";
import MuffinPage from "../components/MuffinPage";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Easing,
  FlatList,
  Image,
  Linking, Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { completedScans, dismissRecovery, type Recovery, ScanError, onScanRecovered, scanMenuPages, type ScanProgressPhase } from "../lib/api";
import { prepareMenuImage } from "../lib/imagePreprocessing";
import { useFastScanAllowance } from "../lib/fastScanAllowance";
import { useReducedMotion } from "../lib/useReducedMotion";
import { track } from "../lib/analytics";
import { captureOperationalError } from "../lib/monitoring";
import { ensureAiProcessingConsent, privacyPolicyUrl } from "../lib/privacy";
import { photoPreviewOrigin } from "../lib/photoPreview";
import { createSavedScan, describeWhen, getHistory, persistSavedScan, type SavedScan } from "../lib/history";
import {
  getLanguage,
  getLanguageLabel,
  getUiLanguage,
  LANGUAGES,
  setLanguage,
  useT,
} from "../lib/i18n";
import {
  CURRENCIES,
  CurrencyCode,
  getCurrency,
  initCurrency,
  setCurrency,
} from "../lib/currency";
import { SIDE_NAVIGATION_WIDTH, useAdaptiveLayout } from "../components/AdaptiveLayout";
import MenuPageReview, { type ReviewAction } from "../components/MenuPageReview";
import HomeDrawer from "../components/HomeDrawer";
import { homeDrawerWidth } from "../components/homeDrawerMotion";
import { useHomeDrawerMotion } from "../components/useHomeDrawerMotion";
import type { HomeDrawerAction } from "../components/homeDrawerAction";
import { NativeStatusTop } from "../components/nativeStatusInsets";
import FeedbackSheet from "../components/FeedbackSheet";
import FoodProfileSheet from "../components/FoodProfileSheet";
import { TAB_BAR_CONTENT_INSET } from "../components/BottomTabBar";
import GlassSurface, { EdgeGlass, scrollGlassOpacity } from "../components/GlassSurface";
import { ScanResult } from "../types";
import { fonts, radius, rootTabTitle, shadow, space, type ThemeColors } from "../theme";
import { appearanceModes, useAppearance, useThemeStyles, useColors } from "../appearance";
import { useTabBarMinimizeOnScroll } from "../lib/tabBarScroll";
import { EMPTY_FOOD_PROFILE, getFoodProfile, hasFoodProfile, type FoodProfile } from "../lib/preferences";
import { dietaryLabel } from "../lib/dietaryLabels";
import { dismissHomeDietaryHint, homeDietaryCopy, wasHomeDietaryHintDismissed } from "../lib/homeDietaryHint";

const STAMP_CODES: Record<string, string> = {
  Italian: "IT",
  French: "FR",
  Japanese: "JP",
  Korean: "KR",
  Spanish: "ES",
  Thai: "TH",
  Chinese: "CN",
  Cantonese: "HK",
  Greek: "GR",
  Turkish: "TR",
  Vietnamese: "VN",
  Indian: "IN",
  Mexican: "MX",
  Portuguese: "PT",
  German: "DE",
};

const DEFAULT_RECENT_COUNT = 6;
const HOME_HEADER_HEIGHT = 62;

function stampFor(cuisine: string): string {
  const hit = Object.keys(STAMP_CODES).find((key) =>
    (cuisine || "").toLowerCase().includes(key.toLowerCase())
  );
  return hit ? STAMP_CODES[hit] : (cuisine || "MN").slice(0, 2).toUpperCase();
}

function Barcode() {
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const widths = [2, 4, 2, 6, 2, 3, 5, 2, 4, 2, 6, 3];
  return (
    <View style={styles.barcode}>
      {widths.map((width, index) => (
        <View key={index} style={{ width, height: 22, backgroundColor: colors.accent }} />
      ))}
    </View>
  );
}

function ReceiptTear() {
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const teeth = Math.max(1, Math.round(width / 9));
  return (
    <View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={styles.tearEdge}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {width > 0 && Array.from({ length: teeth }, (_, index) => (
        <View
          key={index}
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: width / teeth / 2,
            borderRightWidth: width / teeth / 2,
            borderBottomWidth: [3, 4, 3.5, 5, 3.5, 4.5][index % 6],
            borderLeftColor: "transparent",
            borderRightColor: "transparent",
            borderBottomColor: colors.background,
          }}
        />
      ))}
    </View>
  );
}

function HomeActionIcon({ album }: { album?: boolean }) {
  const styles = useThemeStyles(createStyles);
  return album ? (
    <View accessible={false} style={styles.albumGlyph}>
      <View style={styles.albumGlyphSun} />
      <View style={styles.albumGlyphPeak} />
      <View style={styles.albumGlyphPeakSmall} />
    </View>
  ) : (
    <View accessible={false} style={styles.cameraGlyph}>
      <View style={styles.cameraGlyphTab} />
      <View style={styles.cameraGlyphLens} />
    </View>
  );
}

// A warm tab switch must not replay the cold-start boarding pass entrance.
let ticketIntroShown = false;

export default function ScanScreen({
  onResult, onLiveMenu,
  onBusyChange, onRunningChange,
  onOpenHistory,
  drawerOpen,
  drawerAction,
  onDrawerCanGoBackChange,
  onDrawerChange,
  onTabBarCompactChange,
}: {
  onLiveMenu?: (result: ScanResult | null, language: string, cancel: () => void) => void;
  onResult: (result: ScanResult, savedScan?: SavedScan, offerFastScan?: boolean) => void;
  onRunningChange?: (value: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  onOpenHistory?: () => void;
  drawerOpen: boolean;
  drawerAction: HomeDrawerAction | null;
  onDrawerCanGoBackChange?: (canGoBack: boolean) => void;
  onDrawerChange: (open: boolean) => void;
  onTabBarCompactChange?: (compact: boolean) => void;
}) {
  const styles = useThemeStyles(createStyles);
  const { mode, setMode } = useAppearance();
  const colors = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const systemTop = React.useContext(NativeStatusTop);
  const topInset = Math.min(insets.top, systemTop ?? insets.top);
  const { bottomNavOverlay, contentWidth, sideNavigation, short } = useAdaptiveLayout();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const ticketHome = Platform.OS === "ios";
  const usesTallHeroGlyphs = [
    "Chinese (Simplified)",
    "Chinese (Traditional)",
    "Japanese",
    "Korean",
  ].includes(getUiLanguage());
  const { knownGuest, allowance, refresh: refreshAllowance } = useFastScanAllowance();
  const wantsFastScan = useRef(false);
  const [tipAcknowledged, setTipAcknowledged] = useState(false);
  const allowanceLabel = allowance?.unlimited ? t("fastScanUnlimited") : allowance?.remaining === 0
    ? (allowance.bonusRemaining ? t("fastScanBonusRemaining").replace("{count}", String(allowance.bonusRemaining)) : t("fastScanDepleted")) : allowance ? t("fastScanRemaining").replace("{count}", String(allowance.remaining)) : null;
  const [privacy, setPrivacy] = useState<{body: string; resolve: (allow: boolean) => void} | null>(null);
  const [failedScan, setFailedScan] = useState<{message: string; camera: boolean; queuedId?: string} | null>(null);
  const [recovery, setRecovery] = useState<Recovery>();
  const [busy, setBusy] = useState(false);
  const [scanPhase, setScanPhase] = useState<ScanProgressPhase>("prepare");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showAppearance, setShowAppearance] = useState(false);
  const [pageReview, setPageReview] = useState<ImagePicker.ImagePickerAsset[] | null>(null);
  const [reviewCamera, setReviewCamera] = useState(true);
  const [previewPhoto, setPreviewPhoto] = useState<string>();
  const [preview, setPreview] = useState<PagePreview[]>([]);
  const [scanLanguage, setScanLanguage] = useState("");
  const reduceMotion = useReducedMotion();
  const nod = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!busy || reduceMotion) { nod.setValue(0); return; }
    const motion = Animated.loop(Animated.sequence([1,0,-1,0].map(toValue =>
      Animated.timing(nod, {toValue, duration: 160, easing: Easing.inOut(Easing.sin), useNativeDriver: true}))));
    motion.start();
    return () => motion.stop();
  }, [busy, reduceMotion, nod]);
  const pickInProgress = useRef(false);
  const pendingReview = useRef<((value: { action: ReviewAction; pages: ImagePicker.ImagePickerAsset[] }) => void) | null>(null);
  const dismissedReview = useRef<(() => void) | null>(null);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);
  const [targetCurrency, setTargetCurrency] = useState<CurrencyCode>(getCurrency());
  const [history, setHistory] = useState<SavedScan[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showFoodProfile, setShowFoodProfile] = useState(false);
  const [foodProfile, setFoodProfile] = useState<FoodProfile>(EMPTY_FOOD_PROFILE);
  const [dietaryHintReady, setDietaryHintReady] = useState(false);
  const [dietaryHintDismissed, setDietaryHintDismissed] = useState(false);
  const finishDietaryHint = useCallback(() => {
    setDietaryHintDismissed(true);
    dismissHomeDietaryHint();
  }, []);

  const ticketAnim = useRef(new Animated.Value(ticketIntroShown ? 1 : 0)).current;
  const scrollY = useRef(new Animated.Value(0)).current;
  const handleTabBarScroll = useTabBarMinimizeOnScroll(onTabBarCompactChange);
  const requestRef = useRef<AbortController | null>(null);
  const topGlassOpacity = Platform.OS === "ios"
    ? scrollGlassOpacity(scrollY)
    : scrollY.interpolate({ inputRange: [0, 18, 72], outputRange: [0, 0.72, 1], extrapolate: "clamp" });
  const handleScroll = React.useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: Platform.OS === "ios", listener: handleTabBarScroll },
  ), [handleTabBarScroll, scrollY]);

  useEffect(() => {
    if (drawerOpen) void getHistory().then(setHistory);
  }, [drawerOpen]);

  const homeScrollActivity = useRef(false);
  const drawerScrollActivity = useRef(false);
  const trackDrawerScroll = useCallback((active: boolean) => { drawerScrollActivity.current = active; }, []);
  const drawerWidth = homeDrawerWidth(windowWidth);
  const drawerMotion = useHomeDrawerMotion({
    open: drawerOpen,
    width: drawerWidth,
    onOpenChange: onDrawerChange,
    blocked: () => !!privacy || !!failedScan || busy || !!pageReview || pickInProgress.current || showAppearance || showLangPicker ||
      showCurrencyPicker || showFeedback || showFoodProfile ||
      (drawerOpen ? drawerScrollActivity.current : homeScrollActivity.current),
  });

  useEffect(() => {
    if (!ticketHome) return;
    let active = true;
    void Promise.all([getFoodProfile(), getHistory(), wasHomeDietaryHintDismissed()]).then(
      ([profile, scans, dismissed]) => {
        if (!active) return;
        setFoodProfile(profile);
        // Upgraders with saved preferences or real scan history already know the flow.
        if (dismissed) setDietaryHintDismissed(true);
        else if (scans.length > 0 || hasFoodProfile(profile)) finishDietaryHint();
        setDietaryHintReady(true);
      },
      () => { if (active) setDietaryHintDismissed(true); },
    );
    return () => { active = false; };
  }, [finishDietaryHint, ticketHome]);

  useEffect(() => onScanRecovered(event => {
    setRecovery(event);
    setFailedScan(current => current?.queuedId === event.id ? null : current);
    void getHistory().then(setHistory);
  }), []);
  useEffect(() => {
    initCurrency().then(setTargetCurrency);
    getHistory().then(setHistory);

    return () => {
      requestRef.current?.abort();
      const pending = pendingReview.current;
      pendingReview.current = null;
      dismissedReview.current = null;
      pending?.({ action: "cancel", pages: [] });
    };
  }, []);

  useEffect(() => {
    if (ticketIntroShown || reduceMotion) {
      ticketIntroShown = true;
      ticketAnim.stopAnimation();
      ticketAnim.setValue(1);
      return;
    }
    ticketIntroShown = true;
    const entrance = Animated.timing(ticketAnim, {
      toValue: 1, duration: 240, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    entrance.start();
    return () => entrance.stop();
  }, [reduceMotion, ticketAnim]);

  useEffect(() => {
    onBusyChange?.(busy || !!privacy || !!failedScan);
  }, [busy, privacy, failedScan, onBusyChange]);

  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  async function pick(fromCamera: boolean) {
    if (pickInProgress.current) return;
    pickInProgress.current = true;
    try {
      await captureAndScan(fromCamera);
    } finally {
      pickInProgress.current = false;
    }
  }

  function reviewPages(pages: ImagePicker.ImagePickerAsset[], fromCamera: boolean) {
    setReviewCamera(fromCamera);
    return new Promise<{action: ReviewAction; pages: ImagePicker.ImagePickerAsset[]}>(resolve => {
      pendingReview.current = resolve;
      setPageReview(pages);
    });
  }

  function closeReview(action: ReviewAction) {
    const pending = pendingReview.current;
    if (!pending) return;
    if (dismissedReview.current) return;
    dismissedReview.current = () => {
      pendingReview.current = null;
      pending({ action, pages: pageReview ?? [] });
    };
    setPageReview(null);
  }

  async function captureAndScan(fromCamera: boolean) {
    const copy = {
      title: t("privacyTitle"),
      body: photoPreviewOrigin ? `${t("privacyBody")}\n\n${t("privacyGemini")}` : t("privacyBody"),
      cancel: t("privacyCancel"),
      viewPolicy: t("privacyViewPolicy"),
      continue: t("privacyContinue"),
    };
    const consented = await ensureAiProcessingConsent(copy, () =>
      new Promise(resolve => setPrivacy({body: copy.body, resolve})));
    if (!consented) return;

    const permission =
      Platform.OS === "web"
        ? { granted: true }
        : fromCamera
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(t("permTitle"), fromCamera ? t("permCamera") : t("permPhotos"));
      return;
    }

    const opts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      base64: false,
      allowsEditing: false,
      allowsMultipleSelection: !fromCamera,
      selectionLimit: fromCamera ? 1 : 8,
    };
    // Prepare locally during review. Never upload until Scan is confirmed.
    const warm = new WeakMap<ImagePicker.ImagePickerAsset, Promise<Awaited<ReturnType<typeof prepareMenuImage>> | null>>();
    type Prepared = Awaited<ReturnType<typeof prepareMenuImage>>;
    const pages = new WeakMap<Prepared, {uri: string; width: number; height: number}>();
    function localPage(photo: Prepared) {
      const page = pages.get(photo) ?? {uri: photo.previewUri, width: photo.width, height: photo.height};
      pages.set(photo, page);
      return page;
    }
    let assets: ImagePicker.ImagePickerAsset[] = [];
    if (ticketHome) {
      while (true) {
        const picked = await (fromCamera ? ImagePicker.launchCameraAsync(opts) :
          ImagePicker.launchImageLibraryAsync({ ...opts, selectionLimit: 8 - assets.length }));
        if (!picked.canceled) assets = [...assets, ...(picked.assets ?? [])].slice(0, 8);
        if (assets.length === 0) return;
        for (const asset of assets) {
          if (!warm.has(asset)) warm.set(asset, prepareMenuImage(asset).catch(() => null));
        }
        // Start Vision while the user reviews the first page. Its WeakMap
        // entry is shared with the crop planner, including after page removal.
        const single = assets.length === 1;
        void warm.get(assets[0])?.then(photo => {
          if (!photo) return;
          const page = localPage(photo);
          if (single) warmDetailCrops(page);
          return readPreviewPage(page);
        }).catch(() => {});
        const review = await reviewPages(assets, fromCamera);
        assets = review.pages;
        if (review.action === "cancel") return;
        if (review.action === "scan") break;
      }
    } else if (fromCamera) {
      while (assets.length < 8) {
        const picked = await ImagePicker.launchCameraAsync(opts);
        if (picked.canceled || !picked.assets?.length) break;
        assets.push(picked.assets[0]);
        if (assets.length >= 8) break;
        const takeAnother = await new Promise<boolean>((resolve) => {
          Alert.alert(
            t("cameraPagesTitle"),
            t("cameraPagesBody").replace("{count}", String(assets.length)),
            [
              { text: t("scanThesePages"), onPress: () => resolve(false) },
              { text: t("takeAnotherPage"), onPress: () => resolve(true) },
            ],
            { cancelable: false }
          );
        });
        if (!takeAnother) break;
      }
    } else {
      const picked = await ImagePicker.launchImageLibraryAsync(opts);
      assets.push(...(picked.canceled ? [] : (picked.assets ?? [])).slice(0, 8));
    }
    if (!assets.length) return;

    const source = fromCamera ? "camera" : "library";
    const requestedLanguage = getLanguage();
    const startedAt = Date.now();
    void track("scan_started", { source });

    const controller = new AbortController();
    requestRef.current = controller;
    setScanPhase("prepare");
    setElapsedSeconds(0);
    wantsFastScan.current = false;
    setTipAcknowledged(false);
    setScanLanguage(getLanguageLabel());
    setPreviewPhoto(assets[0].uri);
    setPreview([]);
    onRunningChange?.(true);
    setBusy(true);

    const phaseStarted: Partial<Record<ScanProgressPhase, number>> = { prepare: startedAt };
    let firstPreviewMs: number | undefined;
    let firstLabelMs: number | undefined;
    let translatedCount = 0, ocrLines = 0, previewCount = 0, retried = false;
    const partialPages = new Map<number,PagePreview[]>();
    let firstRemoteMs: number | undefined;
    let firstDishMs: number | undefined;
    let liveCount = 0;
    const cancelLive = () => controller.abort();
    let localPreview: PagePreview[] = [];
    let deviceReason = "no titles";
    let cachedCount = 0;
    const previewController = new AbortController();
    const ticker = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    try {
      const preparing = assets.map(async asset => (await warm.get(asset)) ?? prepareMenuImage(asset));
      if (ticketHome) {
        const active = () => requestRef.current === controller && !controller.signal.aborted && !previewController.signal.aborted;
        void (async () => {
          const names = new Set<string>();
          // No dependency from the upload to this task. If the first page is
          // a cover, continue on to the next page instead of showing nothing.
          for (const pending of preparing) {
            const photo = await pending;
            if (!active()) return;
            const page = localPage(photo);
            const lines = await readPreviewPage(page);
            if (!active()) return;
            ocrLines += lines.length;
            let found = previewNames(lines);
            if (!found.length && !retried && !names.size) {
              retried = true;
              const second = await accuratePreview(page);
              ocrLines += second.length;
              found = previewNames(second);
            }
            if (!active()) return;
            for (const name of found) {
              names.add(previewTitle(name));
              if (names.size === 12) break;
            }
            if (names.size >= 12) break;
            if (names.size && firstPreviewMs === undefined) {
              const early = [...names];
              const local = quickLabels(early,history,requestedLanguage);
              firstPreviewMs = Date.now()-startedAt;
              if (local.some(Boolean)) firstLabelMs = firstPreviewMs;
              localPreview = early.map((name,i)=>({name,label:local[i]}));
              setPreview(localPreview);
            }
          }
          if (!active() || !names.size) return;
          const list = [...names];
          const labels = list.map(() => "");
          const publish = () => {
            if (!active()) return;
            translatedCount = labels.filter(Boolean).length;
            previewCount = list.length;
            firstPreviewMs ??= Date.now() - startedAt;
            if (labels.some(Boolean)) firstLabelMs ??= Date.now() - startedAt;
            localPreview = list.map((name, i) => ({ name, label: labels[i] }));
            setPreview(localPreview);
          };
          const cached = quickLabels(list, history, requestedLanguage);
          cached.forEach((label,i) => { labels[i] = label; });
          publish();
          cachedCount = translatedCount;
          if (cachedCount === list.length) { deviceReason = "all cached"; return; }
          if (requestedLanguage === "English") { deviceReason = "English target"; return; }
          if (!likelyEnglish(list)) { deviceReason = "source uncertain"; return; }
          deviceReason = "pending";
          const missing = list.flatMap((_, i) => labels[i] ? [] : [i]);
          const local = await previewEnglishNames(missing.map(i => list[i]), requestedLanguage, previewController.signal, reason => { deviceReason = reason; });
          if (!local || !active()) return;
          missing.forEach((i, n) => { if (list[i] !== local[n]) labels[i] = local[n]; });
          publish();
        })().catch(() => { /* The final scan is independent of local hints. */ });
      }
      const preparedPages = await Promise.all(preparing);
      const localPages = preparedPages.map(localPage);
      const result = await scanMenuPages(
        preparedPages.map((page) => ({
          base64: page.base64,
          mediaType: page.mediaType,
        })),
        requestedLanguage,
        targetCurrency,
        controller.signal,
        (phase) => {
          phaseStarted[phase] = Date.now();
          setScanPhase(phase);
        },
        localPages,
        (index, rows, live) => {
          if (controller.signal.aborted || requestRef.current !== controller) return;
          if (live) {
            previewController.abort();
            firstDishMs ??= Date.now() - startedAt;
            liveCount = live.dishes.length;
            onLiveMenu?.(live, requestedLanguage, cancelLive);
            return;
          }
          if (!rows.length) return;
          previewController.abort();
          firstRemoteMs ??= Date.now()-startedAt;
          firstPreviewMs ??= firstRemoteMs;
          partialPages.set(index,rows);
          const ordered = preparedPages.length === 1 ? combinePreview(localPreview, rows)
            : [0,1].flatMap(i=>partialPages.get(i) ?? []);
          previewCount = ordered.length;
          translatedCount = ordered.filter(r=>r.label && r.label!==r.name).length;
          if (translatedCount) firstLabelMs ??= Date.now() - startedAt;
          setPreview(ordered);
        },
      );

      if (controller.signal.aborted || requestRef.current !== controller) return;
      const timing = scanDiagnostics.get(result);
      if (timing) {
        const sec = (ms: number) => (ms / 1000).toFixed(1) + " s";
        timing.unshift("Total · " + sec(Date.now() - startedAt));
        timing.push("OCR · " + ocrLines + (retried ? " (retry)" : "") + " · Preview · " + previewCount + " · Translated · " + translatedCount);
        if (firstDishMs !== undefined) timing.push("First dish · " + sec(firstDishMs) + " · Live " + liveCount + " · Final " + result.dishes.length);
        if (ticketHome) timing.push("Cache · " + cachedCount + " · Device · " + deviceReason);
        if (phaseStarted.request) timing.push("Before upload · " + sec(phaseStarted.request - startedAt));
        if (firstRemoteMs !== undefined) timing.push("First server preview · " + sec(firstRemoteMs));
        if (firstPreviewMs !== undefined) timing.push("Preview · " + sec(firstPreviewMs));
        if (firstLabelMs !== undefined) timing.push("First translation · " + sec(firstLabelMs));
      }
      if (ticketHome) finishDietaryHint();
      const persisted = completedScans.get(result);
      const saved = persisted ?? createSavedScan(result, requestedLanguage);
      if (persisted) void getHistory().then(setHistory);
      else void persistSavedScan(saved).then(getHistory).then(setHistory);
      void track("scan_completed", {
        source,
        durationMs: Date.now() - startedAt,
        dishCount: result.dishes.length,
      });
      onResult(result, saved, wantsFastScan.current);
    } catch (error: any) {
      if (error?.name !== "AbortError") {
        const errorCode =
          error instanceof ScanError ? error.code : "unexpected_scan_error";
        const durationMs = Date.now() - startedAt;
        void track("scan_failed", { source, durationMs, errorCode });
        captureOperationalError({
          operation: "scan",
          source,
          durationMs,
          errorCode,
        });
        setFailedScan({queuedId: error instanceof ScanError ? error.queuedId : undefined, message: error?.message || t("scanErrBody"), camera: fromCamera});
      }
    } finally {
      previewController.abort();
      clearInterval(ticker);
      if (__DEV__) {
        const stop = Date.now();
        const networkStart = phaseStarted.request;
        const finishStart = phaseStarted.finish;
        // Diagnostic timings only: no user/device identifiers or menu data.
        console.info("[Tavue scan timing]", {
          pageCount: assets.length, firstPreviewMs, firstLabelMs,
          prepareMs: (networkStart ?? stop) - startedAt,
          requestMs: networkStart === undefined ? null : (finishStart ?? stop) - networkStart,
          finishMs: finishStart === undefined ? null : stop - finishStart,
        });
      }
      if (liveCount) onLiveMenu?.(null, requestedLanguage, cancelLive);
      requestRef.current = null;
      onRunningChange?.(false);
      setPreview([]);
      setPreviewPhoto(undefined);
      setBusy(false);
      refreshAllowance();
    }
  }

  function cancelScan() {
    requestRef.current?.abort();
  }

  if (privacy) {
    const finish = (allow: boolean) => { setPrivacy(null); privacy.resolve(allow); };
    return <MuffinPage art="read" title={t("privacyTitle")} body={privacy.body}
      primary={[t("privacyContinue"), () => finish(true)]}
      extra={[t("privacyViewPolicy"), () => void Linking.openURL(privacyPolicyUrl).catch(() => {})]}
      secondary={[t("privacyCancel"), () => finish(false)]} />;
  }
  if (!busy && !failedScan && recovery) {
    const close = (cancel = false) => {
      void dismissRecovery(recovery.id, cancel);
      setRecovery(undefined);
    };
    const saved = recovery.saved;
    const zh = getUiLanguage().startsWith("Chinese");
    if (saved) return <MuffinPage art="dinner"
      title={zh ? "菜单已就绪" : "Your menu is ready"}
      body={zh ? "已保存到历史记录" : "Saved to your history"}
      primary={[zh ? "查看菜单" : "Open menu", () => { close(); onResult(saved.result, saved); }]}
      secondary={[t("done"), () => close()]} />;
    if (recovery.phase === "failed") return <MuffinPage art="read" title={t("scanErrTitle")}
      body={zh ? "未能恢复这次扫描，请重新扫描。" : "This scan could not be recovered. Please scan again."}
      primary={[t("done"), () => close()]} />;
    return <MuffinPage art="read" title={zh ? "正在恢复菜单" : "Restoring your menu"}
      body={zh ? "可以切换到其他 App，完成后菜单会存入历史记录。" : "You can switch apps. Your menu will be saved to history."}
      primary={[t("done"), () => close()]} secondary={[t("cancelScan"), () => close(true)]} />;
  }
  if (failedScan?.queuedId) return <MuffinPage art="read" title={t("scanQueued")}
    primary={[t("done"), () => setFailedScan(null)]} />;
  if (failedScan) return <MuffinPage art="camera" title={t("scanErrTitle")} body={failedScan.message}
    primary={[t(failedScan.camera ? "scanMenu" : "choosePhotos"), () => { setFailedScan(null); void pick(failedScan.camera); }]}
    secondary={[t("backWord"), () => setFailedScan(null)]} />;
  if (busy) {
    const steps = [t("loading1"), t("loading2"), t("loading3")];
    const loadingLine = scanPhase === "finish" ? 2 : scanPhase === "request" ? 1 : 0;
    const showGuestTip = knownGuest && !preview.length && elapsedSeconds >= 18 && (scanPhase !== "finish" || tipAcknowledged);
    return (
      <View
        style={[
          styles.loading,
          { paddingTop: topInset, paddingBottom: insets.bottom },
        ]}
      >
        <Paper />
        <View style={styles.loadingTop}>
          <View style={styles.brand}>
            <Text style={styles.wordmark}>tavue<Text style={{color:colors.accent}}>.</Text></Text>
          </View>
          <Pressable onPress={cancelScan} hitSlop={12}>
            <Text style={styles.cancelScan}>{t("cancelScan")}</Text>
          </Pressable>
        </View>

        <ScrollView testID="tavue.scan.progress" showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingBottom: short ? 24 : 72 }}>
          <View style={styles.reading}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.readingTitle}>{steps[loadingLine]}</Text>
            <Text style={styles.readingLanguage}>{scanLanguage}</Text>
            <View style={{ width: "100%", alignItems: ["flex-start", "center", "flex-end"][loadingLine] as "flex-start" | "center" | "flex-end" }}>
              <Animated.Image accessible={false} resizeMode="contain" source={require("../../assets/brand/muffin-run.png")}
                style={{ width: "45%", height: Math.min(88, windowHeight * 0.11), marginTop: 12,
                  transform: [{translateY: nod.interpolate({inputRange: [-1,1],outputRange: [2,-4]})},
                    {rotate: nod.interpolate({inputRange: [-1,1],outputRange: ["2deg","-2deg"]})}] }} />
            </View>
            <View accessibilityRole="progressbar" accessibilityLabel={steps[loadingLine]}
              accessibilityValue={{ text: (loadingLine + 1) + " / " + steps.length }} style={styles.readingTrack}>
              {steps.map((_, i) => <View key={i} style={{ flex: 1, backgroundColor: i <= loadingLine ? colors.primaryAction : colors.line }} />)}
            </View>
            {ticketHome && <Text style={styles.readingTime}>{t("scanTabs")}</Text>}
            {!preview.length && previewPhoto && <Image testID="tavue.scan.source" source={{uri:previewPhoto}}
              resizeMode="contain" accessible={false} style={{width:"100%",height: Math.min(320,windowHeight*.36),marginTop:16}} />}
            {!!preview.length && <View testID="tavue.scan.names" style={{width: "100%", marginTop: 14}}>
              <Text style={{fontFamily: fonts.bodySemibold, color: colors.accentStrong, marginBottom: 8}}>{t("scanPreview")}</Text>
              {preview.map(({name, label, price}, i) => <View key={i+"-"+name} style={{borderTopWidth: StyleSheet.hairlineWidth,
                borderColor: colors.line, paddingVertical: 10, gap: 3}}>
                <View style={{flexDirection:"row", alignItems:"baseline", gap: 6}}>
                  <Text style={{flexShrink:1, color:colors.text, fontSize:17, fontFamily:fonts.bodySemibold}}>{label || name}</Text>
                  {!!price && <>
                    <View style={{flexGrow:1, borderBottomWidth:1, borderStyle:"dotted", borderColor:colors.mutedSoft}} />
                    <Text style={{maxWidth:"42%", color:colors.text, fontSize:17, fontFamily:fonts.bodyBold}}>
                      {menuPrice(price, undefined, t("menuPriceLabel"))}
                    </Text>
                  </>}
                </View>
                {!!label && label !== name && <Text style={{color: colors.muted, fontSize: 15, fontFamily: fonts.body}}>{name}</Text>}
              </View>)}
            </View>}
          {showGuestTip && <View style={styles.fastScanTip} testID="tavue.scan.guest-fast-tip">

            {tipAcknowledged ? <Text accessibilityLiveRegion="polite" style={styles.fastScanTipBody}>{t("fastScanWait")}</Text>
              : <Pressable accessibilityRole="button" style={styles.fastScanTipAction}
                  onPress={() => { wantsFastScan.current = true; setTipAcknowledged(true); }}>
                <Text style={styles.fastScanTipLink}>{t("fastScanLearn")} ›</Text>
              </Pressable>}
          </View>}
          </View>
        </ScrollView>
      </View>
    );
  }

  const visibleHistory = showAllHistory
    ? history
    : history.slice(0, DEFAULT_RECENT_COUNT);
  const showHomeRecents = !ticketHome && history.length > 0;
  const useColumns = contentWidth >= 620 && showHomeRecents;
  const bottomPadding = insets.bottom + (bottomNavOverlay ? TAB_BAR_CONTENT_INSET : space(6));
  // Leave the existing system/tab navigation intact. On a tall handset, absorb
  // some spare space around the ticket instead of increasing the display type.
  const heroMinHeight = Math.max(
    0,
    windowHeight - topInset - HOME_HEADER_HEIGHT - space(4) - bottomPadding - space(3)
  );
  // Spend some of the existing gap on the paper, not on larger type or controls.
  const paperRoom = short ? 28 : Math.min(72, Math.max(58, Math.round(heroMinHeight * 0.1)));
  const paperTopRoom = Math.round(paperRoom * 0.20);
  const paperRouteRoom = Math.round(paperRoom * 0.32);
  const paperBottomRoom = Math.round(paperRoom * 0.28);
  const paperStubRoom = paperRoom - paperTopRoom - paperRouteRoom - paperBottomRoom;
  const uiLanguage = getUiLanguage();
  const dietaryCopy = homeDietaryCopy(uiLanguage);
  const dietaryTitle = t("foodProfileTitle");
  const configuredDiet = hasFoodProfile(foodProfile);
  const dietaryStatus = foodProfile.diet !== "none" ? dietaryLabel(uiLanguage, foodProfile.diet)
    : configuredDiet ? dietaryCopy.configured : dietaryCopy.unset;

  return (
    <View style={styles.container} {...(ticketHome ? drawerMotion.panHandlers : {})}>
      <View style={styles.container}
        pointerEvents={drawerOpen ? "none" : "auto"}
        accessibilityElementsHidden={drawerOpen}
        importantForAccessibility={drawerOpen ? "no-hide-descendants" : "auto"}>
      <Paper />
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: topInset + HOME_HEADER_HEIGHT + space(4),
            paddingBottom: bottomPadding,
          },
        ]}
        onScroll={handleScroll}
        onScrollBeginDrag={() => { homeScrollActivity.current = true; }}
        onScrollEndDrag={() => { homeScrollActivity.current = false; }}
        onMomentumScrollBegin={() => { homeScrollActivity.current = true; }}
        onMomentumScrollEnd={() => { homeScrollActivity.current = false; }}
        scrollEventThrottle={16}
        scrollIndicatorInsets={{
          top: topInset + HOME_HEADER_HEIGHT,
          bottom: bottomPadding,
        }}
      >
        <View style={useColumns ? styles.homeColumns : contentWidth >= 620 && styles.centeredHome}>
        <View style={useColumns && styles.scanColumn}>
        {ticketHome ? (
          <View style={[styles.tableHome, { paddingTop: short ? 0 : Math.min(39, heroMinHeight * 0.045) }]}>
            <Image source={require("../../assets/brand/muffin.png")} accessible={false}
              style={{ alignSelf: "center", width: "100%", height: short ? 106 : Math.min(180, windowHeight * 0.19), marginBottom: short ? 8 : 18 }}
              resizeMode="contain" />
            <Pressable accessibilityRole="button" testID="home-target-language"
              accessibilityLabel={t("langTitle")} accessibilityValue={{ text: getLanguageLabel() }}
              onPress={() => setShowLangPicker(true)}
              style={({ pressed }) => [styles.tableLanguage, { marginBottom: short ? 10 : 20 }, pressed && styles.actionPressed]}>
              <Text style={styles.tableText}>{uiLanguage === "Chinese (Simplified)" ? "自动识别  →" : t("langTitle")}</Text>
              <Text style={[styles.tableText, { color: colors.accentStrong, fontFamily: fonts.bodyBold }]}>{getLanguageLabel()}</Text>
              <View accessible={false} style={styles.tableArrow} />
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => pick(true)}
              style={({ pressed }) => [styles.tableCamera, pressed && styles.actionPressed]}>
              <HomeActionIcon />
              <Text style={[styles.primaryBtnText, { fontSize: 18, flexShrink: 1 }]}>{t("scanMenu")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => pick(false)}
              style={({ pressed }) => [styles.tablePhotos, pressed && styles.actionPressed]}>
              <HomeActionIcon album />
              <Text style={styles.tableText}>{t("choosePhotos")}</Text>
            </Pressable>
            {allowanceLabel ? <Text style={[styles.fastScanHomeLabel, { textAlign: "center", marginTop: 0, marginLeft: 0 }]}
              testID="tavue.home.fast-scan-allowance">{allowanceLabel}</Text> : null}
            <View style={{ marginTop: short ? 18 : Math.min(64, windowHeight * 0.06), borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong }}>
              <Pressable testID="home-dietary-preferences" accessibilityRole="button"
                accessibilityLabel={dietaryTitle} accessibilityValue={{ text: dietaryStatus }}
                onPress={() => setShowFoodProfile(true)}
                style={({ pressed }) => [styles.tableRow, pressed && styles.actionPressed]}>
                <View accessible={false} style={styles.dietaryLeaf}><View style={styles.dietaryLeafVein} /></View>
                <Text style={[styles.tableText, { flex: 1 }]}>{dietaryTitle}</Text>
                <Text style={styles.tableValue}>{dietaryStatus}</Text>
                <Text accessible={false} style={styles.dietaryChevron}>›</Text>
              </Pressable>
              {dietaryHintReady && !dietaryHintDismissed && (
                <Text testID="home-dietary-hint" style={styles.dietaryHint}>{dietaryCopy.hint}</Text>
              )}
              {history.slice(0, 1).map(saved => (
                <Pressable key={saved.id} accessibilityRole="button" onPress={() => onResult(saved.result, saved)}
                  style={({ pressed }) => [styles.tableRow, pressed && styles.actionPressed]}>
                  <View accessible={false} style={styles.tableClock}><View style={styles.tableHands} /></View>
                  <Text style={[styles.tableText, { flex: 1 }]}>
                    {uiLanguage === "Chinese (Simplified)" ? "上次菜单" : uiLanguage === "English" ? "Last menu" : t("recent")}
                  </Text>
                  <Text style={styles.tableValue} numberOfLines={2}>{saved.result.cuisine || t("menuFallback")} · {describeWhen(saved.date, uiLanguage)}</Text>
                  <Text accessible={false} style={styles.dietaryChevron}>›</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
        <>
        <Animated.View
          style={[
            styles.ticketMotion,
            ticketHome && styles.receiptMotion,
            useColumns && styles.ticketWide,
            shadow.glass,
            {
              opacity: ticketAnim,
              transform: [
                {
                  translateY: ticketAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [18, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <GlassSurface
            style={[styles.ticket, ticketHome && styles.receiptTicket]}
            intensity={58}
            nativeGlass={false}
            interactive={false}
          >
            <View style={[
              styles.ticketTop,
              short && styles.ticketTopShort,
              ticketHome && {
                paddingTop: (short ? 24 : 34) + paperTopRoom,
                paddingBottom: (short ? 23 : 33) + paperBottomRoom,
              },
            ]}>
              <View style={styles.ticketLabelRow}>
                <Text style={styles.mono}>MENU PASS</Text>
                <Text style={styles.mono}>
                  {Platform.OS === "web" ? t("instantWeb") : "№ 0042"}
                </Text>
              </View>

              <Text
                accessibilityRole="header"
                style={[
                  styles.heroTitle,
                  short && styles.heroTitleShort,
                  usesTallHeroGlyphs && styles.heroTitleTallGlyphs,
                  ticketHome && styles.receiptTitle,
                  ticketHome && usesTallHeroGlyphs && styles.receiptTitleTallGlyphs,
                ]}
              >
                {ticketHome && getUiLanguage() === "English" ? t("heroTitle").replace(", ", ",\n") : t("heroTitle")}
              </Text>
              {!ticketHome && <Text style={styles.ticketDesc}>{t("ticketDesc")}</Text>}

              <View style={[styles.routeRow, ticketHome && { marginTop: (short ? 28 : 44) + paperRouteRoom }]}>
                <View style={styles.routeStop}>
                  <Text style={styles.routeCode}>ANY</Text>
                  <Text style={styles.routeLabel}>{t("anyMenu")}</Text>
                </View>
                <View style={styles.routeLine}>
                  <View style={styles.routeDot} />
                  <View style={styles.routeRule} />
                  <Text style={styles.routeArrow}>›</Text>
                </View>
                <View style={[styles.routeStop, styles.routeStopEnd]}>
                  <Text style={[styles.routeCode, styles.routeCodeAccent]}>YOU</Text>
                  <Text style={styles.routeLabel}>{getLanguageLabel()}</Text>
                </View>
              </View>
            </View>

            <View style={styles.perforation}>
              <View style={[styles.notch, { left: -11 }]} />
              <View style={[styles.notch, { right: -11 }]} />
              <View style={[styles.stubRow, ticketHome && { paddingTop: 21, paddingBottom: 27 + paperStubRoom }]}>
                <Barcode />
                <Text style={styles.mono}>LDN · {t("everywhere")}</Text>
              </View>
            </View>
            {ticketHome && <ReceiptTear />}
          </GlassSurface>
        </Animated.View>
        <View style={[styles.scanActions, useColumns && styles.scanActionsWide]}>
          <Pressable style={styles.primaryBtn} onPress={() => pick(true)}>
            <View style={styles.buttonIcon}>
              <Text style={styles.buttonIconText}>⌁</Text>
            </View>
            <View style={styles.buttonCopy}>
              <Text style={styles.primaryBtnText}>{t("scanMenu")}</Text>
              <Text style={styles.primaryBtnSub}>
                {Platform.OS === "web" ? t("webScanMenuSub") : t("scanMenuSub")}
              </Text>
            </View>
            <Text style={styles.buttonArrow}>›</Text>
          </Pressable>

          <GlassSurface style={styles.secondaryGlass} intensity={40}>
            <Pressable style={styles.secondaryBtn} onPress={() => pick(false)}>
              <Text style={styles.secondaryBtnText}>{t("choosePhotos")}</Text>
              <Text style={styles.secondaryArrow}>＋</Text>
            </Pressable>
          </GlassSurface>
          <Text style={styles.footnote}>{t("footnote")}</Text>
        </View>
        </>
        )}
        </View>

        {showHomeRecents && (
          <View style={[styles.recent, useColumns && styles.recentColumn]}>
            <View style={styles.sectionTitleRow}>
              <Text style={styles.recentTitle}>{t("recent")}</Text>
              <Text style={styles.recentCount}>{history.length}</Text>
            </View>
            {visibleHistory.map((saved) => (
              <Pressable
                key={saved.id}
                style={styles.recentRow}
                onPress={() => {
                  void track("history_menu_reopened", {
                    source: "history",
                    dishCount: orderableDishes(saved.result.dishes).length,
                  });
                  onResult(saved.result, saved);
                }}
              >
                <View style={styles.recentLeft}>
                  <View style={styles.stamp}>
                    <Text style={styles.stampText}>{stampFor(saved.result.cuisine)}</Text>
                  </View>
                  <View style={styles.recentCopy}>
                    <Text style={styles.recentMain} numberOfLines={1}>
                      {saved.result.cuisine || t("menuFallback")}
                    </Text>
                    <Text style={styles.recentWhen}>
                      {orderableDishes(saved.result.dishes).length} {t("dishesWord")} ·{" "}
                      {describeWhen(saved.date, getUiLanguage())}
                    </Text>
                  </View>
                </View>
                <Text style={styles.chev}>›</Text>
              </Pressable>
            ))}
            {history.length > DEFAULT_RECENT_COUNT && (
              <GlassSurface
                style={styles.historyToggleGlass}
                intensity={36}
                interactive
              >
                <Pressable
                  style={({ pressed }) => [
                    styles.historyToggle,
                    pressed && styles.historyTogglePressed,
                  ]}
                  onPress={() => setShowAllHistory((current) => !current)}
                >
                  <Text style={styles.historyToggleText}>
                    {showAllHistory ? t("showFewerMenus") : t("showAllMenus")}
                    {!showAllHistory ? ` (${history.length})` : ""}
                  </Text>
                  <Text
                    style={[
                      styles.historyToggleIcon,
                      showAllHistory && styles.historyToggleIconOpen,
                    ]}
                  >
                    ↓
                  </Text>
                </Pressable>
              </GlassSurface>
            )}
          </View>
        )}

        </View>
        {!ticketHome && <Pressable onPress={() => setShowAppearance(true)} accessibilityRole="button" style={styles.appearanceControl}>
          <Text style={styles.appearanceLabel}>{t("appearanceTitle")}</Text>
          <Text style={styles.appearanceValue}>
            {t(mode === "system" ? "appearanceSystem" : mode === "light" ? "appearanceLight" : "appearanceDark")} ›
          </Text>
        </Pressable>}
        {!ticketHome && <Pressable onPress={() => setShowFeedback(true)} hitSlop={8}>
          <Text style={styles.bugLink}>{t("bugLink")}</Text>
        </Pressable>}
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.topMaterial,
          {
            height: topInset + HOME_HEADER_HEIGHT,
            right: sideNavigation ? -SIDE_NAVIGATION_WIDTH : 0,
            opacity: topGlassOpacity,
          },
        ]}
      >
        <EdgeGlass style={StyleSheet.absoluteFill} feathered={Platform.OS === "ios"} />
      </Animated.View>

      <View
        style={[
          styles.topBar,
          {
            height: topInset + HOME_HEADER_HEIGHT,
            right: sideNavigation ? -SIDE_NAVIGATION_WIDTH : 0,
            paddingTop: topInset + space(2),
          },
        ]}
      >
        <View>
          <View style={styles.brand}>
            <Text style={styles.rootTitle} accessibilityRole="header">tavue<Text style={{color:colors.accent}}>.</Text></Text>
          </View>
          {!ticketHome && <Text style={styles.wordmarkSub}>MENU, MADE CLEAR</Text>}
        </View>
        {!ticketHome && <View style={styles.topControls}>
          <GlassSurface style={styles.profileGlass} intensity={46}>
              <Pressable
                style={styles.profilePill}
                onPress={() => setShowFoodProfile(true)}
                accessibilityRole="button"
                accessibilityLabel={t("foodProfileTitle")}
              >
                <Text style={styles.profileGlyph}>♡</Text>
              </Pressable>
          </GlassSurface>
          <GlassSurface style={styles.currencyGlass} intensity={46}>
            <Pressable
              style={styles.currencyPill}
              onPress={() => setShowCurrencyPicker(true)}
            >
              <Text style={styles.currencyPillText}>{targetCurrency}</Text>
              <Text style={styles.controlChevron}>⌄</Text>
            </Pressable>
          </GlassSurface>
          <GlassSurface style={styles.langGlass} intensity={46}>
            <Pressable
              style={styles.langPill}
              onPress={() => setShowLangPicker(true)}
            >
              <Text style={styles.langGlobe}>◎</Text>
              <Text style={styles.langPillText}>{getLanguageLabel()}</Text>
              <Text style={styles.controlChevron}>⌄</Text>
            </Pressable>
          </GlassSurface>
        </View>}
      </View>

      </View>

      {ticketHome && <HomeDrawer
        visible={drawerOpen || drawerMotion.mounted} interactive={drawerOpen && !drawerMotion.interacting}
        progress={drawerMotion.progress} width={drawerWidth} reducedMotion={drawerMotion.reducedMotion}
        action={drawerAction} onClose={drawerMotion.dismiss} onScrollActivity={trackDrawerScroll} scans={history} topInset={topInset}
        currency={targetCurrency} onCurrency={value => setTargetCurrency(setCurrency(value))}
        onCanGoBackChange={onDrawerCanGoBackChange}
        onScan={saved => onResult(saved.result, saved)} onHistory={() => onOpenHistory?.()}
        onFood={() => setShowFoodProfile(true)} onFeedback={() => setShowFeedback(true)}
      />}
      {ticketHome && <MenuPageReview pages={pageReview} fromCamera={reviewCamera}
        onRemove={index => setPageReview(current => current?.filter((_, page) => page !== index) ?? null)}
        onAction={closeReview} onDismiss={() => {
          const finish = dismissedReview.current;
          dismissedReview.current = null;
          finish?.();
        }} />}
      <FeedbackSheet visible={showFeedback} onClose={() => setShowFeedback(false)} />
      <FoodProfileSheet
        visible={showFoodProfile}
        onClose={() => setShowFoodProfile(false)}
        onSaved={(profile) => {
          setFoodProfile(profile);
          if (ticketHome) finishDietaryHint();
        }}
      />

      <Modal visible={showAppearance} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setShowAppearance(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setShowAppearance(false)}>
          <Pressable style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom + space(3), space(8)) }]} onPress={() => {}}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle} accessibilityRole="header">{t("appearanceTitle")}</Text>
            {appearanceModes.map((option) => (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: mode === option }}
                style={styles.langRow}
                onPress={() => { setMode(option); setShowAppearance(false); }}
              >
                <Text style={[styles.langRowText, mode === option && styles.langRowActive]}>
                  {t(option === "system" ? "appearanceSystem" : option === "light" ? "appearanceLight" : "appearanceDark")}
                </Text>
                {mode === option && <View style={styles.langCheck}><Text style={styles.langCheckText}>✓</Text></View>}
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showLangPicker}
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => setShowLangPicker(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowLangPicker(false)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalEyebrow}>TAVUE</Text>
            <Text style={styles.modalTitle}>{t("langTitle")}</Text>
            <FlatList
              data={LANGUAGES}
              keyExtractor={(language) => language.code}
              renderItem={({ item }) => {
                const active = item.code === getLanguage();
                return (
                  <Pressable
                    accessibilityRole="radio" accessibilityState={{checked: active}}
                    style={styles.langRow}
                    onPress={() => {
                      setLanguage(item.code);
                      setShowLangPicker(false);
                    }}
                  >
                    <Text style={[styles.langRowText, active && styles.langRowActive]}>
                      {item.label}
                    </Text>
                    {active && (
                      <View style={styles.langCheck}>
                        <Text style={styles.langCheckText}>✓</Text>
                      </View>
                    )}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showCurrencyPicker}
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => setShowCurrencyPicker(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowCurrencyPicker(false)}
        >
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalEyebrow}>TAVUE</Text>
            <Text style={styles.modalTitle}>{t("currencyTitle")}</Text>
            <Text style={styles.modalSub}>{t("currencySub")}</Text>
            <FlatList
              data={CURRENCIES}
              keyExtractor={(currency) => currency.code}
              renderItem={({ item }) => {
                const active = item.code === targetCurrency;
                return (
                  <Pressable
                    style={styles.currencyRow}
                    onPress={() => {
                      const next = setCurrency(item.code);
                      setTargetCurrency(next);
                      setShowCurrencyPicker(false);
                    }}
                  >
                    <View style={styles.currencyIdentity}>
                      <View style={[styles.currencySymbol, active && styles.currencySymbolActive]}>
                        <Text
                          style={[
                            styles.currencySymbolText,
                            active && styles.currencySymbolTextActive,
                          ]}
                        >
                          {item.symbol}
                        </Text>
                      </View>
                      <View>
                        <Text
                          style={[
                            styles.currencyCode,
                            active && styles.langRowActive,
                          ]}
                        >
                          {item.code}
                        </Text>
                        <Text style={styles.currencyName}>{item.label}</Text>
                      </View>
                    </View>
                    {active && (
                      <View style={styles.langCheck}>
                        <Text style={styles.langCheckText}>✓</Text>
                      </View>
                    )}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  tableHome: { width: "100%", maxWidth: 480, alignSelf: "center", paddingHorizontal: 26 },
  tableLanguage: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 44, flexWrap: "wrap", gap: 7 },
  tableArrow: { width: 8, height: 8, borderRightWidth: 1.6, borderBottomWidth: 1.6, borderColor: colors.accentStrong, transform: [{ rotate: "45deg" }], marginBottom: 4 },
  tableText: { fontFamily: fonts.bodyMedium, fontSize: 16, color: colors.text, flexShrink: 1 },
  tableCamera: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 58, borderRadius: 14, backgroundColor: colors.primaryAction, padding: 12, gap: 10 },
  tablePhotos: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 44, marginTop: 8, gap: 10 },
  tableRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
  tableValue: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, maxWidth: "51%", textAlign: "right" },
  tableClock: { borderRadius: 10, width: 19, height: 19, borderWidth: 1.5, borderColor: colors.text },
  tableHands: { marginLeft: 7, marginTop: 2, width: 5, height: 7, borderLeftWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.text },
  homeColumns: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: space(5), gap: space(5) },
  centeredHome: { width: "100%", maxWidth: 560, alignSelf: "center" },
  expandedHome: { width: "100%", maxWidth: 760, alignSelf: "center" },
  scanColumn: { flex: 1, minWidth: 0 },
  ticketWide: { marginHorizontal: 0 },
  scanActionsWide: { paddingHorizontal: 0 },
  recentColumn: { flex: 1, minWidth: 0, paddingHorizontal: 0, marginTop: 0 },
  ticketTopShort: { paddingVertical: space(3) },
  heroTitleShort: { fontSize: 30, lineHeight: 34 },
  container: { flex: 1, backgroundColor: "transparent" },
  scrollContent: { paddingBottom: space(8) },
  topMaterial: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    zIndex: 9,
  },
  topBar: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    zIndex: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space(5),
    paddingBottom: space(2),
  },
  topControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(1.5),
    marginLeft: space(2),
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
  },
  rootTitle: { ...rootTabTitle, fontSize: 34, letterSpacing: -1, color: colors.text },
  wordmark: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 32,
    color: colors.text,
  },
  wordmarkSub: {
    fontFamily: fonts.mono,
    fontSize: 8,
    letterSpacing: 1.8,
    color: colors.accent,
    marginTop: 2,
  },
  langGlass: {
    maxWidth: 120,
    borderRadius: radius.pill,
  },
  currencyGlass: {
    minWidth: 58,
    borderRadius: radius.pill,
  },
  profileGlass: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  profilePill: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  profileGlyph: {
    fontFamily: fonts.bodySemibold,
    fontSize: 17,
    lineHeight: 18,
    color: colors.accentStrong,
  },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(1.5),
    paddingLeft: space(2.5),
    paddingRight: space(2),
    paddingVertical: space(2),
  },
  currencyPill: {
    minWidth: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(1),
    paddingHorizontal: space(2.5),
    paddingVertical: space(2),
  },
  currencyPillText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 11,
    color: colors.accentStrong,
  },
  langGlobe: { color: colors.accent, fontSize: 15 },
  langPillText: {
    flexShrink: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.text,
  },
  controlChevron: { color: colors.muted, fontSize: 13 },
  ticketMotion: {
    marginHorizontal: space(5),
    borderRadius: radius.card,
  },
  ticket: {
    borderRadius: radius.card,
    overflow: "hidden",
  },
  ticketTop: { padding: space(5), paddingBottom: space(4.5) },
  receiptTicket: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0 },
  receiptMotion: { marginHorizontal: space(3) },
  receiptTitle: { fontSize: 32, lineHeight: 33, maxWidth: "100%" },
  receiptTitleTallGlyphs: { fontSize: 27, lineHeight: 38, paddingTop: 3 },
  tearEdge: {
    position: "absolute", bottom: 0, left: 0, right: 0, height: 6,
    flexDirection: "row", alignItems: "flex-end",
  },
  ticketLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: space(4),
  },
  mono: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.6,
    color: colors.muted,
  },
  heroTitle: {
    fontFamily: fonts.display,
    fontSize: 39,
    lineHeight: 41,
    color: colors.text,
    maxWidth: 300,
  },
  heroTitleTallGlyphs: {
    fontFamily: fonts.native,
    fontWeight: "600",
    lineHeight: 52,
    paddingTop: 6,
  },
  ticketDesc: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    marginTop: space(2),
    maxWidth: 300,
  },
  routeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: space(5),
  },
  routeStop: { minWidth: 62 },
  routeStopEnd: { alignItems: "flex-end", minWidth: 88 },
  routeCode: {
    fontFamily: fonts.bodyBold,
    fontSize: 19,
    lineHeight: 21,
    color: colors.text,
  },
  routeCodeAccent: { color: colors.accent },
  routeLabel: {
    fontFamily: fonts.body,
    fontSize: 9,
    color: colors.muted,
    marginTop: 2,
  },
  routeLine: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: space(2),
  },
  routeDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accent },
  routeRule: { flex: 1, height: 1, backgroundColor: colors.lineStrong },
  routeArrow: { color: colors.accent, fontSize: 20, lineHeight: 20, marginLeft: -2 },
  perforation: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    borderStyle: "dashed",
    position: "relative",
  },
  notch: {
    position: "absolute",
    top: -10,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.background,
  },
  stubRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: space(5),
    paddingVertical: space(3),
  },
  barcode: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  scanActions: { paddingHorizontal: space(5), marginTop: space(4), gap: space(2.5) },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  actionsAlongside: { flexDirection: "row", alignItems: "flex-start", gap: space(3) },
  primaryActionsAlongside: { flex: 1.25, minWidth: 0 },
  dietaryAlongside: { flex: 1, minWidth: 0 },
  dietaryGlass: { borderRadius: radius.pill, borderTopColor: colors.glassLine },
  dietaryButton: {
    minHeight: 52, flexDirection: "row", alignItems: "center", gap: space(1.75),
    paddingHorizontal: space(3), paddingVertical: space(2),
  },
  dietaryLeaf: {
    width: 13, height: 10, borderColor: colors.text, borderWidth: 1.35,
    borderTopLeftRadius: 8, borderBottomRightRadius: 8, borderTopRightRadius: 2,
    borderBottomLeftRadius: 2, transform: [{ rotate: "-24deg" }],
    justifyContent: "center", alignItems: "center",
  },
  dietaryLeafVein: { width: 6, height: 1, borderRadius: 1, backgroundColor: colors.text },
  dietaryTitle: { flex: 1, fontFamily: fonts.bodySemibold, color: colors.text, fontSize: 13 },
  dietaryStatus: { flexShrink: 1, maxWidth: "45%", fontFamily: fonts.body, color: colors.muted, fontSize: 12 },
  dietaryStatusConfigured: { color: colors.accentStrong, fontFamily: fonts.bodySemibold },
  dietaryChevron: { fontFamily: fonts.body, fontSize: 18, color: colors.text },
  dietaryHint: {
    paddingHorizontal: space(3), marginTop: space(1.25), fontFamily: fonts.body,
    fontSize: 11, lineHeight: 16, color: colors.muted,
  },
  scanPill: {
    flex: 1, minWidth: 0, minHeight: 54, borderRadius: radius.pill,
    alignItems: "center", justifyContent: "center", flexDirection: "row",
    backgroundColor: colors.primaryAction, paddingHorizontal: 14, paddingVertical: 10, gap: 9,
    shadowColor: colors.primaryAction, shadowOpacity: 0.19,
    shadowRadius: 7, shadowOffset: { width: 0, height: 4 },
  },
  albumPill: { width: 54, height: 54, borderRadius: radius.pill, borderTopColor: colors.glassLine },
  albumPress: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  actionPressed: { opacity: 0.77 },
  cameraGlyph: {
    width: 21, height: 15, borderWidth: 1.7, borderRadius: 4, borderColor: colors.onAccent,
    alignItems: "center", justifyContent: "center", marginTop: 2,
  },
  cameraGlyphLens: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: colors.onAccent },
  cameraGlyphTab: {
    position: "absolute", width: 8, height: 4, top: -4, alignSelf: "center",
    borderTopWidth: 1.5, borderLeftWidth: 1.5, borderRightWidth: 1.5,
    borderTopLeftRadius: 2, borderTopRightRadius: 2, borderColor: colors.onAccent,
    backgroundColor: colors.primaryAction,
  },
  albumGlyph: {
    width: 21, height: 19, borderWidth: 1.7, borderColor: colors.text, borderRadius: 4,
    overflow: "hidden",
  },
  albumGlyphSun: {
    position: "absolute", left: 3, top: 3, width: 3.5, height: 3.5,
    borderRadius: 2, backgroundColor: colors.text,
  },
  albumGlyphPeak: {
    position: "absolute", left: 7.5, top: 8, width: 12, height: 12,
    borderTopWidth: 1.5, borderLeftWidth: 1.5, borderColor: colors.text, transform: [{ rotate: "45deg" }],
  },
  albumGlyphPeakSmall: {
    position: "absolute", left: 0.5, top: 10, width: 8, height: 8,
    borderTopWidth: 1.5, borderColor: colors.text, transform: [{ rotate: "-45deg" }],
  },
  primaryBtn: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.primaryAction,
    borderRadius: radius.button,
    paddingHorizontal: space(3.5),
  },
  buttonIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.13)",
  },
  buttonIconText: { color: colors.onAccent, fontSize: 24, lineHeight: 26 },
  buttonCopy: { flex: 1, paddingHorizontal: space(3) },
  primaryBtnText: {
    color: colors.onAccent,
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  primaryBtnSub: {
    color: colors.onAccentMuted,
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 2,
  },
  buttonArrow: { color: colors.onAccent, fontSize: 28, lineHeight: 28 },
  secondaryBtn: {
    minHeight: 50,
    paddingHorizontal: space(4),
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  secondaryGlass: {
    borderRadius: radius.button,
  },
  secondaryBtnText: {
    color: colors.text,
    fontFamily: fonts.bodySemibold,
    fontSize: 14,
  },
  secondaryArrow: { color: colors.accent, fontFamily: fonts.bodyMedium, fontSize: 18 },
  footnote: {
    fontFamily: fonts.body,
    fontSize: 10,
    lineHeight: 15,
    color: colors.muted,
    textAlign: "center",
    paddingHorizontal: space(4),
  },
  recent: { paddingHorizontal: space(5), marginTop: space(7) },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space(2.5),
  },
  recentTitle: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.8,
    color: colors.muted,
  },
  recentCount: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
    color: colors.accent,
  },
  recentRow: {
    backgroundColor: colors.glassStrong,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space(3),
    paddingVertical: space(2.5),
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: space(2),
    borderRadius: radius.image,
  },
  recentLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2.5),
    flex: 1,
  },
  recentCopy: { flex: 1 },
  stamp: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderColor: "rgba(185, 81, 62, 0.22)",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.stampFill,
  },
  stampText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    letterSpacing: 1.2,
    color: colors.primaryAction,
  },
  recentMain: {
    fontFamily: fonts.bodySemibold,
    fontSize: 14,
    color: colors.text,
  },
  recentWhen: {
    fontFamily: fonts.body,
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
  },
  chev: { color: colors.mutedSoft, fontSize: 20, marginLeft: space(2) },
  historyToggleGlass: {
    borderRadius: radius.image,
    marginTop: space(0.5),
  },
  historyToggle: {
    minHeight: 44,
    paddingHorizontal: space(3),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(1.5),
  },
  historyTogglePressed: {
    backgroundColor: colors.menuLocaleFill,
  },
  historyToggleText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: colors.primaryAction,
  },
  historyToggleIcon: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 15,
    color: colors.primaryAction,
  },
  historyToggleIconOpen: { transform: [{ rotate: "180deg" }] },
  appearanceControl: {
    marginHorizontal: space(5), marginTop: space(4), minHeight: 44,
    paddingHorizontal: space(3), paddingVertical: space(2), gap: space(2),
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderWidth: 1, borderColor: colors.line, borderRadius: radius.image,
    backgroundColor: colors.glassStrong,
  },
  appearanceLabel: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 12 },
  appearanceValue: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, flexShrink: 1, textAlign: "right" },
  bugLink: {
    fontFamily: fonts.body,
    fontSize: 10,
    color: colors.muted,
    textAlign: "center",
    textDecorationLine: "underline",
    marginTop: space(5),
  },
  loading: {
    flex: 1,
    backgroundColor: "transparent",
    paddingHorizontal: space(5),
  },
  loadingTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: space(3),
    marginBottom: space(5),
  },
  cancelScan: {
    fontFamily: fonts.bodySemibold,
    fontSize: 13,
    color: colors.muted,
  },
  reading: { alignSelf: "center", width: "100%", maxWidth: 420, alignItems: "center", paddingHorizontal: 0 },
  readingTitle: { fontFamily: fonts.bodyBold, fontSize: 24, lineHeight: 32, alignSelf: "flex-start", color: colors.text, marginTop: 4 },
  readingLanguage: { fontFamily: fonts.bodyMedium, fontSize: 16, color: colors.muted, marginTop: 5, alignSelf: "flex-start" },
  readingTrack: { flexDirection: "row", height: 5, width: "100%", borderRadius: 3, overflow: "hidden", marginTop: 6, marginBottom: 14 },
  readingTime: { fontFamily: fonts.body, color: colors.muted, fontSize: 14 },
  fastScanHomeLabel: { color: colors.muted, fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 17, marginTop: space(2), marginLeft: space(2) },
  fastScanTip: { gap: space(1), marginTop: space(3), borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingTop: space(2) },
  fastScanTipTitle: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 13, lineHeight: 18 },
  fastScanTipBody: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  fastScanTipAction: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  fastScanTipLink: { color: colors.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space(5),
    paddingTop: space(3),
    paddingBottom: space(8),
    maxHeight: "80%",
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    alignSelf: "center",
    marginBottom: space(4),
  },
  modalEyebrow: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.8,
    color: colors.accent,
  },
  modalTitle: {
    fontFamily: fonts.display,
    fontSize: 29,
    color: colors.text,
    marginBottom: space(2),
  },
  modalSub: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
    marginTop: -space(1),
    marginBottom: space(2),
  },
  langRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: space(3),
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  langRowText: {
    fontFamily: fonts.body,
    fontSize: 15,
    color: colors.text,
  },
  langRowActive: { fontFamily: fonts.bodySemibold, color: colors.accentStrong },
  langCheck: { width: 26, alignItems: "center" },
  langCheckText: { color: colors.accentStrong, fontFamily: fonts.bodyBold, fontSize: 18 },
  currencyRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: space(2.5),
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  currencyIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(3),
  },
  currencySymbol: {
    width: 40,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  currencySymbolActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentWash,
  },
  currencySymbolText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: colors.muted,
  },
  currencySymbolTextActive: { color: colors.accentStrong },
  currencyCode: {
    fontFamily: fonts.bodySemibold,
    fontSize: 14,
    color: colors.text,
  },
  currencyName: {
    fontFamily: fonts.body,
    fontSize: 10,
    color: colors.muted,
    marginTop: 1,
  },
});
