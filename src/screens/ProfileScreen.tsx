import React, { useCallback, useContext, useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import type { Session } from "@supabase/supabase-js";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppearance, useThemeStyles } from "../appearance";
import AccountSignInSheet from "../components/AccountSignInSheet";
import FoodProfileSheet from "../components/FoodProfileSheet";
import FeedbackSheet from "../components/FeedbackSheet";
import SettingsPane, { type SettingsPaneKey, useSettingsPaneTitle } from "../components/SettingsPane";
import { getCurrency, setCurrency } from "../lib/currency";
import { fastScanAllowanceEnabled, useFastScanAllowance } from "../lib/fastScanAllowance";
import { hasInstalledMenuTranslation } from "../lib/installedMenuTranslation";
import { offlineMenuLanguageCopy } from "../lib/offlineMenuLanguageCopy";
import { useAdaptiveLayout } from "../components/AdaptiveLayout";
import { TAB_BAR_CONTENT_INSET } from "../components/BottomTabBar";
import { NativeProfileRail, NativeStatusTop } from "../components/nativeStatusInsets";
import {
  accountConfigured, cloudProfileEnabled, currentAccountSession, deleteAccount, finishWebAccountReturn, readAccountProfile, saveAccountProfile,
  restoreAccountPreferences, saveAccountPreferences, signOutAccount, updateAccountNickname, watchAccountSession,
} from "../lib/accountAuth";
import { getUiLanguage, useT } from "../lib/i18n";
import { profileAvatarUri, profilePhone, type AccountProfile } from "../lib/accountProfileData";
import { dietaryLabel } from "../lib/dietaryLabels";
import { EMPTY_FOOD_PROFILE, getFoodProfile, type FoodProfile } from "../lib/preferences";
import { privacyPolicyUrl } from "../lib/privacy";
import { useTabBarMinimizeOnScroll } from "../lib/tabBarScroll";
import { fonts, radius, rootTabTitle, settingsRhythm, settingsTitleStyle, space, type ThemeColors } from "../theme";

type Pane = "profile" | "edit" | "sync" | "account";
type Notice = "authSaved" | "authRestored" | "authNothingSaved" | "authProblem" | "authDeleted" | "authAppleRevoke" | "profilePhoneInvalid" | "profilePhotoError" | "profileCloudSaveError";
const avatarKey = (userId: string) => "tavue.account.avatar." + userId;
const cleanName = (x: unknown) => typeof x === "string" ? x.trim().slice(0, 40) : "";

export default function ProfileScreen({ onTabBarCompactChange }: { onTabBarCompactChange?: (compact: boolean) => void }) {
  const t = useT(), styles = useThemeStyles(createStyles), insets = useSafeAreaInsets();
  const { colors } = useAppearance();
  const statusTop = useContext(NativeStatusTop);
  const setRailBack = useContext(NativeProfileRail);
  const { bottomNavOverlay, expanded, contentWidth } = useAdaptiveLayout();
  const nativeRightGuard = Platform.OS === "ios" && (expanded || insets.right >= 35) ? Math.max(0, 72 - insets.right) : 0;
  const railBottom = bottomNavOverlay || (Platform.OS === "ios" && !expanded) ? TAB_BAR_CONTENT_INSET : space(5);
  const top = Math.max(insets.top, statusTop ?? 0);
  const handleTabBarScroll = useTabBarMinimizeOnScroll(onTabBarCompactChange);
  const [session, setSession] = useState<Session | null>(null);
  const [pane, setPane] = useState<Pane>("profile");
  const [settingsTrail, setSettingsTrail] = useState<SettingsPaneKey[]>([]);
  const settingsPane = settingsTrail.at(-1) ?? null;
  const settingsTitle = useSettingsPaneTitle(settingsPane);
  const [currency, setProfileCurrency] = useState(getCurrency);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showSignIn, setShowSignIn] = useState(false);
  const [showDietary, setShowDietary] = useState(false);
  const [foodProfile, setFoodProfile] = useState<FoodProfile | null>(null);
  const uiLanguage = getUiLanguage();
  const dietaryTitle = dietaryLabel(uiLanguage, "title");
  const diet = foodProfile ?? EMPTY_FOOD_PROFILE;
  const preferenceLabels = [
    ...(diet.diet === "none" ? [] : [dietaryLabel(uiLanguage, diet.diet)]),
    ...(diet.preferSpicy ? [dietaryLabel(uiLanguage, "spicy")] : []),
    ...diet.avoid.map(value => dietaryLabel(uiLanguage, value)),
    ...(diet.allergens.length ? [dietaryLabel(uiLanguage, "allergens") + " · " + diet.allergens.length] : []),
  ];

  useEffect(() => {
    if (!session?.user.id) return;
    let live = true;
    void getFoodProfile().then(value => { if (live) setFoodProfile(value); });
    return () => { live = false; };
  }, [session?.user.id]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const user = session?.user;
  const { allowance } = useFastScanAllowance();
  const userId = user?.id;
  const [cloudRecord, setCloudRecord] = useState<{ userId: string; profile?: AccountProfile | null } | null>(null);
  const [profileReload, setProfileReload] = useState(0);
  const userProfile = cloudRecord && userId && cloudRecord.userId === userId ? cloudRecord.profile : undefined;
  const nickname = userProfile ? userProfile.nickname : cleanName(user?.user_metadata.tavue_nickname);
  const display = nickname || cleanName(user?.user_metadata.full_name) || t("tabProfile");
  const [nameDraft, setNameDraft] = useState("");
  const [avatar, setAvatar] = useState<{ userId: string; uri: string } | null>(null);
  const [photoDraft, setPhotoDraft] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [photoChanged, setPhotoChanged] = useState(false);
  const [photoPhase, setPhotoPhase] = useState<"opening" | "preparing" | null>(null);
  const closeSignIn = useCallback(() => setShowSignIn(false), []);

  useEffect(() => {
    if (!accountConfigured) return;
    let live = true;
    let stop: (() => void) | undefined;
    try {
      stop = watchAccountSession(value => { if (live) setSession(value); });
      void finishWebAccountReturn().then(currentAccountSession).then(value => {
        if (live) setSession(value);
      }).catch(() => { if (live) setNotice("authProblem"); });
    } catch { setNotice("authProblem"); }
    return () => { live = false; stop?.(); };
  }, []);

  useEffect(() => {
    let live = true;
    setAvatar(null);
    setPane("profile"); setConfirm(false); setPhotoDraft(null); setNameDraft("");
    if (userId) void AsyncStorage.getItem(avatarKey(userId)).then(uri => {
      if (live && uri?.startsWith("data:image/jpeg;base64,")) setAvatar({ userId, uri });
    }).catch(() => {});
    return () => { live = false; };
  }, [userId]);

  useEffect(() => {
    if (!cloudProfileEnabled || !userId) return;
    let live = true;
    setCloudRecord(null);
    void readAccountProfile(userId).then(profile => { if (live) setCloudRecord({ userId, profile }); })
      .catch(() => { if (live) setCloudRecord({ userId }); });
    return () => { live = false; };
  }, [userId, profileReload]);

  const localAvatar = avatar?.userId === userId ? avatar?.uri ?? null : null;
  const liveAvatar = profileAvatarUri(userProfile?.avatar_jpeg ?? null, userProfile?.avatar_set === true, localAvatar);
  const profileReady = !cloudProfileEnabled || userProfile !== undefined;
  const changed = nameDraft.trim() !== nickname || photoChanged ||
    (cloudProfileEnabled && phoneDraft.trim() !== (userProfile?.phone ?? ""));
  const editDisabled = busy || !profileReady;
  const go = useCallback((next: Pane) => { setNotice(null); setConfirm(false); setPane(next); }, []);
  const pushSettings = useCallback((next: SettingsPaneKey) => {
    setSettingsTrail(previous => previous.at(-1) === next ? previous : [...previous, next]);
  }, []);
  const onPaneBack = useCallback(() => {
    if (busy) return;
    if (settingsPane) setSettingsTrail(previous => previous.slice(0, -1));
    else if (pane !== "profile") go(pane === "sync" ? "account" : "profile");
  }, [busy, pane, go, settingsPane]);
  useLayoutEffect(() => {
    if (!setRailBack || (pane === "profile" && !settingsPane)) return;
    setRailBack({ onPress: onPaneBack, disabled: busy });
    return () => setRailBack(null);
  }, [setRailBack, pane, onPaneBack, busy, settingsPane]);
  function edit() {
    setNameDraft(nickname); setPhotoDraft(liveAvatar); setPhoneDraft(userProfile?.phone ?? "");
    setPhotoChanged(false); go("edit");
  }
  useEffect(() => {
    if (pane === "edit" && userProfile !== undefined && cloudProfileEnabled) {
      setNameDraft(userProfile?.nickname ?? cleanName(session?.user.user_metadata.tavue_nickname));
      setPhotoDraft(profileAvatarUri(userProfile?.avatar_jpeg ?? null, userProfile?.avatar_set === true, localAvatar));
      setPhoneDraft(userProfile?.phone ?? "");
      setPhotoChanged(false);
    }
  // Draft initializes only when a cloud read resolves, never on a keystroke.
  }, [userProfile, pane]);
  async function pickAvatar() {
    if (editDisabled || !userId) return;
    setBusy(true); setPhotoPhase("opening"); setNotice(null);
    try {
      // Let the button paint its opening state before presenting the iOS picker.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: false, quality: 1 });
      if (result.canceled) return;
      setPhotoPhase("preparing");
      const a = result.assets[0];
      const side = Math.min(a.width, a.height);
      if (!side) throw Error("Invalid image");
      const image = await manipulateAsync(a.uri, [
        { crop: { originX: Math.floor((a.width - side) / 2), originY: Math.floor((a.height - side) / 2), width: side, height: side } },
        { resize: { width: 192 } },
      ], { compress: 0.8, format: SaveFormat.JPEG, base64: true });
      if (!image.base64 || image.base64.length > 120000) throw Error("Invalid image");
      setPhotoDraft("data:image/jpeg;base64," + image.base64);
      setPhotoChanged(true);
    } catch { setNotice("profilePhotoError"); }
    finally { setPhotoPhase(null); setBusy(false); }
  }
  function showPhotoOptions() {
    if (editDisabled || !photoDraft) return;
    Alert.alert(t("profilePhotoOptions"), undefined, [
      { text: t("profileRemovePhoto"), style: "destructive", onPress: () => { setPhotoDraft(null); setPhotoChanged(true); } },
      { text: t("cancelLabel"), style: "cancel" },
    ]);
  }
  async function perform(op: "edit" | "save" | "restore" | "logout" | "delete") {
    if (busy || !user) return;
    setBusy(true); setNotice(null);
    try {
      if (op === "edit") {
        if (!changed || !profileReady) return;
        if (cloudProfileEnabled) {
          if (profilePhone(phoneDraft) === undefined) { setNotice("profilePhoneInvalid"); return; }
          const profile = await saveAccountProfile(user.id, nameDraft, phoneDraft, photoDraft, photoChanged);
          setCloudRecord({ userId: user.id, profile });
          if (photoChanged) {
            await AsyncStorage.removeItem(avatarKey(user.id)).catch(() => {});
            setAvatar(null);
          }
        } else {
          if (nameDraft.trim() !== nickname) await updateAccountNickname(nameDraft);
          if (photoChanged) {
            if (photoDraft) { await AsyncStorage.setItem(avatarKey(user.id), photoDraft); setAvatar({ userId: user.id, uri: photoDraft }); }
            else { await AsyncStorage.removeItem(avatarKey(user.id)); setAvatar(null); }
          }
        }
        setPhotoDraft(null); setPhotoChanged(false); setPane("profile");
      } else if (op === "save") { await saveAccountPreferences(user.id); setNotice("authSaved"); }
      else if (op === "restore") {
        const restored = await restoreAccountPreferences(user.id);
        if (restored) setFoodProfile(await getFoodProfile());
        setNotice(restored ? "authRestored" : "authNothingSaved");
      }
      else if (op === "logout") { await signOutAccount(); setSession(null); }
      else {
        await deleteAccount();
        await AsyncStorage.removeItem(avatarKey(user.id)).catch(() => {});
        setSession(null);
        const apple = user.app_metadata.provider === "apple" || user.app_metadata.providers?.includes("apple");
        setNotice(apple ? "authAppleRevoke" : "authDeleted");
      }
    } catch { setNotice(op === "edit" && cloudProfileEnabled ? "profileCloudSaveError" : "authProblem"); }
    finally { setBusy(false); }
  }
  const avatarView = (uri?: string | null, editable = false) => {
    const letter = Array.from((editable && nameDraft.trim()) || display)[0] || "T";
    return <View style={[styles.avatar, editable && styles.editAvatar]}>{uri ? <Image source={{ uri }} style={styles.avatarImage} accessible={false} />
      : <Text style={styles.avatarLetter} accessible={false}>{letter.toLocaleUpperCase()}</Text>}</View>;
  };
  const row = (label: string, onPress: () => void, options?: { arrow?: boolean; danger?: boolean; testID?: string }) => (
    <Pressable accessibilityRole="button" testID={options?.testID} disabled={busy} style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={onPress}>
      <Text style={[styles.rowText, options?.danger && styles.danger]}>{label}</Text>
      {options?.arrow && <Text style={styles.arrow} accessible={false}>›</Text>}
    </Pressable>
  );
  const title = settingsPane ? settingsTitle : pane === "edit" ? t("profileEdit") : pane === "sync" ? t("profileSync") : pane === "account" ? t("profileAccount") : t("tabProfile");
  return <View style={[styles.page, { paddingRight: nativeRightGuard }]}>
    <ScrollView key={settingsPane ?? pane} showsVerticalScrollIndicator={false} onScroll={handleTabBarScroll} scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[styles.content, { maxWidth: Math.min(508, Math.max(280, contentWidth - nativeRightGuard)), paddingTop: top + space(5), paddingBottom: insets.bottom + railBottom }]}>
      {(settingsPane || pane !== "profile") && !setRailBack && row("‹  " + t(settingsPane ? "backWord" : pane === "sync" ? "profileAccount" : "tabProfile"), onPaneBack)}
      <Text style={pane === "profile" && !settingsPane ? styles.rootTitle : styles.title} accessibilityRole="header">{title}</Text>
      {settingsPane ? <SettingsPane pane={settingsPane} setPane={pushSettings} currency={currency}
        onCurrency={value => setProfileCurrency(setCurrency(value))} onFood={() => setShowDietary(true)}
        onFeedback={() => setShowFeedback(true)} /> : !user ? <>
        <View style={styles.card}>
          <Text style={styles.name}>{t("authGuest")}</Text>
          <Text style={styles.sub}>{t("authGuestBody")}</Text>
          <Pressable accessibilityRole="button" testID="tavue.profile.sign-in" style={styles.primary} onPress={() => setShowSignIn(true)}>
            <Text style={styles.primaryText}>{t("profileSignIn")}</Text>
          </Pressable>
        </View>
        <Pressable style={styles.link} accessibilityRole="link" onPress={() => void Linking.openURL(privacyPolicyUrl).catch(() => {})}>
          <Text style={styles.linkText}>{t("privacyViewPolicy")}</Text>
        </Pressable>
      </> : pane === "profile" ? <>
        <LinearGradient colors={[colors.surfaceRaised, colors.surface, colors.accentWash]} locations={[0, 0.72, 1]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.pass}>
          <Text style={styles.passBrand} accessible={false}>TAVUE</Text>
          <View style={styles.identity}>
            {avatarView(liveAvatar)}
            <View style={styles.identityText}><Text numberOfLines={1} style={styles.name}>{display}</Text>
              {!!user.email && <Text numberOfLines={1} style={styles.sub}>{user.email}</Text>}
            </View>
            <View style={styles.passPerforation} accessible={false} />
            <Pressable accessibilityRole="button" accessibilityLabel={t("profileEdit")} testID="tavue.profile.edit"
              style={({ pressed }) => [styles.edit, pressed && styles.pressed]} onPress={edit}>
              <Text style={styles.linkText}>{t("profileEditShort")}</Text>
            </Pressable>
          </View>
        </LinearGradient>
        <Pressable accessibilityRole="button" accessibilityLabel={dietaryTitle}
          accessibilityHint={preferenceLabels.join(", ") || undefined} testID="tavue.profile.dietary"
          style={({ pressed }) => [styles.dietarySummary, pressed && styles.pressed]} onPress={() => setShowDietary(true)}>
          <View style={styles.row}>
            <Text style={styles.rowText}>{dietaryTitle}</Text>
            <Text style={styles.arrow} accessible={false}>›</Text>
          </View>
          {preferenceLabels.length ? <View style={styles.chips} accessible={false}>
            {preferenceLabels.slice(0, 3).map((label, i) => <Text key={i} numberOfLines={1} style={styles.chip}>{label}</Text>)}
            {preferenceLabels.length > 3 && <Text style={styles.chip}>+{preferenceLabels.length - 3}</Text>}
          </View> : foodProfile && <Text style={[styles.sub, styles.dietaryEmpty]}>{dietaryLabel(uiLanguage, "none")}</Text>}
        </Pressable>
        <View style={styles.list} testID="tavue.profile.account-section">
          {row(t("profileAccount"), () => go("account"), { arrow: true, testID: "tavue.profile.account" })}
        </View>
      </> : pane === "edit" ? <>
        <View style={styles.editPortrait}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("profileChangePhoto")}
            disabled={editDisabled} onPress={() => void pickAvatar()}>
            {avatarView(photoDraft, true)}
          </Pressable>
          <View style={styles.photoActions}>
            <Pressable accessibilityRole="button" testID="tavue.profile.change-photo" onPress={() => void pickAvatar()} disabled={editDisabled}
              style={({ pressed }) => [styles.photoAction, pressed && styles.pressed]}>
              {photoPhase && <ActivityIndicator size="small" color={colors.accentStrong} />}
              <Text style={styles.linkText}>{t(photoPhase === "opening" ? "profilePhotoOpening" : photoPhase === "preparing" ? "profilePhotoPreparing" : "profileChangePhoto")}</Text>
            </Pressable>
            {!!photoDraft && <Pressable accessibilityRole="button" accessibilityLabel={t("profilePhotoOptions")} testID="tavue.profile.photo-options"
              disabled={editDisabled} onPress={showPhotoOptions} style={styles.photoMenu}>
              <Text style={styles.photoMenuGlyph} accessible={false}>⋯</Text>
            </Pressable>}
          </View>
          <Text style={[styles.sub, styles.editHelper]}>{t(cloudProfileEnabled
            ? (!userProfile?.avatar_set && localAvatar && !photoChanged ? "profilePhotoLegacy" : "profilePhotoCloud")
            : "profilePhotoLocal")}</Text>
        </View>
        <View style={styles.editDetails}>
          <View style={styles.editFieldRow}>
            <Text style={styles.fieldLabel}>{t("profileNickname")}</Text>
            <TextInput style={styles.profileField} value={nameDraft} onChangeText={setNameDraft} autoCapitalize="words" maxLength={40}
              accessibilityLabel={t("profileNickname")} placeholder={display} placeholderTextColor={styles.sub.color} editable={!editDisabled} />
          </View>
          <View style={styles.divider} />
          <View style={styles.editFieldRow}>
            <Text style={styles.fieldLabel}>{t("profileEmail")}</Text>
            <Text style={styles.readOnlyField} selectable>{user.email || t("profileEmailUnavailable")}</Text>
          </View>
          {cloudProfileEnabled && <>
            <View style={styles.divider} />
            <View style={styles.editFieldRow}>
              <Text style={styles.fieldLabel}>{t("profilePhoneOptional")}</Text>
              <TextInput style={styles.profileField} value={phoneDraft} onChangeText={setPhoneDraft} keyboardType="phone-pad" maxLength={28}
                textContentType="telephoneNumber" autoComplete="tel" accessibilityLabel={t("profilePhoneOptional")}
                placeholder={t("profileAddPhone")} placeholderTextColor={styles.sub.color} editable={!editDisabled} />
            </View>
          </>}
        </View>
        {cloudProfileEnabled && !profileReady && <Text style={styles.sub} accessibilityLiveRegion="polite">
          {t(cloudRecord?.userId === userId ? "profileCloudUnavailable" : "profileCloudLoading")}
        </Text>}
        {cloudProfileEnabled && !profileReady && cloudRecord?.userId === userId &&
          row(t("profileCloudRetry"), () => setProfileReload(revision => revision + 1))}
        <Pressable accessibilityRole="button" testID="tavue.profile.save" disabled={editDisabled || !changed}
          style={({ pressed }) => [styles.primary, styles.editSave, (editDisabled || !changed) && styles.editSaveDisabled, pressed && styles.pressed]}
          onPress={() => void perform("edit")}>
          <Text style={styles.primaryText}>{t(busy && !photoPhase ? "profileSaving" : "profileSave")}</Text>
        </Pressable>
      </> : pane === "sync" ? <View style={styles.list}>
        <Text style={styles.caption}>{t("authBody")} {t("authLocal")}</Text>
        {row(t("authSavePrefs"), () => void perform("save"))}
        <View style={styles.divider} />
        {row(t("authRestorePrefs"), () => void perform("restore"))}
      </View> : <>
        <View style={styles.list} testID="tavue.profile.account-preferences">
          {user.email ? <Text style={styles.caption}>{user.email}</Text> : null}
          {row(t("profileSync"), () => go("sync"), { arrow: true })}
          <View style={styles.divider} />
          {row(t("privacyViewPolicy"), () => void Linking.openURL(privacyPolicyUrl).catch(() => {}), { arrow: true })}
        </View>
        <View style={styles.list} testID="tavue.profile.account-session">
          {row(t("authSignOut"), () => void perform("logout"))}
        </View>
        <View style={styles.list} testID="tavue.profile.account-delete">
          {confirm ? <><Text style={styles.caption}>{t("authDeleteConfirm")}</Text>
            {row(t("authCancelDelete"), () => setConfirm(false))}
            <View style={styles.divider} />
            {row(t("authDelete"), () => void perform("delete"), { danger: true })}</>
            : row(t("authDelete"), () => setConfirm(true), { danger: true })}
        </View>
      </>}
      {pane === "profile" && !settingsPane && <View style={styles.list}>
        {row(t("settingsTitle"), () => { setProfileCurrency(getCurrency()); pushSettings("settings"); }, { arrow: true, testID: "tavue.profile.settings" })}
        {hasInstalledMenuTranslation && <><View style={styles.divider} />
          {row(offlineMenuLanguageCopy(uiLanguage).title, () => pushSettings("offline"), { arrow: true, testID: "tavue.profile.offline-languages" })}
        </>}
      </View>}
      {fastScanAllowanceEnabled && user && pane === "profile" && !settingsPane && (
        <View style={styles.card} testID="tavue.profile.fast-scan-allowance">
          <Text accessibilityRole="header" style={styles.rowText}>{t("fastScanTitle")}</Text>
          <Text style={styles.sub}>{allowance?.unlimited ? t("fastScanOwnerDetail")
            : allowance ? (allowance.remaining === 0 ? t("fastScanDepleted") : t("fastScanRemaining").replace("{count}", String(allowance.remaining)))
              + "\n" + t("fastScanReset")
              + (allowance.bonusRemaining ? "\n" + t("fastScanBonusRemaining").replace("{count}", String(allowance.bonusRemaining)) : "")
            : t("fastScanUnavailable")}</Text>
        </View>
      )}
      {!!notice && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.caption}>{notice === "authAppleRevoke" ? t("authDeleted") + " " : ""}{t(notice)}</Text>}
    </ScrollView>
    <AccountSignInSheet visible={showSignIn} onClose={closeSignIn} />
    <FoodProfileSheet visible={showDietary} onClose={() => setShowDietary(false)} onSaved={setFoodProfile} />
    <FeedbackSheet visible={showFeedback} onClose={() => setShowFeedback(false)} />
  </View>;
}

const createStyles = (c: ThemeColors) => StyleSheet.create({
  page: { flex: 1 },
  content: { width: "100%", alignSelf: "center", paddingHorizontal: space(5), rowGap: settingsRhythm.sectionGap },
  rootTitle: { ...rootTabTitle, color: c.text },
  title: { color: c.text, ...settingsTitleStyle },
  card: { borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, borderRadius: radius.card, padding: space(4), gap: space(2) },
  pass: { borderRadius: radius.card, paddingHorizontal: space(4), paddingTop: space(3), paddingBottom: space(4), gap: space(2) },
  passBrand: { color: c.accentStrong, fontFamily: fonts.mono, letterSpacing: 2.8, fontSize: 10 },
  passPerforation: { height: 38, borderLeftWidth: 1, borderStyle: "dashed", borderColor: c.lineStrong },
  dietarySummary: { backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: space(4), paddingVertical: space(1) },
  dietaryEmpty: { paddingBottom: space(3) },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space(1), paddingBottom: space(3) },
  chip: { maxWidth: "100%", paddingHorizontal: space(2), paddingVertical: space(1), borderRadius: radius.pill,
    backgroundColor: c.accentWash, color: c.text, fontFamily: fonts.bodySemibold, fontSize: 11 },
  identity: { flexDirection: "row", alignItems: "center", gap: space(3) },
  identityText: { flex: 1, minWidth: 0, gap: 3 },
  name: { color: c.text, fontFamily: fonts.bodyBold, fontSize: 17, lineHeight: 23 },
  sub: { color: c.muted, fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  avatar: { width: 47, height: 47, borderRadius: 24, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: c.accentWash },
  avatarImage: { width: "100%", height: "100%" },
  avatarLetter: { color: c.accentStrong, fontFamily: fonts.bodyBold, fontSize: 19 },
  edit: { minHeight: 44, paddingHorizontal: 5, justifyContent: "center" },
  editPortrait: { alignItems: "center", paddingVertical: space(2), gap: space(2) },
  editAvatar: { width: 84, height: 84, borderRadius: 42, borderWidth: StyleSheet.hairlineWidth, borderColor: c.lineStrong },
  photoActions: { flexDirection: "row", alignItems: "center", gap: space(1) },
  photoAction: { minHeight: 44, justifyContent: "center", flexDirection: "row", alignItems: "center", paddingHorizontal: space(2), gap: space(2) },
  photoMenu: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: c.surface },
  photoMenuGlyph: { color: c.muted, fontSize: 21, fontFamily: fonts.bodySemibold },
  editHelper: { maxWidth: 300, textAlign: "center" },
  editDetails: { backgroundColor: c.surface, borderRadius: radius.card, paddingHorizontal: space(4) },
  editFieldRow: { paddingTop: space(3), paddingBottom: space(2), rowGap: 3 },
  profileField: { minHeight: 33, paddingVertical: 0, paddingHorizontal: 0, color: c.text, fontFamily: fonts.body, fontSize: 16 },
  readOnlyField: { minHeight: 25, color: c.muted, fontFamily: fonts.body, fontSize: 15 },
  editSave: { minHeight: 44, marginTop: 0 },
  editSaveDisabled: { opacity: 0.5 },
  list: { backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, borderRadius: radius.card, paddingHorizontal: space(4), overflow: "hidden" },
  row: { minHeight: settingsRhythm.rowMinHeight, paddingVertical: space(2), flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space(3) },
  rowText: { flexShrink: 1, color: c.text, fontFamily: fonts.bodySemibold, fontSize: 14 },
  arrow: { color: c.muted, fontSize: 21 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.line },
  caption: { color: c.muted, fontFamily: fonts.body, fontSize: 12, lineHeight: 18, paddingVertical: space(3) },
  fieldLabel: { color: c.muted, fontFamily: fonts.bodySemibold, fontSize: 12 },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { color: c.accentStrong, fontFamily: fonts.bodyBold, fontSize: 13 },
  primary: { minHeight: 44, backgroundColor: c.primaryAction, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, marginTop: 5 },
  primaryText: { color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 14 },
  danger: { color: c.accentStrong },
  pressed: { opacity: 0.7 },
});
