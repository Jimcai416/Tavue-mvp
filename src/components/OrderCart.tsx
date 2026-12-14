import MuffinPage from "../components/MuffinPage";
import { useReducedMotion } from "../lib/useReducedMotion";
import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  Share,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Brightness from "expo-brightness";
import { useKeepAwake } from "expo-keep-awake";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Dish } from "../types";
import { useT } from "../lib/i18n";
import DraggableSheet from "./DraggableSheet";
import {
  menuPrice,
  convertedPriceForDish,
  formatMoney,
  parseMoney,
} from "../lib/currency";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useAppearance, useColors, useThemeStyles } from "../appearance";

export interface OrderLine {
  dish: Dish;
  qty: number;
}

export function orderTotals(lines: OrderLine[]): { converted: number } {
  return {
    converted: lines.some(({dish}) => (dish.price && !isSinglePrice(dish.price)) ||
      !isSinglePrice(convertedPriceForDish(dish))) ? 0 : lines.reduce(
      (sum, line) => sum + parseMoney(convertedPriceForDish(line.dish)) * line.qty,
      0
    ),
  };
}

// Avoid turning a price range, per-unit price, or multiple prices into an exact total.
function isSinglePrice(price: string | null | undefined): boolean {
  const value = price?.trim();
  return !!value && /^(?:\p{Sc}|[A-Z]{2,3})?\s*\d+(?:[., ]\d+)*\s*(?:\p{Sc}|[A-Z]{2,3})?$/u.test(value) &&
    !/\d +\d{1,2}(?:\D|$)/.test(value) && parseMoney(value) > 0;
}

export function originalOrderTotal(lines: OrderLine[], currency?: string): string | null {
  if (!currency || !lines.length || !lines.every(({ dish }) => isSinglePrice(dish.price))) return null;
  return formatMoney(lines.reduce((sum, { dish, qty }) => sum + parseMoney(dish.price) * qty, 0), currency);
}

function lineKey(line: OrderLine): string {
  return [line.dish.category, line.dish.original_name, line.dish.price]
    .filter(Boolean)
    .join("::");
}

function serverPromptFor(menuLanguage: string): string {
  const language = (menuLanguage || "").toLowerCase();
  if (language.includes("traditional chinese") || language.includes("cantonese")) {
    return "我們想點以下菜式，請幫我們確認。";
  }
  if (language.includes("chinese") || language.includes("mandarin")) {
    return "我们想点以下菜品，请帮我们确认。";
  }
  if (language.includes("japanese")) {
    return "以下の料理を注文したいです。ご確認ください。";
  }
  if (language.includes("korean")) {
    return "아래 메뉴로 주문하겠습니다. 확인 부탁드립니다.";
  }
  if (language.includes("french")) {
    return "Nous souhaiterions commander les plats suivants, s’il vous plaît.";
  }
  if (language.includes("italian")) {
    return "Vorremmo ordinare i seguenti piatti, per favore.";
  }
  if (language.includes("spanish")) {
    return "Nos gustaría pedir los siguientes platos, por favor.";
  }
  if (language.includes("thai")) {
    return "ต้องการสั่งรายการต่อไปนี้ กรุณาช่วยยืนยันด้วยค่ะ/ครับ";
  }
  return "We’d like to order the following, please.";
}

function usesLatinPromptFont(menuLanguage: string): boolean {
  const language = (menuLanguage || "").toLowerCase();
  return ![
    "chinese",
    "mandarin",
    "cantonese",
    "japanese",
    "korean",
    "thai",
  ].some((script) => language.includes(script));
}

function serverTotalLabel(language: string) {
  const labels = [
    [/italian/i, "Totale"], [/french|spanish/i, "Total"], [/japanese/i, "合計"],
    [/korean/i, "합계"], [/thai/i, "รวม"], [/traditional|cantonese/i, "合計"],
    [/chinese|mandarin/i, "合计"],
  ] as const;
  return labels.find(([match]) => match.test(language))?.[1] ?? "Total";
}

function serverHeadingFor(menuLanguage: string): string {
  const language = menuLanguage.toLowerCase();
  const headings = [
    [/traditional chinese|cantonese/, "我們的點餐"],
    [/chinese|mandarin/, "我们的点单"],
    [/japanese/, "ご注文"],
    [/korean/, "주문 내역"],
    [/french/, "Notre commande"],
    [/italian/, "Il nostro ordine"],
    [/spanish/, "Nuestro pedido"],
    [/thai/, "รายการสั่งอาหาร"],
  ] as const;
  return headings.find(([pattern]) => pattern.test(language))?.[1] ?? "Our order";
}

export type ServerOrder = { menuCurrency?: string; lines: OrderLine[]; menuLanguage: string; total: string | null; saving?: Promise<boolean>; finishCart?: () => void };

export function ServerOrderView({
  lines, menuCurrency, menuLanguage, total, saving, finishCart, onBack, onClose, nativeBack = false,
}: ServerOrder & {
  onBack: () => void;
  nativeBack?: boolean;
  onClose: () => void;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const insets = useSafeAreaInsets();
  const originalBrightness = useRef<number | null>(null);
  const brightnessBusy = useRef(false);
  const mounted = useRef(true);
  const [finished, setFinished] = useState(false);
  const [saved, setSaved] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    setSaved(null);
    saving?.then(value => { if (active) setSaved(value); }, () => { if (active) setSaved(false); });
    return () => { active = false; };
  }, [saving]);
  const [bright, setBright] = useState(false);
  const [shareStatus, setShareStatus] = useState<"copied" | "failed" | null>(null);
  const { scheme } = useAppearance();
  const tableTicket = Platform.OS === "ios";
  const nightTicket = tableTicket && scheme === "dark" && !bright;
  const heading = serverHeadingFor(menuLanguage);
  const prompt = serverPromptFor(menuLanguage);
  const shareAvailable = Platform.OS !== "web" ||
    (typeof navigator !== "undefined" && typeof navigator.share === "function");

  useKeepAwake("tavue-server-order", { suppressDeactivateWarnings: true });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (Platform.OS !== "web" && !brightnessBusy.current && originalBrightness.current !== null) {
        void Brightness.setBrightnessAsync(originalBrightness.current).catch(() => {});
      }
    };
  }, []);

  async function toggleBrightness() {
    if (Platform.OS === "web") {
      setBright(current => !current);
      return;
    }

    if (brightnessBusy.current) return;
    brightnessBusy.current = true;
    try {
      if (!bright) {
        originalBrightness.current = await Brightness.getBrightnessAsync();
        if (!mounted.current) return;
        await Brightness.setBrightnessAsync(1);
        if (mounted.current) setBright(true);
      } else if (originalBrightness.current !== null) {
        await Brightness.setBrightnessAsync(originalBrightness.current);
        originalBrightness.current = null;
        if (mounted.current) setBright(false);
      }
    } catch {
      // The order remains usable if the OS will not change brightness.
    } finally {
      brightnessBusy.current = false;
      if (!mounted.current && originalBrightness.current !== null) {
        void Brightness.setBrightnessAsync(originalBrightness.current).catch(() => {});
      }
    }
  }

  async function shareOrder() {
    const message = [
      heading, prompt, "",
      ...lines.map(({ dish, qty }) => [`${qty}× ${dish.original_name}`, menuPrice(dish.price, menuCurrency, t("menuPriceLabel"))].filter(Boolean).join(" · ")),
      ...(total ? ["", `${t("totalWord")}: ${total}`] : []),
    ].join("\n");

    try {
      if (Platform.OS === "web") {
        setShareStatus(null);
        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
          await navigator.share({ title: heading, text: message });
        } else {
          await navigator.clipboard.writeText(message);
          setShareStatus("copied");
        }
      } else {
        await Share.share({ title: heading, message });
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      if (Platform.OS === "web") setShareStatus("failed");
      else Alert.alert(t("orderShareFailed"));
    }
  }

  const saveHint = saved === null ? "" : t(saved ? "orderSavedHint" : "orderNotSaved");
  if (finished) return <MuffinPage art="dinner" title={t("enjoyMeal")} body={saveHint}
    primary={[t("done"), () => { finishCart?.(); onClose(); }]}
    secondary={[t("backToOrder"), onBack]} />;

  return (
    <View style={[styles.serverScreen, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, space(3)) }]}>
      <View style={styles.serverHeader}>
        {!nativeBack && <Pressable style={styles.serverHeaderButton} onPress={onBack} accessibilityRole="button" accessibilityLabel={t("backToOrder")}>
          <Text style={styles.serverBack}>‹</Text>
        </Pressable>}
        <View style={styles.serverHeaderCopy}>

          <Text style={styles.serverTitle} accessibilityRole="header">{t("showServer")}</Text>
        </View>
        <Pressable
          style={[styles.serverHeaderButton, bright && styles.serverHeaderButtonActive]}
          onPress={toggleBrightness}
          accessibilityRole="button"
          accessibilityLabel={Platform.OS === "web" ? "Toggle high-contrast display" : "Increase screen brightness"}
          accessibilityState={{ selected: bright }}
        >
          <Text style={[styles.sun, bright && styles.sunActive]}>☼</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.serverScroll} contentContainerStyle={styles.serverScrollContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.serverPaper, tableTicket && styles.tableTicket, nightTicket && styles.tableTicketNight, bright && styles.serverPaperBright]}>

          <Text style={[styles.paperEyebrow, nightTicket && styles.ticketKickerNight]}>{menuLanguage || "MENU"}</Text>
          <Text style={[styles.paperHeading, usesLatinPromptFont(menuLanguage) && styles.paperHeadingLatin, nightTicket && styles.ticketInkNight]}>{heading}</Text>
          <Text style={[styles.serverPrompt, nightTicket && styles.ticketSubNight]}>{prompt}</Text>
          {tableTicket ? lines.map(({ dish, qty }, index) => {
            const category = dish.original_category?.trim();
            const showCategory = category && category !== lines[index - 1]?.dish.original_category?.trim();
            return <View key={lineKey({ dish, qty })} style={[styles.tableTicketRow, nightTicket && styles.ticketRowNight]}>
              {showCategory && <Text style={[styles.tableCategory, nightTicket && styles.ticketSubNight]}>{category}</Text>}
              <View style={styles.tableLine}>
                <Text style={[styles.tableQty, nightTicket && styles.ticketKickerNight]}>{qty} ×</Text>
                <Text style={[styles.tableOriginal, nightTicket && styles.ticketInkNight]}>{dish.original_name}</Text>
              </View>
            </View>;
          }) : lines.map(({ dish, qty }) => {
            const originalCategory = dish.original_category?.trim() || dish.category?.trim();
            return (
              <View key={lineKey({ dish, qty })} style={styles.serverLine}>
                <View style={styles.serverQtyBox}><Text style={styles.serverQty}>{qty}×</Text></View>
                <View style={styles.serverDishCopy}>
                  <Text style={styles.serverOriginal}>{dish.original_name}</Text>
                  {originalCategory ? <Text style={styles.serverCategory}>{originalCategory}</Text> : null}
                </View>
                {dish.price ? <Text style={styles.serverPrice}>{menuPrice(dish.price, menuCurrency, t("menuPriceLabel"))}</Text> : null}
              </View>
            );
          })}
          {total && (!tableTicket || !total.startsWith("≈")) ? (
            <View style={styles.paperTotal}>
              <Text style={[styles.paperTotalText, nightTicket && styles.ticketInkNight]}>{serverTotalLabel(menuLanguage)}</Text>
              <Text style={[styles.paperTotalText, nightTicket && styles.ticketInkNight]}>{total}</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.serverFooter}>
        <Pressable testID="tavue.server.share" style={[styles.serverShare, tableTicket && styles.serverShareQuiet]} onPress={shareOrder} accessibilityRole="button">
          <Text style={[styles.serverShareText, tableTicket && styles.serverShareTextQuiet]}>{t(shareAvailable ? "shareOrder" : "copyOrder")}</Text>
        </Pressable>
        <Pressable testID="tavue.server.finish" style={styles.serverDone} onPress={() => { if (bright) void toggleBrightness(); setFinished(true); }} accessibilityRole="button">
          <Text style={styles.serverDoneText}>{t("done")}</Text>
        </Pressable>
        <Text accessibilityLiveRegion="polite" style={styles.foodMemoryNoteText}>
          {shareStatus ? t(shareStatus === "copied" ? "orderCopied" : "orderShareFailed") : saveHint}
        </Text>
      </View>
    </View>
  );
}

export default function OrderCart({
  visible,
  lines,
  displayCurrency,
  menuLanguage,
  menuCurrency,
  showConverted = true,
  onAdd,
  onRemove,
  onClear,
  onClose,
  onShowServer,
  onPresentServer,
}: {
  visible: boolean;
  lines: OrderLine[];
  displayCurrency: string;
  menuLanguage: string;
  menuCurrency?: string;
  showConverted?: boolean;
  onAdd: (dish: Dish) => void;
  onRemove: (dish: Dish) => void;
  onClear: () => void;
  onClose: () => void;
  onShowServer?: () => Promise<boolean>;
  onPresentServer?: (order: ServerOrder) => void;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const reduceMotion = useReducedMotion();
  const totals = orderTotals(lines);
  const originalTotal = originalOrderTotal(lines, menuCurrency);
  const allConvertedPriced = lines.length > 0 && lines.every(line => isSinglePrice(convertedPriceForDish(line.dish)));
  const serverTotal = originalTotal ?? (showConverted && allConvertedPriced && totals.converted > 0
    ? "≈ " + formatMoney(totals.converted, displayCurrency) : null);
  const [serverMode, setServerMode] = useState(false);

  useEffect(() => {
    if (!visible || lines.length === 0) setServerMode(false);
  }, [lines.length, visible]);

  const saveTask = useRef<Promise<boolean> | undefined>(undefined);
  function openServerMode() {
    const saving = onShowServer?.();
    if (onPresentServer) onPresentServer({ lines, menuCurrency, menuLanguage, total: serverTotal, saving, finishCart: onClose });
    else { saveTask.current = saving; setServerMode(true); }
  }

  const content = serverMode ? (
    <ServerOrderView
      menuCurrency={menuCurrency}
      lines={lines}
      menuLanguage={menuLanguage}
      total={serverTotal}
      saving={saveTask.current}
      onBack={() => setServerMode(false)}
      onClose={onClose}
    />
  ) : (
    <View
      nativeID={Platform.OS === "web" ? "tavue-order-backdrop" : undefined}
      style={[styles.backdrop, onPresentServer && styles.inlineBackdrop, Platform.OS === "web" && styles.webBackdrop]}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
      <DraggableSheet
        nativeID={Platform.OS === "web" ? "tavue-order-sheet" : undefined}
        style={[styles.sheet, Platform.OS === "web" && styles.webSheet]}
        handleStyle={styles.handle}
        handleTestID="tavue.cart.grab"
        onClose={onClose}
        active={visible}
      >
        <View style={styles.titleRow}>
          <Text style={styles.title}>{t("orderTitle")}</Text>
          <Pressable testID="tavue.cart.close" accessibilityLabel={t("closeLabel")} onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>

        <FlatList
          data={lines}
          keyExtractor={lineKey}
          style={{ flexGrow: 0 }}
          renderItem={({ item }) => (
            <View style={styles.line}>
              <View style={styles.lineCopy}>
                <Text style={styles.lineName}>{item.dish.translated_name || item.dish.original_name}</Text>
                {!!item.dish.translated_name && item.dish.translated_name !== item.dish.original_name &&
                  <Text style={styles.lineSub}>{item.dish.original_name}</Text>}
                <Text style={styles.linePrice}>
                  {menuPrice(item.dish.price, menuCurrency, t("menuPriceLabel"))}
                  {showConverted && convertedPriceForDish(item.dish)
                    ? `  ·  ${convertedPriceForDish(item.dish)}`
                    : ""}
                </Text>
              </View>
              <View style={styles.stepper}>
                <Pressable
                  onPress={() => onRemove(item.dish)}
                  hitSlop={8}
                  style={styles.stepBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.stepText}>−</Text>
                </Pressable>
                <Text style={styles.qty}>{item.qty}</Text>
                <Pressable
                  onPress={() => onAdd(item.dish)}
                  hitSlop={8}
                  style={styles.stepBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.stepText}>+</Text>
                </Pressable>
              </View>
            </View>
          )}
        />

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{t("totalWord")}</Text>
          <Text style={styles.totalValue}>
            {Platform.OS === "ios"
              ? originalTotal ?? (showConverted && allConvertedPriced && totals.converted > 0 && serverTotal ? serverTotal : "—")
              : (totals.converted > 0 ? formatMoney(totals.converted, displayCurrency) : "—")}
          </Text>
        </View>

        <View style={styles.cartActions}>
          <Pressable style={styles.clearBtn} onPress={onClear} accessibilityRole="button">
            <Text style={styles.clearText}>{t("orderClear")}</Text>
          </Pressable>
          <Pressable
            testID="tavue.cart.show-server"
            accessibilityLabel={t("showServer")}
            style={styles.showServerBtn}
            onPress={openServerMode}
            accessibilityRole="button"
          >
            <Text style={styles.showServerText}>{t("showServer")}</Text>
            <Text style={styles.showServerArrow}>›</Text>
          </Pressable>
        </View>
      </DraggableSheet>
    </View>
  );

  // On iOS the cart stays in Results, so Show Server can push onto the same
  // native navigation stack without swapping fullscreen React Native modals.
  if (onPresentServer) return visible ? content : null;
  return (
    <Modal
      key={serverMode ? "server-order" : "order-cart"}
      visible={visible}
      transparent={!serverMode}
      animationType={reduceMotion ? "none" : serverMode ? "fade" : "slide"}
      onRequestClose={serverMode ? () => setServerMode(false) : onClose}
    >
      {content}
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  inlineBackdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 40 },
  webBackdrop: {
    width: "100%",
    maxWidth: "100%",
    alignItems: "center",
    overflow: "hidden",
  },
  sheet: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.card + 6,
    borderTopRightRadius: radius.card + 6,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space(5),
    paddingBottom: space(8),
    maxHeight: "78%",
  },
  webSheet: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
  },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: space(3),
  },
  title: { fontFamily: fonts.display, fontSize: 27, color: colors.text },
  close: { fontSize: 20, color: colors.muted },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(3),
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  lineCopy: { flex: 1, minWidth: 0 },
  linePrice: { color: colors.text, fontVariant: ["tabular-nums"], fontFamily: fonts.bodyBold, fontSize: 15, marginTop: 5 },
  lineName: { fontFamily: fonts.bodyBold, fontSize: 17, color: colors.text },
  lineSub: {
    fontFamily: fonts.body,
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
    gap: 5,
  },
  stepBtn: {
    width: 38,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.menuLocaleFill,
    borderColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: {
    color: colors.accent,
    fontFamily: fonts.bodyBold,
    fontSize: 17,
    lineHeight: 20,
  },
  qty: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.text,
    minWidth: 18,
    textAlign: "center",
  },
  totalRow: {
    borderTopWidth: 1, borderColor: colors.muted, borderStyle: "dashed",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: space(4),
  },
  totalLabel: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  totalValue: { fontFamily: fonts.bodyBold, fontSize: 21, fontVariant: ["tabular-nums"], color: colors.text },
  cartActions: {
    flexDirection: "row",
    gap: space(2.5),
    marginTop: space(4),
  },
  clearBtn: {
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    borderRadius: 13,
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    alignItems: "center",
    justifyContent: "center",
  },
  clearText: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  showServerBtn: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space(2),
    borderRadius: 13,
    backgroundColor: colors.primaryAction,
    paddingHorizontal: space(4),
  },
  showServerText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.onAccent,
  },
  showServerArrow: { fontSize: 22, lineHeight: 24, color: colors.onAccent },

  serverScreen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  serverHeader: {
    width: "100%", maxWidth: 640, alignSelf: "center",
    flexDirection: "row", alignItems: "center", gap: space(2),
    paddingHorizontal: space(5), paddingVertical: space(3),
  },
  serverHeaderButton: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface,
  },
  serverHeaderButtonActive: { backgroundColor: colors.primaryAction },
  serverBack: { color: colors.text, fontSize: 30, lineHeight: 33 },
  sun: { color: colors.accentStrong, fontSize: 23, lineHeight: 28 },
  sunActive: { color: colors.onAccent },
  serverHeaderCopy: { flex: 1 },
  serverEyebrow: { fontFamily: fonts.mono, fontSize: 9, letterSpacing: 1.5, color: colors.accentStrong },
  serverTitle: { fontFamily: fonts.display, fontSize: 29, color: colors.text },
  serverScroll: { width: "100%", maxWidth: 640, alignSelf: "center" },
  serverScrollContent: { paddingHorizontal: space(5), paddingBottom: space(3) },
  serverPaper: {
    backgroundColor: "#FFF0D6", borderColor: "#DFC6A8", borderWidth: 1,
    borderRadius: radius.card, padding: space(4), paddingBottom: space(3),
  },
  tableTicket: { backgroundColor: "#F8F3E8", borderWidth: 0, borderRadius: 0, paddingHorizontal: 4, paddingVertical: 25 },
  tableTicketNight: { backgroundColor: colors.background },
  tableTicketRow: { borderStyle: "dashed", borderTopWidth: 1, borderTopColor: "#D3BB9D", paddingVertical: 21 },
  ticketRowNight: { borderTopColor: "#70574E" },
  tableCategory: { color: "#695248", fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.2, textTransform: "uppercase", marginBottom: 4 },
  tableLine: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  tableOriginal: { flex: 1, color: "#241D1B", fontFamily: Platform.OS === "ios" ? "Noteworthy-Bold" : fonts.native, fontSize: 26, lineHeight: 33, paddingVertical: 2 },
  tableQty: { color: "#823D36", fontFamily: fonts.bodyBold, fontSize: 25, minWidth: 44 },
  ticketInkNight: { color: "#FAEEE2" },
  ticketSubNight: { color: "#D1BCAF" },
  ticketKickerNight: { color: "#F0A088" },
  serverPaperBright: { backgroundColor: "#FFFFFF", borderColor: "#ACA29C" },
  paperEyebrow: { fontFamily: fonts.mono, fontSize: 9, letterSpacing: 1.1, color: colors.paperAccent, textTransform: "uppercase" },
  paperHeading: { fontFamily: fonts.native, fontWeight: "700", fontSize: 29, lineHeight: 38, color: colors.ink, marginTop: space(1) },
  paperHeadingLatin: { fontFamily: fonts.display, fontWeight: "normal", fontSize: 35, lineHeight: 40 },
  serverPrompt: { fontFamily: fonts.native, fontSize: 13, lineHeight: 19, color: colors.paperMuted, marginBottom: space(4) },
  serverLine: {
    flexDirection: "row", alignItems: "flex-start", gap: space(2),
    paddingVertical: space(3), borderTopWidth: 1, borderTopColor: "#D9BFA2",
  },
  serverQtyBox: { minWidth: 36, flexShrink: 0, alignItems: "center" },
  serverQty: { fontFamily: fonts.bodyBold, fontSize: 22, lineHeight: 30, color: colors.paperAccent },
  serverDishCopy: { flex: 1, minWidth: 0 },
  serverOriginal: { fontFamily: fonts.native, fontWeight: "700", fontSize: 23, lineHeight: 30, color: colors.ink },
  serverCategory: { fontFamily: fonts.native, fontSize: 12, lineHeight: 17, color: colors.paperMuted, marginTop: space(1) },
  serverPrice: { flexShrink: 1, fontFamily: fonts.bodyBold, fontSize: 14, lineHeight: 24, color: colors.ink, textAlign: "right" },
  paperTotal: { flexDirection: "row", justifyContent: "space-between", gap: space(2), borderTopWidth: 1, borderTopColor: "#C3A685", paddingTop: space(3) },
  paperTotalText: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.ink, flexShrink: 1 },
  serverFooter: { width: "100%", maxWidth: 640, alignSelf: "center", gap: space(2), paddingHorizontal: space(5), paddingTop: space(2) },
  serverShare: {
    minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: radius.button,
    backgroundColor: colors.primaryAction, paddingHorizontal: space(3), paddingVertical: space(2),
  },
  serverShareQuiet: { backgroundColor: colors.glassStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  serverShareTextQuiet: { color: colors.text },
  serverShareText: { color: colors.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 },
  serverDone: {
    minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: radius.button,
    backgroundColor: colors.primaryAction, paddingHorizontal: space(3),
  },
  serverDoneText: { color: colors.onAccent, fontFamily: fonts.bodySemibold, fontSize: 14 },
  foodMemoryNoteText: { color: colors.muted, fontFamily: fonts.body, fontSize: 11, textAlign: "center" },
});
