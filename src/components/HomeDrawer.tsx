import { orderableDishes } from "../../shared/bilingualMenu.mjs";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated, Platform, Pressable, ScrollView,
  StyleSheet, Text, View,
} from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppearance, useColors, useThemeStyles } from "../appearance";
import { type CurrencyCode } from "../lib/currency";
import { describeWhen, SavedScan } from "../lib/history";
import { getUiLanguage, useT } from "../lib/i18n";
import SettingsPane, { type SettingsPaneKey, useSettingsPaneTitle } from "./SettingsPane";
import { fonts, settingsRhythm, settingsTitleStyle, space, ThemeColors } from "../theme";
import type { HomeDrawerAction } from "./homeDrawerAction";

type Pane = "root" | "recent" | SettingsPaneKey;
const goBack = (pane: Pane): Pane => pane === "offline" ? "translation" : pane === "recent" || pane === "settings" || pane === "root" ? "root" : "settings";

export default function HomeDrawer({
  visible, interactive, progress, width, reducedMotion, action, onClose, scans, currency, onCurrency, onScan, onHistory, onFood, onFeedback, topInset, onCanGoBackChange, onScrollActivity,
}: {
  visible: boolean; interactive: boolean; progress: Animated.Value; width: number; reducedMotion: boolean;
  action: HomeDrawerAction | null; onClose: (next?: () => void) => void; scans: SavedScan[]; currency: CurrencyCode; topInset: number;
  onScrollActivity?: (active: boolean) => void;
  onCurrency: (next: CurrencyCode) => void; onScan: (scan: SavedScan) => void;
  onCanGoBackChange?: (canGoBack: boolean) => void;
  onHistory: () => void; onFood: () => void; onFeedback: () => void;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const insets = useSafeAreaInsets();
  const { scheme } = useAppearance();
  const colors = useColors();
  const [pane, setPane] = useState<Pane>("root");
  const handledAction = useRef<HomeDrawerAction | null>(null);
  const dismiss = onClose;
  useEffect(() => {
    if (!visible) { onScrollActivity?.(false); return; }
    setPane("root");
  }, [onScrollActivity, visible]);

  useEffect(() => {
    if (!visible || !action || handledAction.current === action) return;
    handledAction.current = action;
    if (action.kind === "close") dismiss();
    else if (interactive) {
      if (action.kind === "back") {
        setPane(goBack);
      } else {
        setPane("settings");
      }
    }
  }, [action, dismiss, interactive, visible]);
  useEffect(() => {
    onCanGoBackChange?.(visible && pane !== "root");
  }, [onCanGoBackChange, pane, visible]);

  const settingsTitle = useSettingsPaneTitle(pane === "root" || pane === "recent" ? null : pane);
  if (!visible) return null;
  const title = pane === "root" ? "Tavue" : pane === "recent" ? t("recent") : settingsTitle;
  const row = (label: string, action: () => void, value?: string, selected?: boolean,
    detail?: string, kind?: "history" | "recent") => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={action}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.copy}><Text style={[styles.label, kind === "history" && styles.historyLabel]}>{label}</Text>{detail ? <Text style={styles.detail}>{detail}</Text> : null}</View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {kind !== "recent" && <Text style={[styles.chevron, selected && styles.selected]}>{selected === undefined ? "›" : selected ? "✓" : " "}</Text>}
    </Pressable>
  );
  return (
    // Stay inside the native navigation screen so UIKit's toolbar remains
    // visible and interactive above the full-bleed glass on both Duo poses.
    <View onAccessibilityEscape={interactive ? () => dismiss() : undefined}
      pointerEvents={interactive ? "auto" : "none"}
      accessibilityElementsHidden={!interactive} importantForAccessibility={interactive ? "auto" : "no-hide-descendants"}
      style={[styles.overlay, { left: -insets.left, right: -insets.right }]}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <BlurView tint={scheme} intensity={76} style={StyleSheet.absoluteFill} />
            <LinearGradient
              start={{ x: 0, y: 0.28 }} end={{ x: 1, y: 0.73 }}
              colors={[colors.background, colors.background + "F7", colors.background + "C7", colors.background + "72"]}
              locations={[0, 0.36, 0.76, 1]}
              style={StyleSheet.absoluteFill}
            />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("closeLabel")} style={styles.scrim} onPress={() => dismiss()} />
        </Animated.View>
        <Animated.View
          style={[styles.drawer, reducedMotion && { opacity: progress }, { width, paddingTop: topInset + space(3), paddingBottom: Math.max(insets.bottom, space(4)), paddingLeft: insets.left + space(5),
            transform: [{ translateX: reducedMotion ? 0 : progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0], extrapolate: "clamp" }) }] }]}
        >
          <View style={[styles.header, pane !== "root" && styles.settingsHeader]}>
            {pane !== "root" && (Platform.OS !== "ios" || !onCanGoBackChange) && <Pressable accessibilityRole="button" accessibilityLabel={t("tabScan")}
              style={styles.headerButton} onPress={() => setPane(goBack)}><Text style={styles.headerGlyph}>‹</Text></Pressable>}
            <Text style={[styles.title, pane !== "root" && styles.settingsTitle]} accessibilityRole="header">{title}</Text>
          </View>
          <ScrollView key={pane} showsVerticalScrollIndicator={false} style={styles.body}
            contentContainerStyle={styles.scrollContent}
            onScrollBeginDrag={() => onScrollActivity?.(true)}
            onScrollEndDrag={() => onScrollActivity?.(false)}
            onMomentumScrollBegin={() => onScrollActivity?.(true)}
            onMomentumScrollEnd={() => onScrollActivity?.(false)}>
            {pane === "root" && <>
              {row(t("langTitle"), () => setPane("translation"))}
              {row(t("foodProfileTitle"), () => dismiss(onFood))}
              {row(t("tabHistory"), () => dismiss(onHistory), undefined, undefined, undefined, "history")}
              {scans.length > 0 && <Text accessibilityRole="header" style={styles.eyebrow}>{t("recent")}</Text>}
            </>}
            {(pane === "root" || pane === "recent") && <>
              {(pane === "root" ? scans.slice(0, 3) : scans).map(scan => (
                <React.Fragment key={scan.id}>
                  {row(scan.result.cuisine || t("menuFallback"), () => dismiss(() => onScan(scan)), undefined, undefined,
                    (scan.result.menu_language ? scan.result.menu_language + " · " : "") + String(orderableDishes(scan.result.dishes).length) + " " + t("dishesWord") + " · " + describeWhen(scan.date, getUiLanguage()), "recent")}
                </React.Fragment>
              ))}
              {pane === "root" && scans.length > 3 && row(t("showAllMenus"), () => setPane("recent"), String(scans.length))}
            </>}
            {pane !== "root" && pane !== "recent" && <SettingsPane key={visible ? "open" : "closed"}
              pane={pane} setPane={setPane} currency={currency} onCurrency={onCurrency} offlineShortcut={false}
              onFood={() => dismiss(onFood)} onFeedback={() => dismiss(onFeedback)} />}

          </ScrollView>
        </Animated.View>
    </View>
  );
}

const createStyles = (c: ThemeColors) => StyleSheet.create({
  overlay: { position: "absolute", top: 0, bottom: 0, zIndex: 40 }, scrim: { flex: 1 },
  drawer: {
    flex: 1, paddingHorizontal: space(5), backgroundColor: "transparent",
  },
  header: { flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 12 },
  settingsHeader: { paddingBottom: settingsRhythm.sectionGap },
  headerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.glassStrong, alignItems: "center", justifyContent: "center" },
  headerGlyph: { color: c.text, fontSize: 25, lineHeight: 29 },
  title: { flex: 1, color: c.text, fontFamily: fonts.display, fontSize: 26, paddingVertical: 7 },
  settingsTitle: { ...settingsTitleStyle, paddingVertical: 0 },
  body: { flex: 1 },
  scrollContent: { paddingBottom: settingsRhythm.sectionGap },
  eyebrow: { color: c.text, fontFamily: fonts.bodyBold, fontSize: 17, marginTop: 24, marginBottom: 7 },
  row: { flexDirection: "row", alignItems: "center", minHeight: 58, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line, gap: 8 },
  rowPressed: { backgroundColor: c.activeGlass },
  copy: { flex: 1, minWidth: 0 },
  label: { color: c.text, fontFamily: fonts.bodySemibold, fontSize: 15 },
  historyLabel: { fontSize: 17, lineHeight: 23 },
  value: { color: c.muted, fontFamily: fonts.body, fontSize: 12, flexShrink: 1, textAlign: "right" },
  detail: { color: c.muted, fontFamily: fonts.body, fontSize: 12, marginVertical: 3 },
  chevron: { minWidth: 16, fontSize: 17, color: c.muted },
  selected: { color: c.accentStrong },
});
