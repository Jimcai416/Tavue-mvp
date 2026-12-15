import Paper from "../components/Paper";
import { reviewedName } from "../lib/earlyMenu";
import { scanDiagnostics } from "../lib/api";
import { useReducedMotion } from "../lib/useReducedMotion";
import { useAdaptiveLayout } from "../components/AdaptiveLayout";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { NativeResultFilter } from "../components/nativeStatusInsets";
import {
  ActionSheetIOS,
  Alert,
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import DishCard from "../components/DishCard";
import DishDetailSheet from "../components/DishDetailSheet";
import AccountSignInSheet from "../components/AccountSignInSheet";
import DraggableSheet from "../components/DraggableSheet";
import { menuAudit } from "../lib/menuAudit";
import { useDishPhotoJob, usePrioritizeDishPhoto } from "../components/GeneratedDishPhoto";
import GlassSurface, { EdgeGlass, scrollGlassOpacity } from "../components/GlassSurface";
import OrderSheet from "../components/OrderSheet";
import OrderCart, { OrderLine, orderTotals, originalOrderTotal, type ServerOrder } from "../components/OrderCart";
import { getUiLanguage, LANGUAGES, useT } from "../lib/i18n";
import { dietaryLabel } from "../lib/dietaryLabels";
import {
  CURRENCIES,
  convertedPriceForDish,
  displayCurrencyForResult,
  formatMoney,
  getCurrencySymbol,
  getOriginalPricesOnly,
} from "../lib/currency";
import { track } from "../lib/analytics";
import { Dish, ScanResult } from "../types";
import {
  EMPTY_FOOD_PROFILE,
  FoodProfile,
  getFoodProfile,
  hasFoodProfile as profileIsSet,
  dietaryFit,
  isForYou,
  isPlantForward,
  riskFlags,
} from "../lib/preferences";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useThemeStyles } from "../appearance";
import { saveOrderFromCart } from "../lib/orders";
import type { TranslationProgress } from "../lib/menuTranslationBatches";
import {
  getInstalledMenuTranslationStatus, hasInstalledMenuTranslation, prepareInstalledMenuTranslation, previewEnglishNames,
} from "../lib/installedMenuTranslation";
import { offlineMenuLanguageCopy } from "../lib/offlineMenuLanguageCopy";
import { cuisineTitle, polishMenuCopy } from "../lib/savedMenuCopy";
import { mergePrintedNotes, presentTranslatedCopy, printedSourceLanguage } from "../lib/printedMenuCopy";
import {
  canTranslateSavedMenu, menuLanguageCopy, originalMenuCopy, ORIGINAL_MENU, pickDishCopy,
  readSavedMenuLanguage, saveMenuLanguage, translateSavedMenu, type SavedLanguageView,
} from "../lib/savedMenuLanguage";

type Filter = "all" | "forYou" | "askDiet" | "recommended" | "vegetarian" | "spicy";
const RESULTS_HEADER_HEIGHT = 68;

function dishKey(dish: Dish): string {
  return [dish.category, dish.original_name, dish.price].filter(Boolean).join("::");
}

function matchesFilter(dish: Dish, filter: Filter, profile: FoodProfile): boolean {
  if (filter === "forYou") return isForYou(dish, profile);
  if (filter === "askDiet") return showDietFit(dish, profile) === "ask";
  if (filter === "recommended") {
    return !!dish.worth_it || dish.flags.includes("house_special");
  }
  if (filter === "vegetarian") {
    return dish.flags.includes("vegetarian") || dish.flags.includes("vegan");
  }
  if (filter === "spicy") {
    return dish.spice_level > 0 || dish.flags.includes("spicy");
  }
  return true;
}

function showDietFit(dish: Dish, profile: FoodProfile) {
  const fit = dietaryFit(dish, profile);
  return fit === "possible" && profile.allergens.length ? null : fit;
}

export default function ResultsScreen({
  result, live,
  savedScan,
  filterRequest = 0,
  offerFastScan = false,
  onFastScanOfferConsumed,
  onBack,
  onPresentServer,
}: {
  result: ScanResult;
  live?: { language: string; cancel: () => void };
  savedScan?: { id: string; language: string };
  filterRequest?: number;
  offerFastScan?: boolean;
  onFastScanOfferConsumed?: () => void;
  onBack?: () => void;
  onPresentServer?: (order: ServerOrder) => void;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const reduceMotion = useReducedMotion();
  const photoJob = useDishPhotoJob();
  const pendingPhotos = photoJob?.pending ?? 0;
  const insets = useSafeAreaInsets();
  const { contentWidth } = useAdaptiveLayout();
  const columns = contentWidth >= 700 ? 2 : 1;
  const prioritizePhoto = usePrioritizeDishPhoto();
  const [selected, setSelected] = useState<Dish | null>(null);
  const [serverDish, setServerDish] = useState<Dish | null>(null);
  const [order, setOrder] = useState<OrderLine[]>([]);
  const [showCart, setShowCart] = useState(false);
  const [showFastScanSignIn, setShowFastScanSignIn] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const nativeFilter = useContext(NativeResultFilter);
  const previousFilterRequest = React.useRef(filterRequest);
  const [languageView, setLanguageView] = useState<SavedLanguageView | null>(null);
  const [languageReady, setLanguageReady] = useState(false);
  const [languageExpanded, setLanguageExpanded] = useState(false);
  const [offlineOffer, setOfflineOffer] = useState<{ code: string; phase: "checking" | "supported" | "unsupported" | "downloading" | "incomplete" } | null>(null);
  const offlineRequest = React.useRef(0);
  // Interim names are display-only. Cart, detail, history and provider
  // identity stay bound to the last complete translation until commit.
  const [incomingNames, setIncomingNames] = useState<Map<Dish, string> | null>(null);
  const [languagePending, setLanguagePending] = useState<({ code: string } & TranslationProgress) | null>(null);
  const [languageError, setLanguageError] = useState<{ code: string; forceOnline: boolean } | null>(null);
  const [languageTiming, setLanguageTiming] = useState<{ route: "iphone" | "cloud"; seconds: string; fallbackReason?: "missing_languages" | "unsupported" | "timed_out" | "engine_failure" } | null>(null);
  const translationAbort = React.useRef<AbortController | null>(null);
  const savedId = savedScan?.id;
  const savedLanguage = savedScan?.language || live?.language || "English";
  const choice = languageView?.choice || savedLanguage;
  const compactScan = result.details_pending === true;
  const printedSource = compactScan ? printedSourceLanguage(result.menu_language) ?? "" : savedLanguage;
  const [baseNotes, setBaseNotes] = useState<{ dishes: Dish[]; values: Map<number, string> } | null>(null);
  const [localNames, setLocalNames] = useState<Map<Dish, string> | null>(null);
  // Recover English-only rows for Chinese readers without another cloud scan.
  // Bind translations to original objects, including duplicate steak names.
  useEffect(() => {
    setLocalNames(null);
    if (!languageReady || choice !== savedLanguage || !hasInstalledMenuTranslation ||
        !choice.startsWith("Chinese (") || printedSourceLanguage(result.menu_language) !== "English") return;
    const missing = result.dishes.filter(dish => !reviewedName(dish.original_name, choice) &&
      (!dish.translated_name?.trim() || dish.translated_name.trim() === dish.original_name.trim()));
    if (!missing.length) return;
    const controller = new AbortController();
    const recovered = new Map<Dish, string>();
    void (async () => {
      for (let i = 0; i < missing.length; i += 16) {
        const batch = missing.slice(i, i + 16);
        const labels = await previewEnglishNames(batch.map(d => d.original_name), choice, controller.signal);
        if (controller.signal.aborted || !labels) return;
        labels.forEach((label, j) => {
          if (/[一-鿿]/u.test(label)) recovered.set(batch[j], label);
        });
        if (recovered.size) setLocalNames(new Map(recovered));
      }
    })().catch(() => { /* Keep original titles when the device translator is offline. */ });
    return () => controller.abort();
  }, [languageReady, result.dishes, result.menu_language, choice, savedLanguage]);
  const languageLabels = menuLanguageCopy(getUiLanguage());
  const offlineCopy = offlineMenuLanguageCopy(getUiLanguage());
  const cloudAvailable = !!process.env.EXPO_PUBLIC_TAVUE_MENU_TRANSLATION_ORIGIN;

  useEffect(() => {
    if (previousFilterRequest.current !== filterRequest) {
      previousFilterRequest.current = filterRequest;
      setLanguageExpanded(false);
      setOfflineOffer(null);
      setFilterOpen(true);
    }
  }, [filterRequest]);

  useEffect(() => {
    if (!savedId) return;
    let live = true;
    void readSavedMenuLanguage(savedId, result.dishes.length, compactScan ? result.dishes : undefined).then(stored => {
      if (!live) return;
      const translated = stored?.translated ?? {};
      const choice = stored?.choice;
      setLanguageView({
        choice: choice && (choice === ORIGINAL_MENU || choice === savedLanguage || translated[choice]) ? choice : savedLanguage,
        translated,
      });
      setLanguageReady(true);
    });
    return () => {
      live = false;
      ++offlineRequest.current;
      translationAbort.current?.abort();
      translationAbort.current = null;
    };
  }, [savedId, savedLanguage, result.dishes, compactScan]);

  // First paint uses the original printed copy. Localize the short notes in
  // the background, independent of photos, and retain the scan's dish names.
  useEffect(() => {
    if (!savedId || !languageReady || choice !== savedLanguage || !compactScan ||
      printedSource === savedLanguage || !canTranslateSavedMenu) return;
    const indices = result.dishes.flatMap((dish, index) => dish.printed_note?.trim() ? [index] : []);
    if (!indices.length) return;
    const notes = indices.map(index => ({ ...result.dishes[index], menu_addons: [] }));
    const key = savedId + ":printed-notes";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    void (async () => {
      const stored = await readSavedMenuLanguage(key, notes.length, notes);
      if (controller.signal.aborted) return;
      const cached = stored?.translated[savedLanguage];
      let partial = new Map<number, string>();
      const rows = cached ?? (await translateSavedMenu(
        notes, printedSource, savedLanguage, controller.signal, undefined, {
          compact: true,
          onBatch(start, batch) {
            if (controller.signal.aborted) return;
            partial = mergePrintedNotes(partial, indices, start, batch);
            setBaseNotes({ dishes: result.dishes, values: partial });
          },
        })).rows;
      if (controller.signal.aborted) return;
      setBaseNotes({ dishes: result.dishes, values: mergePrintedNotes(new Map(), indices, 0, rows) });
      if (!cached) void saveMenuLanguage(key, { choice: savedLanguage, translated: { [savedLanguage]: rows } }).catch(() => {});
    })().catch(() => { /* Keep clearly sourced original text if translation is unavailable. */ })
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [savedId, languageReady, choice, savedLanguage, compactScan, printedSource, result.dishes]);

  function closeFilters() {
    ++offlineRequest.current;
    setOfflineOffer(null);
    setFilterOpen(false);
  }

  function openFilters(expandLanguage = false) {
    setLanguageExpanded(expandLanguage);
    setFilterOpen(true);
  }

  const languageLabel = (code: string) => code === ORIGINAL_MENU ? languageLabels.original
    : LANGUAGES.find(item => item.code === code)?.label ?? (code || languageLabels.saved);
  const languageOptions = useMemo(() => Array.from(new Set([ORIGINAL_MENU, savedLanguage, ...LANGUAGES.map(item => item.code)])), [savedLanguage]);

  function cancelTranslation() {
    const request = translationAbort.current;
    translationAbort.current = null;
    request?.abort();
    setIncomingNames(null);
    setLanguagePending(null);
  }

  async function chooseLanguage(code: string) {
    if (!savedId || !languageReady || !languageView || offlineOffer?.phase === "downloading") return;
    const local = code === ORIGINAL_MENU || code === savedLanguage || languageView.translated[code];
    if (local || code === choice || (compactScan && code === printedSource) || !hasInstalledMenuTranslation || languagePending?.code === code) {
      void applyMenuLanguage(code);
      return;
    }
    cancelTranslation();
    setLanguageError(null);
    const request = ++offlineRequest.current;
    setOfflineOffer({ code, phase: "checking" });
    const status = await getInstalledMenuTranslationStatus(printedSource, code).catch(() => "unavailable");
    if (request !== offlineRequest.current) return;
    if (status === "supported" || status === "unsupported") {
      setOfflineOffer({ code, phase: status });
    } else {
      void applyMenuLanguage(code);
    }
  }

  async function acceptOfflineDownload(code: string) {
    if (offlineOffer?.phase === "downloading") return;
    const request = ++offlineRequest.current;
    setOfflineOffer({ code, phase: "downloading" });
    const status = await prepareInstalledMenuTranslation(printedSource, code, { title: offlineCopy.download, message: offlineCopy.offlinePrompt, close: t("closeLabel") }).catch(() => "unavailable");
    if (request !== offlineRequest.current) return;
    if (status === "installed") void applyMenuLanguage(code);
    else setOfflineOffer({ code, phase: status === "unsupported" ? "unsupported" : "incomplete" });
  }

  async function applyMenuLanguage(code: string, forceOnline = false) {
    if (!savedId || !languageReady || !languageView) return;
    if (languagePending?.code === code) { closeFilters(); return; }
    cancelTranslation();
    closeFilters();
    setLanguageError(null);
    setLanguageTiming(null);
    if (code === choice) return;
    const cached = languageView.translated[code];
    if (code === ORIGINAL_MENU || code === savedLanguage || cached) {
      const next = { ...languageView, choice: code };
      setLanguageView(next);
      void saveMenuLanguage(savedId, next).catch(() => {});
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    translationAbort.current = controller;
    setLanguagePending({ code, completed: 0, total: 0 });
    const startedAt = Date.now();
    try {
      const translated = await translateSavedMenu(result.dishes, printedSource, code, controller.signal, progress => {
        if (translationAbort.current === controller) setLanguagePending({ code, ...progress });
      }, { forceOnline, compact: compactScan, onBatch: (start, rows) => {
        if (controller.signal.aborted || translationAbort.current !== controller) return;
        setIncomingNames(previous => {
          const next = new Map(previous);
          rows.forEach((row, i) => next.set(result.dishes[start + i], row.translated_name));
          return next;
        });
      } });
      if (translationAbort.current !== controller) return;
      if (controller.signal.aborted) throw new Error("Translation timed out");
      const next = { choice: code, translated: { ...languageView.translated, [code]: translated.rows } };
      setLanguageView(next);
      if (process.env.EXPO_PUBLIC_APP_ENV === "testflight-accounts"
        && process.env.EXPO_PUBLIC_TAVUE_INSTALLED_MENU_TRANSLATION === "1" && translated.route !== "original") {
        setLanguageTiming({ route: translated.route, fallbackReason: translated.fallbackReason, seconds: ((Date.now() - startedAt) / 1000).toFixed(1) });
      }
      void saveMenuLanguage(savedId, next).catch(() => {});
    } catch {
      if (translationAbort.current === controller) {
        controller.abort();
        setLanguageError({ code, forceOnline });
      }
    } finally {
      clearTimeout(timer);
      if (translationAbort.current === controller) {
        translationAbort.current = null;
        setIncomingNames(null);
        setLanguagePending(null);
      }
    }
  }

  const pendingTitle = languagePending
    ? [languageLabels.wait, languageLabel(languagePending.code), languagePending.total > 1
      ? (languagePending.completed + "/" + languagePending.total) : ""].filter(Boolean).join(" · ")
    : "";

  function renderLanguageStatus() {
    return languagePending ? (
      <View style={styles.languageStatus} testID="tavue.results.language.pending">
        <ActivityIndicator size="small" color={styles.filterCheck.color} />
        <View style={styles.languageStatusCopy} accessibilityLiveRegion="polite">
          <Text style={styles.compactFilterLabel}>{pendingTitle}</Text>
          <Text style={styles.languageStatusHint}>{languageLabels.background}</Text>
        </View>
        <Pressable style={styles.languageStatusAction} accessibilityRole="button" onPress={cancelTranslation}>
          <Text style={styles.filterCheck}>{languageLabels.cancel}</Text>
        </Pressable>
      </View>
    ) : languageError ? (
      <View style={styles.languageStatus} testID="tavue.results.language.error">
        <Text accessibilityRole="alert" style={[styles.languageStatusCopy, styles.compactFilterLabel]}>{languageLabels.error}</Text>
        <Pressable style={styles.languageStatusAction} accessibilityRole="button" onPress={() => void applyMenuLanguage(languageError.code, languageError.forceOnline)}>
          <Text style={styles.filterCheck}>{languageLabels.retry}</Text>
        </Pressable>
      </View>
    ) : languageTiming ? (
      <View style={styles.languageStatus} testID="tavue.results.language.timing">
        <Text accessibilityLiveRegion="polite" style={[styles.languageStatusCopy, styles.languageStatusHint]}>
          {languageLabels[languageTiming.route]} · {languageTiming.seconds}s{languageTiming.fallbackReason ? (" · " + offlineCopy[languageTiming.fallbackReason]) : ""}
        </Text>
        <Pressable style={styles.languageStatusAction} accessibilityRole="button" onPress={() => setLanguageTiming(null)}>
          <Text style={styles.filterCheck}>{t("done")}</Text>
        </Pressable>
      </View>
    ) : null;
  }

  const { displayDishes, displayGroups } = useMemo(() => {
    const dishes = new Map<Dish, Dish>();
    const groups = new Map<string, string>();
    const copies = choice === savedLanguage ? undefined : languageView?.translated[choice];
    result.dishes.forEach((dish, index) => {
      const candidate = copies?.[index];
      const copy = choice === ORIGINAL_MENU ? originalMenuCopy(dish) : candidate && polishMenuCopy(candidate, dish, choice);
      const reviewed = reviewedName(dish.original_name, choice) ?? (choice === savedLanguage ? localNames?.get(dish) : undefined);
      if (!copy) {
        const source = dish.category?.trim();
        const heading = polishMenuCopy(dish, dish, choice).category;
        if (source && heading) groups.set(source, heading);
        const note = choice === savedLanguage && baseNotes?.dishes === result.dishes ? baseNotes.values.get(index) : undefined;
        if (note || reviewed) dishes.set(dish, { ...dish,
          ...(note ? {printed_note_translated: note} : {}),
          ...(reviewed ? {translated_name:reviewed} : {}) });
        return;
      }
      const sourceGroup = dish.category?.trim();
      const label = copy.category?.trim();
      if (sourceGroup && label && !groups.has(sourceGroup)) groups.set(sourceGroup, label);
      dishes.set(dish, presentTranslatedCopy(dish, pickDishCopy(reviewed ? {...copy,translated_name:reviewed} : copy)));
    });
    return { displayDishes: dishes, displayGroups: groups };
  }, [choice, savedLanguage, languageView, result.dishes, baseNotes, localNames]);

  const presentedDish = (dish: Dish) => displayDishes.get(dish) ?? dish;
  const presentedGroup = (group: string) => displayGroups.get(group) ?? group;
  const cartDisplay = useMemo(() => order.map(line => {
    const copy = displayDishes.get(line.dish);
    return copy ? { ...line, dish: { ...line.dish, translated_name: copy.translated_name } } : line;
  }), [order, displayDishes]);
  const sourceLabel = printedSourceLanguage(result.menu_language) || result.menu_language || t("unknownLanguage");
  const timing = scanDiagnostics.get(result);
  const mode = timing?.find(line => /^(?:fast$|standard|compact-|text-first)/.test(line));
  const routeLabel = mode?.startsWith("standard") ? "Standard" : mode === "compact-fallback" ? "Retry" : mode ? "Fast" : "";
  const compact = Platform.OS === "ios";
  const headerHeight = compact ? 58 : RESULTS_HEADER_HEIGHT;
  const [category, setCategory] = useState<string | null>(null);
  useEffect(() => {
    if (!live && category && !result.dishes.some(d => d.category?.trim() === category)) setCategory(null);
  }, [live, category, result.dishes]);
  const [foodProfile, setFoodProfile] = useState<FoodProfile>(EMPTY_FOOD_PROFILE);
  const savedOrderId = React.useRef<string | null>(null);
  const scrollY = React.useRef(new Animated.Value(0)).current;
  const topGlassOpacity = Platform.OS === "ios"
    ? scrollGlassOpacity(scrollY)
    : scrollY.interpolate({ inputRange: [0, 14, 62], outputRange: [0, 0.7, 1], extrapolate: "clamp" });
  const handleScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: Platform.OS === "ios" },
  ), [scrollY]);
  const [manual, setManual] = useState<{menu:ScanResult; code:string} | null>(null);
  const sourceCurrency = result.currency || (manual?.menu===result ? manual.code : null);
  function selectCurrency() {
    const options = CURRENCIES.map(c=>c.code+"  "+c.symbol);
    ActionSheetIOS.showActionSheetWithOptions({
      title:t("sourceCurrency"), options:[...options,t("cancelScan")], cancelButtonIndex:options.length
    }, index => { if (CURRENCIES[index]) setManual({menu:result,code:CURRENCIES[index].code}); });
  }
  const displayCurrency = displayCurrencyForResult(result);
  const showConverted = !(manual?.menu===result) && !(compact && getOriginalPricesOnly()) && (!sourceCurrency || sourceCurrency !== displayCurrency);
  useEffect(() => { void getFoodProfile().then(setFoodProfile); }, []);
  const hasFoodProfile = profileIsSet(foodProfile);
  const hasUncertainDiet = result.dishes.some(dish => showDietFit(dish, foodProfile) === "ask");

  const categories = useMemo(() => {
    const names: string[] = [];
    for (const dish of result.dishes) {
      const name = dish.category?.trim();
      if (name && !names.includes(name)) names.push(name);
    }
    return names;
  }, [result.dishes]);

  const sections = useMemo(() => {
    const grouped = new Map<string, Dish[]>();
    const fallback = t("allDishes");

    result.dishes
      .filter((dish) => matchesFilter(dish, filter, foodProfile))
      .filter((dish) => !category || dish.category?.trim() === category)
      .forEach((dish) => {
        const title = dish.category?.trim() || fallback;
        grouped.set(title, [...(grouped.get(title) || []), dish]);
      });

    return Array.from(grouped, ([title, dishes]) => ({
      title, count: dishes.length,
      data: (() => {
        const ranked = filter === "forYou" && foodProfile.diet === "flexitarian"
          ? [...dishes].sort((a,b) => Number(isPlantForward(b)) - Number(isPlantForward(a)))
          : dishes;
        return Array.from({ length: Math.ceil(ranked.length / columns) }, (_, i) => ranked.slice(i * columns, (i + 1) * columns));
      })(),
    }));
  }, [category, filter, foodProfile, result.dishes, t, columns]);

  const count = order.reduce((total, line) => total + line.qty, 0);
  const totals = orderTotals(order);
  const dockTotal = compact
    ? originalOrderTotal(order, sourceCurrency ?? undefined) ??
      (showConverted && totals.converted > 0 ? "≈ " + formatMoney(totals.converted, displayCurrency) : "—")
    : (totals.converted > 0 ? formatMoney(totals.converted, displayCurrency) : "—");
  const currencyLabel = sourceCurrency && sourceCurrency !== displayCurrency && showConverted
    ? sourceCurrency + " · ≈ " + displayCurrency : sourceCurrency ?? (showConverted && result.dishes.some(d => convertedPriceForDish(d)) ? "≈ " + displayCurrency : "");

  function qtyOf(dish: Dish): number {
    return order.find((line) => dishKey(line.dish) === dishKey(dish))?.qty ?? 0;
  }

  function addToOrder(dish: Dish, source: "card" | "detail" = "card") {
    void track("order_item_added", { source });
    setOrder((current) => {
      const index = current.findIndex((line) => dishKey(line.dish) === dishKey(dish));
      if (index === -1) return [...current, { dish, qty: 1 }];
      const next = [...current];
      next[index] = { ...next[index], qty: next[index].qty + 1 };
      return next;
    });
  }

  function removeFromOrder(dish: Dish) {
    setOrder((current) =>
      current
        .map((line) =>
          dishKey(line.dish) === dishKey(dish)
            ? { ...line, qty: line.qty - 1 }
            : line
        )
        .filter((line) => line.qty > 0)
    );
  }

  async function saveShownOrder() {
    void track("order_server_view_opened");
    try {
      const saved = await saveOrderFromCart({
        existingOrderId: savedOrderId.current,
        result,
        lines: order,
      });
      savedOrderId.current = saved.id;
      void track("order_saved", { source: "detail", dishCount: saved.lines.length });
      return true;
    } catch {
      return false;
    }
  }

  const filters: Array<{ id: Filter; label: string }> = [
    { id: "all", label: t("filterAll") },
    ...(hasFoodProfile ? [{ id: "forYou" as Filter, label: t("filterForYou") }] : []),
    ...(hasUncertainDiet ? [{ id: "askDiet" as Filter, label: dietaryLabel(getUiLanguage(), "askFilter") }] : []),
    { id: "recommended", label: t("filterRecommended") },
    { id: "vegetarian", label: t("filterVegetarian") },
    { id: "spicy", label: t("filterSpicy") },
  ];

  return (
    <View style={styles.container}>
      <Paper />
      <Animated.SectionList<Dish[]>
        sections={sections}
        extraData={incomingNames ?? displayDishes}
        keyExtractor={(row, index) => index + "-" + dishKey(row[0])}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.listContent,
          {
            paddingTop: insets.top + headerHeight,
            paddingBottom:
              insets.bottom + (count > 0 ? space(27) : space(8)),
          },
        ]}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        scrollIndicatorInsets={{
          top: insets.top + headerHeight,
          bottom: insets.bottom + (count > 0 ? space(22) : 0),
        }}
        ListHeaderComponent={
          <View>
            {live ? <View testID="tavue.menu.live" style={styles.compactMeta}>
              <ActivityIndicator size="small" />
              <Text style={[styles.compactMetaText, {marginHorizontal: 10}]}>{t("readingMenu")}…</Text>
              <Pressable accessibilityRole="button" onPress={live.cancel} hitSlop={10}
                style={{minHeight:44,justifyContent:"center"}}>
                <Text style={styles.compactFilterLabel}>{t("cancelScan")}</Text>
              </Pressable>
            </View> : compact ? <View style={styles.compactMeta}>
              <Pressable style={{flex:1,minHeight:44,justifyContent:"center"}} disabled={!!result.currency}
                accessibilityRole={result.currency ? "text" : "button"} onPress={selectCurrency}>
              <Text style={[styles.compactMetaText,{flex:0}]}
                accessibilityLabel={t("translatedFrom") + " " + sourceLabel + ", " + t("pricesIn") + " " + currencyLabel}>
                {[sourceLabel, result.currency ? currencyLabel : (sourceCurrency || t("sourceCurrency"))+" ▾"].filter(Boolean).join(" · ")}
              </Text>
              </Pressable>
              {timing && <Pressable testID="tavue.scan.timing" accessibilityRole="button"
                onPress={() => Alert.alert("Tavue · Scan", timing.join("\n"), [
                  { text: "Menu & photos", onPress: () => Alert.alert("Tavue · Menu", menuAudit(result.dishes, photoJob)) },
                  { text: "OK" },
                ])}
                style={{minHeight:44,justifyContent:"center",paddingHorizontal:10}}>
                <Text style={styles.timingText}>
                  {routeLabel ? routeLabel + " · " : ""}{timing.find(line => line.startsWith("Total · "))?.slice(8) || "Scan"} ›
                </Text>
              </Pressable>}
              {!nativeFilter && <Pressable testID="tavue.results.filter" accessibilityRole="button" accessibilityState={{ expanded: filterOpen }}
                accessibilityLabel={t("filterTitle") + (hasFoodProfile ? ". " + t("profileActive") : "")}
                onPress={() => openFilters()} style={styles.compactFilterButton}>
                <Text style={styles.compactFilterLabel}>☷  {t("filterTitle")}</Text>
                {(filter !== "all" || hasFoodProfile) && <View style={styles.filterDot} />}
              </Pressable>}
            </View> : <View style={styles.menuMeta}>
              <View style={styles.menuMetaBlock}>
                <Text style={styles.menuMetaLabel}>{t("translatedFrom")}</Text>
                <Text style={styles.menuMetaValue}>
                  {sourceLabel}
                  {sourceCurrency ? ` · ${sourceCurrency}` : ""}
                </Text>
              </View>
              <View style={styles.menuMetaPrice}>
                <Text style={styles.menuMetaLabel}>{t("pricesIn")}</Text>
                <Text style={styles.menuMetaValue}>
                  {getCurrencySymbol(displayCurrency)} {displayCurrency}
                </Text>
              </View>
            </View>}


            {offerFastScan && <Pressable accessibilityRole="button" testID="tavue.results.fast-scan-sign-in"
              onPress={() => { onFastScanOfferConsumed?.(); setShowFastScanSignIn(true); }}
              style={styles.inlineLanguage}>
              <Text style={styles.compactFilterLabel}>{t("fastScanSignInNext")} ›</Text>
            </Pressable>}
            {savedId && <Pressable accessibilityRole="button" onPress={() => openFilters(true)} style={styles.inlineLanguage}>
              <Text style={styles.compactFilterLabel}>{languageLabels.title} · {languageLabel(choice)}</Text>
            </Pressable>}
            {!filterOpen && (languagePending || languageError || languageTiming) && <View style={styles.inlineLanguageStatus}>{renderLanguageStatus()}</View>}
            <View style={[styles.safetyBanner, compact && styles.compactSafety]}>
              <View style={styles.safetyIcon}>
                <Text style={styles.safetyIconText}>AI</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.safetyText}>{t("allergensNote")}</Text>
                {pendingPhotos > 0 && <Text style={styles.safetyText}>{t("generatingDishPhotos")} · {pendingPhotos}</Text>}
              </View>
            </View>
            {!compact && hasFoodProfile && (
              <Pressable style={styles.profileBanner} onPress={() => setFilter("forYou")}>
                <View style={styles.profileMark}><Text style={styles.profileMarkText}>♡</Text></View>
                <View style={styles.profileCopy}>
                  <Text style={styles.profileTitle}>{t("profileActive")}</Text>
                  <Text style={styles.profileText}>{t("profileActiveSub")}</Text>
                </View>
                <Text style={styles.profileArrow}>›</Text>
              </Pressable>
            )}

            {!compact && <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              {filters.map((item) => {
                const active = item.id === filter;
                return (
                  <Pressable
                    key={item.id}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setFilter(item.id)}
                  >
                    <Text style={[styles.filterText, active && styles.filterTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>}

            {categories.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryRow}
              >
                <Pressable
                  style={[styles.categoryChip, !category && styles.categoryChipActive]}
                  onPress={() => setCategory(null)}
                >
                  <Text
                    style={[
                      styles.categoryText,
                      !category && styles.categoryTextActive,
                    ]}
                  >
                    {t("allSections")}
                  </Text>
                </Pressable>
                {categories.map((name) => {
                  const active = name === category;
                  return (
                    <Pressable
                      key={name}
                      style={[styles.categoryChip, active && styles.categoryChipActive]}
                      onPress={() => setCategory(active ? null : name)}
                    >
                      <Text
                        style={[
                          styles.categoryText,
                          active && styles.categoryTextActive,
                        ]}
                      >
                        {presentedGroup(name)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={[styles.sectionHeader, compact && styles.compactSection]}>
            <Text style={styles.sectionTitle}>{presentedGroup(section.title)}</Text>
            <Text style={styles.sectionCount}>
              {section.count} {t("items")}
            </Text>
          </View>
        )}
        renderItem={({ item: row }) => (
          <View style={{ flexDirection: "row" }}>
            {row.map((item, position) => (
              <View key={position + "-" + dishKey(item)} style={{ width: `${100 / columns}%` }}>
                <DishCard menuCurrency={sourceCurrency} dish={presentedDish(item)} interimName={incomingNames?.get(item)} photoDish={item} originalOnly={choice === ORIGINAL_MENU} personalRisk={riskFlags(item, foodProfile).length > 0} dietFit={showDietFit(item, foodProfile)}
                  onPress={live ? undefined : () => { void track("dish_detail_opened", { source: "card" }); setSelected(item); prioritizePhoto(item); }}
                  onAdd={live ? undefined : () => addToOrder(item, "card")}
                  convertedPrice={showConverted ? convertedPriceForDish(item) : null} qty={qtyOf(item)} />
              </View>
            ))}
          </View>
        )}
        ListFooterComponent={live ? <View style={{paddingVertical:16}}>
          <ActivityIndicator size="small" />
        </View> : null}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>
              {result.dishes.length ? t("nothingMatches") : t("noDishes")}
            </Text>
            {result.dishes.length > 0 && (
              <Text style={styles.emptyBody}>{t("tryAnotherFilter")}</Text>
            )}
            <Pressable
              style={styles.resetFilters}
              onPress={() => {
                setFilter("all");
                setCategory(null);
              }}
            >
              <Text style={styles.resetFiltersText}>{t("clearFilters")}</Text>
            </Pressable>
          </View>
        }
      />

      <Animated.View
        pointerEvents="none"
        style={[
          styles.topMaterial,
          {
            height: insets.top + headerHeight,
            opacity: topGlassOpacity,
          },
        ]}
      >
        <EdgeGlass style={StyleSheet.absoluteFill} feathered={Platform.OS === "ios"} />
      </Animated.View>

      <View
        style={[
          styles.header,
          {
            height: insets.top + headerHeight,
            paddingTop: insets.top + space(2),
          },
        ]}
      >
        {onBack && (
          <GlassSurface style={styles.backGlass} intensity={46}>
            <Pressable style={styles.backButton} onPress={onBack} hitSlop={10}>
              <Text style={styles.backArrow}>‹</Text>
            </Pressable>
          </GlassSurface>
        )}
        <View style={styles.headerCopy}>
          {pendingTitle ? <Text style={styles.headerEyebrow} numberOfLines={1}>{pendingTitle}</Text> : null}
          <Text style={[styles.headerTitle, compact && styles.safeHeaderTitle]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
            {cuisineTitle(result.cuisine, choice) || (choice==="Chinese (Simplified)" ? "菜单" : choice==="Chinese (Traditional)" ? "菜單" : t("menuFallback"))}
          </Text>
        </View>
        <View style={styles.dishCount}>
          <Text style={styles.dishCountNumber}>{result.dishes.length}</Text>
          <Text style={styles.dishCountLabel}>{t("items")}</Text>
        </View>
      </View>

      {count > 0 && !showCart && (
        <GlassSurface
          style={[
            styles.cartDock,
            { bottom: insets.bottom + space(2) },
          ]}
          contentStyle={styles.cartDockContent}
          intensity={72}
          strong
        >
          <Pressable
            testID="tavue.cart.open"
            accessibilityRole="button"
            style={styles.cartBar}
            onPress={() => {
              void track("order_opened");
              setShowCart(true);
            }}
          >
            <View style={styles.cartCount}>
              <Text style={styles.cartCountText}>{count}</Text>
            </View>
            <View style={styles.cartCopy}>
              <Text style={styles.cartLabel}>{t("viewOrder")}</Text>

            </View>
            <Text style={styles.cartTotal}>{dockTotal}</Text>
            <Text style={styles.cartArrow}>›</Text>
          </Pressable>
        </GlassSurface>
      )}

      {(compact || !!savedId) && <Modal visible={filterOpen} animationType={reduceMotion ? "none" : "fade"} transparent onRequestClose={closeFilters}>
        <View style={styles.filterBackdrop}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("closeLabel")}
            style={StyleSheet.absoluteFill} onPress={closeFilters} />
          <DraggableSheet active={filterOpen} onClose={closeFilters}
            disabled={offlineOffer?.phase === "downloading"} handleTestID="tavue.filters.grip"
            handleStyle={styles.filterGrabber}
            style={[styles.filterSheet, { paddingBottom: Math.max(insets.bottom + 12, 24) }]}>
            <View style={styles.filterHeader}>
              <Text accessibilityRole="header" style={styles.filterHeading}>{t("filterTitle")}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t("closeLabel")} hitSlop={10}
                onPress={closeFilters} style={styles.compactFilterButton}><Text style={styles.compactFilterLabel}>×</Text></Pressable>
            </View>
            {hasFoodProfile && <Text style={styles.filterNote}>{t("profileActiveSub")}</Text>}
            <ScrollView showsVerticalScrollIndicator={false}>
              {!!savedId && <View style={styles.languageSection}>
                <Pressable testID="tavue.results.menu-language" accessibilityRole="button"
                  accessibilityState={{ expanded: languageExpanded }} style={styles.filterSheetRow}
                  onPress={() => setLanguageExpanded(expanded => !expanded)}>
                  <Text style={styles.compactFilterLabel}>{languageLabels.title}</Text>
                  <Text style={styles.filterNote}>{languageLabel(choice)}  {languageExpanded ? "⌃" : "⌄"}</Text>
                </Pressable>
                {renderLanguageStatus()}
                {!!offlineOffer && <View style={styles.offlineOffer} testID="tavue.results.offline.offer">
                  <Text style={styles.compactFilterLabel}>{languageLabel(offlineOffer.code)}</Text>
                  <Text style={styles.languageStatusHint} accessibilityLiveRegion="polite">
                    {offlineOffer.phase === "supported" ? offlineCopy.offlinePrompt :
                      offlineOffer.phase === "unsupported" ? offlineCopy.unsupported : offlineCopy[offlineOffer.phase]}
                  </Text>
                  {offlineOffer.phase !== "checking" && offlineOffer.phase !== "downloading" && <View style={styles.offlineActions}>
                    {offlineOffer.phase !== "unsupported" && <Pressable testID="tavue.results.offline.download"
                      accessibilityRole="button" onPress={() => void acceptOfflineDownload(offlineOffer.code)} style={styles.languageStatusAction}>
                      <Text style={styles.filterCheck}>{offlineCopy.download}</Text>
                    </Pressable>}
                    {cloudAvailable && <Pressable testID="tavue.results.offline.online"
                      accessibilityRole="button" onPress={() => void applyMenuLanguage(offlineOffer.code, true)} style={styles.languageStatusAction}>
                      <Text style={styles.filterCheck}>{offlineCopy.online}</Text>
                    </Pressable>}
                  </View>}
                </View>}
                {choice === ORIGINAL_MENU && <Text style={styles.filterNote}>{languageLabels.originalNote}</Text>}
                {languageExpanded && <>
                  {!canTranslateSavedMenu && <Text style={styles.filterNote}>{languageLabels.unavailable}</Text>}
                  {languageOptions.filter(code => canTranslateSavedMenu || code === ORIGINAL_MENU || code === savedLanguage || languageView?.translated[code])
                    .map(code => <Pressable key={code} accessibilityRole="radio" testID={"tavue.results.language." + code}
                      accessibilityState={{ checked: choice === code, disabled: !languageReady || offlineOffer?.phase === "downloading" }}
                      disabled={!languageReady || offlineOffer?.phase === "downloading"} style={styles.languageChoice}
                      onPress={() => void chooseLanguage(code)}>
                      <Text style={styles.compactFilterLabel}>{languageLabel(code)}</Text>
                      {choice === code && <Text style={styles.filterCheck}>✓</Text>}
                    </Pressable>)}
                </>}
              </View>}
              {filters.map(item => <Pressable key={item.id} accessibilityRole="radio"
                accessibilityState={{ checked: filter === item.id }} style={styles.filterSheetRow}
                onPress={() => { setFilter(item.id); closeFilters(); }}>
                <Text style={styles.compactFilterLabel}>{item.label}</Text>
                {filter === item.id && <Text style={styles.filterCheck}>✓</Text>}
              </Pressable>)}
            </ScrollView>
          </DraggableSheet>
        </View>
      </Modal>}

      <AccountSignInSheet visible={showFastScanSignIn} onClose={() => setShowFastScanSignIn(false)} />

      <DishDetailSheet menuCurrency={sourceCurrency}
        compactScan={result.details_pending === true}
        detailLanguage={choice}
        dish={selected ? presentedDish(selected) : null}
        photoDish={selected}
        dietFit={selected ? showDietFit(selected, foodProfile) : null}
        personalRisk={selected ? riskFlags(selected, foodProfile) : []}
        qty={selected ? qtyOf(selected) : 0}
        onAdd={() => selected && addToOrder(selected, "detail")}
        onRemove={() => selected && removeFromOrder(selected)}
        onShowServer={() => {
          setServerDish(selected);
          setSelected(null);
        }}
        onClose={() => setSelected(null)}
        showConverted={showConverted}
      />

      <OrderCart
        visible={showCart}
        lines={cartDisplay}
        displayCurrency={displayCurrency}
        menuLanguage={result.menu_language}
        menuCurrency={sourceCurrency ?? undefined}
        showConverted={showConverted}
        onAdd={(dish) => addToOrder(dish, "detail")}
        onRemove={removeFromOrder}
        onClear={() => {
          setOrder([]);
          setShowCart(false);
        }}
        onClose={() => setShowCart(false)}
        onShowServer={saveShownOrder}
        onPresentServer={onPresentServer}
      />

      <OrderSheet menuCurrency={sourceCurrency}
        dish={serverDish}
        showConverted={showConverted}
        onClose={() => setServerDish(null)}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: "transparent" },
  topMaterial: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    zIndex: 19,
  },
  header: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space(4),
    paddingBottom: space(2),
  },
  backGlass: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  backArrow: {
    fontFamily: fonts.body,
    fontSize: 29,
    lineHeight: 30,
    color: colors.text,
    marginTop: -2,
  },
  headerCopy: { flex: 1, paddingHorizontal: space(3) },
  headerEyebrow: {
    fontFamily: fonts.mono,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.accent,
  },
  headerTitle: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 27,
    color: colors.text,
  },
  dishCount: { alignItems: "flex-end" },
  dishCountNumber: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.text,
  },
  dishCountLabel: {
    fontFamily: fonts.body,
    fontSize: 8,
    color: colors.muted,
    textTransform: "uppercase",
  },
  listContent: { paddingBottom: space(8) },
  safeHeaderTitle: { lineHeight: 33, marginTop: -1 },
  compactMeta: { flexDirection: "row", paddingHorizontal: space(5), alignItems: "center", minHeight: 37, gap: 8 },
  timingText: { fontFamily: fonts.bodySemibold, color: colors.accentStrong, fontSize: 15 },
  compactMetaText: { flex: 1, color: colors.muted, fontFamily: fonts.bodyMedium, fontSize: 12, paddingVertical: 4 },
  compactFilterButton: {
    flexDirection: "row", alignItems: "center", minHeight: 44, gap: 5, paddingHorizontal: 10,
    borderRadius: radius.pill, backgroundColor: colors.controlGlass,
  },
  compactFilterLabel: { color: colors.text, fontSize: 13, fontFamily: fonts.bodySemibold, flexShrink: 1 },
  inlineLanguage: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", marginHorizontal: space(5) },
  languageSection: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, marginBottom: space(2) },
  offlineOffer: { backgroundColor: colors.controlGlass, borderRadius: radius.card, marginVertical: space(2), padding: space(3), gap: space(1) },
  offlineActions: { flexDirection: "row", flexWrap: "wrap", gap: space(2) },
  inlineLanguageStatus: { marginHorizontal: space(5), marginVertical: space(2) },
  languageStatus: { flexDirection: "row", alignItems: "center", gap: space(2), paddingLeft: space(3), paddingRight: space(2),
    backgroundColor: colors.controlGlass, borderRadius: radius.card, marginVertical: space(1) },
  languageStatusCopy: { flex: 1, minWidth: 0, paddingVertical: space(2), gap: 2 },
  languageStatusHint: { color: colors.muted, fontFamily: fonts.body, fontSize: 11 },
  languageStatusAction: { justifyContent: "center", minHeight: 44, paddingHorizontal: space(2) },
  languageChoice: { minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space(3) },
  filterDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accentStrong },
  compactSafety: { marginTop: 0, paddingVertical: 5, borderTopWidth: 0, borderBottomWidth: 0 },
  compactSection: { paddingTop: 8 },
  filterBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  filterGrabber: { width: 32, height: 4, borderRadius: 2, backgroundColor: colors.lineStrong },
  filterSheet: {
    width: "100%", maxWidth: 540, alignSelf: "center", backgroundColor: colors.background, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet,
    paddingHorizontal: space(5), paddingTop: 12, maxHeight: "84%",
  },
  filterHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  filterHeading: { color: colors.text, fontFamily: fonts.display, fontSize: 30, paddingVertical: 5 },
  filterNote: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, paddingBottom: 7 },
  filterSheetRow: { minHeight: 48, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  filterCheck: { color: colors.accentStrong, fontFamily: fonts.bodyBold },
  menuMeta: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: space(4),
    paddingHorizontal: space(5),
    paddingTop: space(4),
  },
  menuMetaBlock: { flex: 1 },
  menuMetaPrice: { alignItems: "flex-end" },
  menuMetaLabel: {
    fontFamily: fonts.mono,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.muted,
  },
  menuMetaValue: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    color: colors.text,
    marginTop: 2,
  },
  safetyBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2.5),
    marginHorizontal: space(5),
    marginTop: space(3),
    paddingVertical: space(2.5),
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  safetyIcon: {
    width: 28,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accentWash,
  },
  safetyIconText: {
    fontFamily: fonts.bodyBold,
    fontSize: 8,
    letterSpacing: 0.5,
    color: colors.accentStrong,
  },
  safetyText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 10,
    lineHeight: 15,
    color: colors.muted,
  },
  profileBanner: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: space(5),
    marginTop: space(3),
    borderWidth: 1,
    borderColor: "rgba(184,58,41,0.2)",
    borderRadius: radius.image,
    backgroundColor: colors.accentSoft,
    padding: space(3),
  },
  profileMark: { width: 32, height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  profileMarkText: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.accentStrong },
  profileCopy: { flex: 1, paddingHorizontal: space(2.5) },
  profileTitle: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.text },
  profileText: { fontFamily: fonts.body, fontSize: 9, lineHeight: 13, color: colors.muted, marginTop: 1 },
  profileArrow: { fontSize: 22, color: colors.accent },
  filterRow: {
    gap: space(2),
    paddingHorizontal: space(5),
    paddingTop: space(4),
    paddingBottom: space(2),
  },
  filterChip: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.pill,
    backgroundColor: colors.glassStrong,
    paddingHorizontal: space(3),
    paddingVertical: space(2),
  },
  filterChipActive: { backgroundColor: colors.text, borderColor: colors.text },
  filterText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: colors.muted,
  },
  filterTextActive: { fontFamily: fonts.bodySemibold, color: colors.surface },
  categoryRow: {
    gap: space(2.5),
    paddingHorizontal: space(5),
    paddingTop: space(2),
    paddingBottom: space(2),
  },
  categoryChip: { minHeight: 44, justifyContent: "center", paddingVertical: space(1), borderBottomWidth: 2, borderBottomColor: "transparent" },
  categoryChipActive: { borderBottomColor: colors.accent },
  categoryText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    color: colors.muted,
  },
  categoryTextActive: { color: colors.accentStrong },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    paddingHorizontal: space(5),
    paddingTop: space(4),
    paddingBottom: space(2),
  },
  sectionTitle: {
    flex: 1,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 27,
    color: colors.text,
  },
  sectionCount: {
    fontFamily: fonts.body,
    fontSize: 9,
    color: colors.muted,
  },
  cartDock: { position: "absolute", left: 20, right: 20, zIndex: 30, borderRadius: 17 },
  cartDockContent: { borderRadius: 17 },
  cartBar: { minHeight: 58, flexDirection: "row", alignItems: "center", borderRadius: 13, backgroundColor: colors.primaryAction, paddingHorizontal: 17 },
  cartCount: { minWidth: 29, padding: 5, borderRadius: 9, alignItems: "center", backgroundColor: colors.background },
  cartCountText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
  cartCopy: { flex: 1, paddingHorizontal: 10 },
  cartLabel: { fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.onAccent },
  cartTotal: { fontFamily: fonts.bodyBold, fontSize: 16, maxWidth: "40%", color: colors.onAccent },
  cartArrow: { color: colors.onAccent, fontSize: 24, marginLeft: 8 },
  empty: {
    alignItems: "center",
    paddingHorizontal: space(8),
    paddingTop: space(12),
  },
  emptyTitle: {
    fontFamily: fonts.display,
    fontSize: 25,
    color: colors.text,
    textAlign: "center",
  },
  emptyBody: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    marginTop: space(1),
  },
  resetFilters: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingHorizontal: space(4),
    paddingVertical: space(2),
    marginTop: space(4),
  },
  resetFiltersText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 11,
    color: colors.accentStrong,
  },
});
