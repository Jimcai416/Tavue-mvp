import Constants from "expo-constants";
import { APP_VERSION } from "../config";
import { privacyPolicyUrl } from "../lib/privacy";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Image, Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useColors, useAppearance, useThemeStyles, appearanceModes } from "../appearance";
import { CURRENCIES, CurrencyCode, getOriginalPricesOnly, setOriginalPricesOnly } from "../lib/currency";
import { getInstalledMenuTranslationStatus, hasInstalledMenuTranslation, prepareInstalledMenuTranslation, type InstalledMenuTranslationStatus } from "../lib/installedMenuTranslation";
import { offlineMenuLanguageCopy } from "../lib/offlineMenuLanguageCopy";
import { followsSystemLanguage, getUiLanguage, getUiLanguageLabel, getLanguage, getLanguageLabel, LANGUAGES, setLanguage, setUiLanguage, useT } from "../lib/i18n";
import { fonts, settingsRhythm, space, ThemeColors } from "../theme";

export type SettingsPaneKey = "settings" | "appearance" | "ui" | "translation" | "currency" | "offline" | "about";
const localeLabel = (code: string) => LANGUAGES.find(lang => lang.code === code)?.label ?? code;
const pairKey = (from: string, to: string) => JSON.stringify([from, to]);
const modeLabels = { system: "appearanceSystem", light: "appearanceLight", dark: "appearanceDark" } as const;

export function useSettingsPaneTitle(pane: SettingsPaneKey | null) {
  const t = useT();
  if (!pane) return "";
  if (pane === "about") return t("aboutTavue");
  if (pane === "offline") return offlineMenuLanguageCopy(getUiLanguage()).title;
  return t(pane === "settings" ? "settingsTitle" : pane === "appearance" ? "appearanceTitle" :
    pane === "ui" ? "appLanguageTitle" : pane === "translation" ? "langTitle" : "currencyTitle");
}

export default function SettingsPane({ pane, setPane, currency, onCurrency, onFood, onFeedback, offlineShortcut = true }: {
  pane: SettingsPaneKey; setPane: (pane: SettingsPaneKey) => void; currency: CurrencyCode;
  onCurrency: (currency: CurrencyCode) => void; onFood: () => void; onFeedback: () => void; offlineShortcut?: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const c = useColors();
  const t = useT();
  const { mode, setMode, scheme } = useAppearance();
  const copy = offlineMenuLanguageCopy(getUiLanguage());
  const [offlineFrom, setOfflineFrom] = useState(getLanguage);
  const [offlineTo, setOfflineTo] = useState(() => getLanguage() === "English" ? "Chinese (Simplified)" : "English");
  const [offlineChooser, setOfflineChooser] = useState<"from" | "to" | null>(null);
  const [pairStatuses, setPairStatuses] = useState<Record<string, InstalledMenuTranslationStatus>>({});
  const [downloadingPair, setDownloadingPair] = useState<string | null>(null);
  const [incompletePair, setIncompletePair] = useState<string | null>(null);
  const [refreshStatuses, setRefreshStatuses] = useState(0);
  const activeDownload = useRef<string | null>(null);
  const offlineBusy = downloadingPair !== null;
  const selectedPair = pairKey(offlineFrom, offlineTo);
  const offlineStatus = pairStatuses[selectedPair] ?? "checking";

  useEffect(() => {
    if (pane !== "offline") return;
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") setRefreshStatuses(value => value + 1);
    });
    return () => sub.remove();
  }, [pane]);

  useEffect(() => {
    if (pane !== "offline") return;
    let current = true;
    const pairs: [string, string][] = [[offlineFrom, offlineTo]];
    for (const lang of LANGUAGES) {
      if (offlineChooser === "from" && lang.code !== offlineTo && lang.code !== offlineFrom) {
        pairs.push([lang.code, offlineTo]);
      }
      if (offlineChooser === "to" && lang.code !== offlineFrom && lang.code !== offlineTo) {
        pairs.push([offlineFrom, lang.code]);
      }
    }
    // Download availability is reported for the source/target pair, never inferred from the tick.
    void Promise.all(pairs.map(async ([from, to]) => [
      pairKey(from, to), await getInstalledMenuTranslationStatus(from, to),
    ] as const)).then(entries => {
      if (current) setPairStatuses(previous => ({ ...previous, ...Object.fromEntries(entries) }));
    });
    return () => { current = false; };
  }, [pane, offlineChooser, offlineFrom, offlineTo, refreshStatuses]);

  function openOffline() {
    if (offlineBusy) return;
    const from = getLanguage();
    setOfflineFrom(from);
    setOfflineTo(current => current !== from ? current : from === "English" ? "Chinese (Simplified)" : "English");
    setOfflineChooser(null);
    setPane("offline");
  }

  async function downloadOffline(from: string, to: string) {
    const key = pairKey(from, to);
    if (activeDownload.current || pairStatuses[key] !== "supported") return;
    activeDownload.current = key;
    setDownloadingPair(key);
    setIncompletePair(null);
    try {
      await prepareInstalledMenuTranslation(from, to, { title: copy.download, message: copy.intro, close: t("closeLabel") });
      const status = await getInstalledMenuTranslationStatus(from, to);
      setPairStatuses(previous => ({ ...previous, [key]: status }));
      if (status !== "installed") setIncompletePair(key);
    } finally {
      activeDownload.current = null;
      setDownloadingPair(null);
      // One download may make other pairs usable too.
      setRefreshStatuses(value => value + 1);
    }
  }
  const [onlyOriginal, setOnlyOriginal] = useState(getOriginalPricesOnly());
  const row = (label: string, action: () => void, value?: string, selected?: boolean,
    detail?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={action}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.copy}><Text style={styles.label}>{label}</Text>{detail ? <Text style={styles.detail}>{detail}</Text> : null}</View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      <Text accessible={false} style={[styles.chevron, selected && styles.selected]}>{selected === undefined ? "›" : selected ? "✓" : " "}</Text>
    </Pressable>
  );
  const offlineRow = (language: typeof LANGUAGES[number], side: "from" | "to") => {
    const from = side === "from" ? language.code : offlineFrom;
    const to = side === "to" ? language.code : offlineTo;
    const key = pairKey(from, to);
    const status = pairStatuses[key] ?? "checking";
    const selected = side === "from" ? language.code === offlineFrom : language.code === offlineTo;
    const busy = downloadingPair === key;
    const stateLabel = busy ? copy.downloading : status === "installed" ? copy.downloadedShort
      : status === "supported" ? (incompletePair === key ? copy.incomplete : copy.notDownloadedShort) : copy[status];
    return (
      <View key={language.code} style={styles.offlineRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={language.label + ", " + stateLabel}
          accessibilityState={{ selected, disabled: offlineBusy }}
          disabled={offlineBusy}
          onPress={() => {
            if (side === "from") setOfflineFrom(language.code);
            else setOfflineTo(language.code);
            setOfflineChooser(null);
          }}
          style={({ pressed }) => [styles.offlineChoice, pressed && styles.rowPressed]}
        >
          <Text style={styles.label}>{language.label}</Text>
          {selected ? <Text accessible={false} style={[styles.chevron, styles.selected]}>✓</Text> : null}
        </Pressable>
        {busy ? <ActivityIndicator accessibilityLabel={copy.downloading} style={styles.offlineAccessory} size="small" />
          : status === "supported" ? <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.download + ": " + localeLabel(from) + " → " + localeLabel(to)}
            accessibilityHint={incompletePair === key ? copy.incomplete : undefined}
            accessibilityState={{ disabled: offlineBusy }}
            disabled={offlineBusy}
            testID={"tavue.settings.offline.download." + side + "." + language.code}
            style={({ pressed }) => [styles.offlineAccessory, pressed && styles.rowPressed, offlineBusy && styles.offlineDisabled]}
            onPress={() => void downloadOffline(from, to)}
          >
            <View accessible={false} style={styles.downloadGlyph}>
              <Text style={styles.downloadArrow}>↓</Text>
              <View style={styles.downloadTray} />
            </View>
          </Pressable>
          : <Text accessible={false} style={styles.offlineBadge}>{stateLabel}</Text>}
      </View>
    );
  };
  return (<View style={styles.flow} testID="tavue.settings.flow">
            {pane === "settings" && <>
              {row(t("appearanceTitle"), () => setPane("appearance"), t(modeLabels[mode]))}
              <Text style={styles.group}>{t("menuGuide")}</Text>
              {row(t("appLanguageTitle"), () => setPane("ui"), followsSystemLanguage() ? t("appearanceSystem") : getUiLanguageLabel())}
              {row(t("langTitle"), () => setPane("translation"), getLanguageLabel())}
              {offlineShortcut && hasInstalledMenuTranslation && row(copy.title, openOffline)}
              {row(t("currencyTitle"), () => setPane("currency"), onlyOriginal ? undefined : currency)}
              {row(t("foodProfileTitle"), onFood)}
              {row(t("fbTitle"), onFeedback)}
              {row(t("aboutTavue"), () => setPane("about"), APP_VERSION)}
            </>}
            {pane === "about" && <>
              <View style={styles.about}>
                <Image source={require("../../assets/brand/muffin-icon.png")} accessible={false}
                  style={{width: 96, height: 96, borderRadius: 22}} />
                <Text style={styles.wordmark}>Tavue</Text>
                <Text style={styles.detail}>{APP_VERSION}{Constants.expoConfig?.ios?.buildNumber ? " (" + Constants.expoConfig.ios.buildNumber + ")" : ""}</Text>
                <Text style={styles.summary}>{t("aboutSummary")}</Text>
              </View>
              {row(t("privacyViewPolicy"), () => void Linking.openURL(privacyPolicyUrl).catch(() => {}))}
              {row(t("fbTitle"), onFeedback)}
              <Text style={[styles.detail, {textAlign: "center", marginVertical: 24}]}>Tavue Labs</Text>
            </>}
            {pane === "appearance" && <View style={{flexDirection: "row", gap: 12, paddingVertical: 24}}>
              {appearanceModes.map(option => {
                const dark = option === "dark" || (option === "system" && scheme === "dark");
                return <Pressable key={option} accessibilityRole="button" accessibilityLabel={t(modeLabels[option])}
                  accessibilityState={{selected: option === mode}} onPress={() => setMode(option)}
                  style={{flex: 1, alignItems: "center", paddingVertical: 18, backgroundColor: dark ? "#211B18" : "#FCF9F2",
                    borderRadius: 15, borderWidth: 1.5, borderColor: option === mode ? c.accentStrong : c.line}}>
                  <Image accessible={false} resizeMode="contain" source={require("../../assets/brand/muffin.png")} style={{width: "90%",height: 60}}/>
                  <View style={{height: 8, width: "72%", marginTop: 10, backgroundColor: dark ? "#FF927B" : "#B34229", borderRadius: 4}}/>
                </Pressable>;
              })}
            </View>}
            {pane === "appearance" && appearanceModes.map(option => row(t(modeLabels[option]), () => setMode(option), undefined, option === mode))}
            {pane === "translation" && hasInstalledMenuTranslation && row(copy.title, openOffline)}
            {pane === "ui" && row(t("appearanceSystem"), () => setUiLanguage("system"),
              followsSystemLanguage() ? getUiLanguageLabel() : undefined, followsSystemLanguage())}
            {(pane === "ui" || pane === "translation") && LANGUAGES.map(lang =>
              row(lang.label, () => pane === "ui" ? setUiLanguage(lang.code) : setLanguage(lang.code),
                undefined, (pane === "ui" ? (followsSystemLanguage() ? null : getUiLanguage()) : getLanguage()) === lang.code))}
            {pane === "offline" && <>
              <Text style={styles.intro}>{copy.intro}</Text>
              <View style={styles.languagePair}>
              {row(copy.from, () => { if (!offlineBusy) setOfflineChooser(value => value === "from" ? null : "from"); }, localeLabel(offlineFrom))}
              {offlineChooser === "from" && LANGUAGES.filter(lang => lang.code !== offlineTo).map(lang =>
                offlineRow(lang, "from"))}
              {row(copy.to, () => { if (!offlineBusy) setOfflineChooser(value => value === "to" ? null : "to"); }, localeLabel(offlineTo))}
              {offlineChooser === "to" && LANGUAGES.filter(lang => lang.code !== offlineFrom).map(lang =>
                offlineRow(lang, "to"))}
              </View>
              <View style={styles.downloadSection}>
              <Text style={styles.offlineStatus} accessibilityLiveRegion="polite">
                {downloadingPair === selectedPair ? copy.downloading : incompletePair === selectedPair && offlineStatus !== "installed" ? copy.incomplete : copy[offlineStatus]}
              </Text>
              {offlineStatus === "supported" && !offlineBusy &&
                <Pressable accessibilityRole="button" testID="tavue.settings.offline.download" onPress={() => void downloadOffline(offlineFrom, offlineTo)} style={styles.row}>
                  <Text style={styles.downloadLabel}>{copy.download}</Text>
                </Pressable>}
              </View>
            </>}
            {pane === "currency" && <>
              <View style={styles.row}>
                <Text style={[styles.label, styles.copy]}>{t("originalPrices")}</Text>
                <Switch accessibilityLabel={t("originalPrices")} value={onlyOriginal}
                  onValueChange={next => { setOnlyOriginal(next); setOriginalPricesOnly(next); }} />
              </View>
              <Text style={styles.detail}>{t("currencySub")}</Text>
              {!onlyOriginal && <View style={styles.flow}>
                {CURRENCIES.map(item => row(item.code + " · " + item.label,
                  () => onCurrency(item.code), undefined, currency === item.code))}
              </View>}
            </>}
  </View>);
}

const createStyles = (c: ThemeColors) => StyleSheet.create({
  about: { alignItems: "center", paddingVertical: 28, paddingHorizontal: 8 },
  wordmark: { fontFamily: fonts.display, fontSize: 40, color: c.text, marginTop: 10 },
  summary: { fontFamily: fonts.body, fontSize: 16, color: c.muted, lineHeight: 24, textAlign: "center", maxWidth: 360, marginTop: 16 },
  group: { fontFamily: fonts.bodyBold, fontSize: 19, color: c.text, marginTop: 22, marginBottom: 6 },
  flow: { rowGap: settingsRhythm.rowGap },
  languagePair: { rowGap: settingsRhythm.rowGap },
  downloadSection: { rowGap: space(2), paddingBottom: space(2) },
  row: { flexDirection: "row", alignItems: "center", minHeight: settingsRhythm.rowMinHeight, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line, gap: 8 },
  rowPressed: { backgroundColor: c.activeGlass },
  copy: { flex: 1, minWidth: 0 },
  label: { color: c.text, fontFamily: fonts.bodyMedium, fontSize: 16 },
  value: { color: c.accentStrong, fontFamily: fonts.bodyMedium, fontSize: 14, flexShrink: 1, textAlign: "right" },
  detail: { color: c.muted, fontFamily: fonts.body, fontSize: 12, marginVertical: 3 },
  chevron: { minWidth: 16, fontSize: 17, color: c.muted },
  selected: { color: c.accentStrong },
  intro: { color: c.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  offlineStatus: { color: c.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  offlineRow: { flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line, gap: 8 },
  offlineChoice: { flex: 1, minWidth: 0, minHeight: settingsRhythm.rowMinHeight, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8, gap: 8 },
  offlineAccessory: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  offlineBadge: { maxWidth: "48%", color: c.muted, fontFamily: fonts.body, fontSize: 12, textAlign: "right" },
  offlineDisabled: { opacity: 0.45 },
  downloadGlyph: { width: 20, height: 24, alignItems: "center", justifyContent: "center" },
  downloadArrow: { color: c.accentStrong, fontSize: 18, lineHeight: 20, marginTop: -5 },
  downloadTray: { position: "absolute", bottom: 4, width: 15, height: 6, borderColor: c.accentStrong, borderWidth: 1.5, borderTopWidth: 0, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  downloadLabel: { color: c.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 15 },
});
