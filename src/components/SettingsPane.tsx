import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useAppearance, useThemeStyles, appearanceModes } from "../appearance";
import { CURRENCIES, CurrencyCode, getOriginalPricesOnly, setOriginalPricesOnly } from "../lib/currency";
import { getInstalledMenuTranslationStatus, hasInstalledMenuTranslation, prepareInstalledMenuTranslation } from "../lib/installedMenuTranslation";
import { offlineMenuLanguageCopy } from "../lib/offlineMenuLanguageCopy";
import { getUiLanguage, getUiLanguageLabel, getLanguage, getLanguageLabel, LANGUAGES, setLanguage, setUiLanguage, useT } from "../lib/i18n";
import { fonts, settingsRhythm, space, ThemeColors } from "../theme";

export type SettingsPaneKey = "settings" | "appearance" | "ui" | "translation" | "currency" | "offline";
const localeLabel = (code: string) => LANGUAGES.find(lang => lang.code === code)?.label ?? code;
const modeLabels = { system: "appearanceSystem", light: "appearanceLight", dark: "appearanceDark" } as const;

export function useSettingsPaneTitle(pane: SettingsPaneKey | null) {
  const t = useT();
  if (!pane) return "";
  if (pane === "offline") return offlineMenuLanguageCopy(getUiLanguage()).title;
  return t(pane === "settings" ? "settingsTitle" : pane === "appearance" ? "appearanceTitle" :
    pane === "ui" ? "appLanguageTitle" : pane === "translation" ? "langTitle" : "currencyTitle");
}

export default function SettingsPane({ pane, setPane, currency, onCurrency, onFood, onFeedback, offlineShortcut = true }: {
  pane: SettingsPaneKey; setPane: (pane: SettingsPaneKey) => void; currency: CurrencyCode;
  onCurrency: (currency: CurrencyCode) => void; onFood: () => void; onFeedback: () => void; offlineShortcut?: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const { mode, setMode } = useAppearance();
  const copy = offlineMenuLanguageCopy(getUiLanguage());
  const [offlineFrom, setOfflineFrom] = useState(getLanguage);
  const [offlineTo, setOfflineTo] = useState(() => getLanguage() === "English" ? "Chinese (Simplified)" : "English");
  const [offlineChooser, setOfflineChooser] = useState<"from" | "to" | null>(null);
  type PairStatus = Awaited<ReturnType<typeof getInstalledMenuTranslationStatus>>;
  const [offlineStatus, setOfflineStatus] = useState<PairStatus | "checking">("checking");
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineIncomplete, setOfflineIncomplete] = useState(false);
  useEffect(() => {
    if (pane !== "offline") return;
    let current = true;
    setOfflineStatus("checking");
    setOfflineIncomplete(false);
    void getInstalledMenuTranslationStatus(offlineFrom, offlineTo).then(status => {
      if (current) setOfflineStatus(status);
    }).catch(() => { if (current) setOfflineStatus("unavailable"); });
    return () => { current = false; };
  }, [pane, offlineFrom, offlineTo]);

  function openOffline() {
    if (offlineBusy) return;
    const from = getLanguage();
    setOfflineFrom(from);
    setOfflineTo(current => current !== from ? current : from === "English" ? "Chinese (Simplified)" : "English");
    setOfflineChooser(null);
    setPane("offline");
  }

  async function downloadOffline() {
    if (offlineBusy || offlineStatus !== "supported") return;
    setOfflineBusy(true);
    setOfflineIncomplete(false);
    try {
      const status = await prepareInstalledMenuTranslation(offlineFrom, offlineTo, { title: copy.download, message: copy.intro, close: t("closeLabel") });
      setOfflineStatus(status);
      if (status === "supported") setOfflineIncomplete(true);
    } catch {
      setOfflineIncomplete(true);
    } finally { setOfflineBusy(false); }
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
  return (<View style={styles.flow} testID="tavue.settings.flow">
            {pane === "settings" && <>
              {row(t("appearanceTitle"), () => setPane("appearance"), t(modeLabels[mode]))}
              {row(t("appLanguageTitle"), () => setPane("ui"), getUiLanguageLabel())}
              {row(t("langTitle"), () => setPane("translation"), getLanguageLabel())}
              {offlineShortcut && hasInstalledMenuTranslation && row(copy.title, openOffline)}
              {row(t("currencyTitle"), () => setPane("currency"), onlyOriginal ? undefined : currency)}
              {row(t("foodProfileTitle"), onFood)}
              {row(t("fbTitle"), onFeedback)}
            </>}
            {pane === "appearance" && appearanceModes.map(option => row(t(modeLabels[option]), () => setMode(option), undefined, option === mode))}
            {pane === "translation" && hasInstalledMenuTranslation && row(copy.title, openOffline)}
            {(pane === "ui" || pane === "translation") && LANGUAGES.map(lang =>
              row(lang.label, () => pane === "ui" ? setUiLanguage(lang.code) : setLanguage(lang.code, true),
                undefined, (pane === "ui" ? getUiLanguage() : getLanguage()) === lang.code))}
            {pane === "offline" && <>
              <Text style={styles.intro}>{copy.intro}</Text>
              <View style={styles.languagePair}>
              {row(copy.from, () => { if (!offlineBusy) setOfflineChooser(value => value === "from" ? null : "from"); }, localeLabel(offlineFrom))}
              {offlineChooser === "from" && LANGUAGES.filter(lang => lang.code !== offlineTo).map(lang =>
                row(lang.label, () => { if (lang.code !== offlineFrom) { setOfflineStatus("checking"); setOfflineFrom(lang.code); } setOfflineChooser(null); }, undefined, lang.code === offlineFrom))}
              {row(copy.to, () => { if (!offlineBusy) setOfflineChooser(value => value === "to" ? null : "to"); }, localeLabel(offlineTo))}
              {offlineChooser === "to" && LANGUAGES.filter(lang => lang.code !== offlineFrom).map(lang =>
                row(lang.label, () => { if (lang.code !== offlineTo) { setOfflineStatus("checking"); setOfflineTo(lang.code); } setOfflineChooser(null); }, undefined, lang.code === offlineTo))}
              </View>
              <View style={styles.downloadSection}>
              <Text style={styles.offlineStatus} accessibilityLiveRegion="polite">
                {offlineBusy ? copy.downloading : offlineIncomplete ? copy.incomplete : copy[offlineStatus]}
              </Text>
              {offlineStatus === "supported" && !offlineBusy &&
                <Pressable accessibilityRole="button" testID="tavue.settings.offline.download" onPress={() => void downloadOffline()} style={styles.row}>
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
  flow: { rowGap: settingsRhythm.rowGap },
  languagePair: { rowGap: settingsRhythm.rowGap },
  downloadSection: { rowGap: space(2), paddingBottom: space(2) },
  row: { flexDirection: "row", alignItems: "center", minHeight: settingsRhythm.rowMinHeight, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line, gap: 8 },
  rowPressed: { backgroundColor: c.activeGlass },
  copy: { flex: 1, minWidth: 0 },
  label: { color: c.text, fontFamily: fonts.bodySemibold, fontSize: 15 },
  value: { color: c.muted, fontFamily: fonts.body, fontSize: 12, flexShrink: 1, textAlign: "right" },
  detail: { color: c.muted, fontFamily: fonts.body, fontSize: 12, marginVertical: 3 },
  chevron: { minWidth: 16, fontSize: 17, color: c.muted },
  selected: { color: c.accentStrong },
  intro: { color: c.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  offlineStatus: { color: c.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  downloadLabel: { color: c.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 15 },
});
