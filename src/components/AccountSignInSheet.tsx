import { useReducedMotion } from "../lib/useReducedMotion";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemeStyles } from "../appearance";
import { useT } from "../lib/i18n";
import { fonts, radius, space, type ThemeColors } from "../theme";
import DraggableSheet from "./DraggableSheet";
import { useAdaptiveLayout } from "./AdaptiveLayout";
import { accountConfigured, signInWithAccountProvider, sendAccountCode, verifyAccountCode, verifyAccountPasswordCode, signInWithAccountPassword } from "../lib/accountAuth";

type Provider = "apple" | "google" | "email";
type EmailMode = "password" | "signin" | "create" | "recover";
const validAddress = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const minPassword = 12;

export default function AccountSignInSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const styles = useThemeStyles(createStyles);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const layout = useAdaptiveLayout();
  const expanded = layout.expanded || width >= 620 || (width >= 430 && width >= height * 0.66);
  const sideClearance = Math.max(insets.right, expanded && Platform.OS === "ios" ? 72 : 0);
  const [previewPressed, setPreviewPressed] = useState(false);
  const [stage, setStage] = useState<"providers" | "email" | "code" | "newPassword">("providers");
  const [mode, setMode] = useState<EmailMode>("password");
  const [password, setPassword] = useState("");
  const proof = useRef<((password: string) => Promise<void>) | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<false | "authProblem" | "authPasswordRules" | "authPasswordExpired" | "authPasswordRejected" | "authPasswordSavedSignIn" | "authEmailCredentials" | "authEmailCodeExpired" | "authEmailRateLimited">(false);
  const submitting = useRef(false);
  const [resendAt, setResendAt] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const close = () => { if (!busy) onClose(); };
  function emailMode(next: EmailMode) {
    proof.current = null;
    setMode(next); setStage("email"); setPassword(""); setCode(""); setError(false);
  }

  async function handleProvider(provider: Provider) {
    if (!accountConfigured) { setPreviewPressed(true); return; }
    if (provider === "email") { emailMode("password"); return; }
    if (busy) return;
    setBusy(true); setError(false);
    try {
      const outcome = await signInWithAccountProvider(provider);
      if (outcome === "complete") onClose();
    } catch { setError("authProblem"); }
    finally { setBusy(false); }
  }

  async function submitEmail(resend = false) {
    if (submitting.current || busy || (resend && Date.now() < resendAt) || !validAddress(email)) return;
    if (stage === "code" && !resend && !/^\d{6}$/.test(code)) return;
    if (stage === "email" && mode === "password" && !password) return;
    if (stage === "newPassword" && password.length < minPassword) {
      setError("authPasswordRules");
      return;
    }
    if (stage === "newPassword" && !proof.current) {
      setError("authPasswordExpired");
      return;
    }
    const address = email.trim();
    submitting.current = true;
    Keyboard.dismiss();
    setBusy(true); setError(false);
    try {
      if (stage === "email" && mode === "password") {
        await signInWithAccountPassword(address, password);
        onClose();
      } else if (stage === "email" || resend) {
        if (mode === "password") return;
        await sendAccountCode(address, mode);
        const now = Date.now(); setClock(now); setResendAt(now + 60_000); setCode(""); setStage("code");
      } else if (stage === "code") {
        if (mode === "signin") { await verifyAccountCode(address, code); onClose(); }
        else if (mode === "create" || mode === "recover") {
          proof.current = await verifyAccountPasswordCode(address, code, mode);
          setCode(""); setStage("newPassword");
        }
      } else if (stage === "newPassword" && proof.current) {
        await proof.current(password);
        proof.current = null;
        onClose();
      }
    } catch (failure) {
      const code = (failure as { code?: string })?.code;
      if (stage === "newPassword") {
        if (code === "tavue_password_saved") {
          emailMode("password");
          setError("authPasswordSavedSignIn");
        } else if (code === "tavue_proof_expired" || code === "session_not_found" || code === "session_expired" || code === "reauthentication_needed") {
          emailMode(mode);
          setError("authPasswordExpired");
        } else {
          setError(code === "weak_password" || code === "same_password" ? "authPasswordRejected" : "authProblem");
        }
      } else if (mode === "password" && (code === "invalid_credentials" || code === "email_not_confirmed")) {
        setError("authEmailCredentials");
      } else if (stage === "code" && (code === "otp_expired" || code === "validation_failed")) {
        setError("authEmailCodeExpired");
      } else if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit") {
        setError("authEmailRateLimited");
      } else setError("authProblem");
    }
    finally { submitting.current = false; setBusy(false); }
  }

  useEffect(() => {
    if (!visible) {
      setPreviewPressed(false); setStage("providers"); setMode("password"); setError(false); setEmail(""); setCode(""); setPassword(""); setResendAt(0); proof.current = null;
    }
    if (!visible || Platform.OS !== "web" || typeof window === "undefined") return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !busy) onClose();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [visible, onClose, busy]);

  useEffect(() => {
    if (!visible || stage !== "code" || !resendAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible, stage, resendAt]);
  const remaining = Math.max(0, Math.ceil((resendAt - clock) / 1000));

  const providers = [
    { id: "apple", label: t("authApple"), icon: require("./auth-icons/apple.png") },
    { id: "google", label: t("authGoogle"), icon: require("./auth-icons/google.png") },
    { id: "email", label: t("profileEmailAccess"), icon: require("./auth-icons/email.png") },
  ] as const;
  const visibleProviders = providers.filter(({ id }) => !accountConfigured ||
    (id === "google" || (id === "apple" && Platform.OS === "ios") ||
      (id === "email" && process.env.EXPO_PUBLIC_TAVUE_EMAIL_AUTH === "1")));

  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[
        styles.backdrop, expanded && styles.expandedBackdrop,
        { paddingTop: insets.top + (expanded ? 12 : 0), paddingRight: sideClearance + (expanded ? 16 : 0), paddingLeft: insets.left + (expanded ? 16 : 0),
          paddingBottom: expanded ? insets.bottom : 0 },
      ]}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} />
        <DraggableSheet active={visible} onClose={close} disabled={busy} nativeID="tavue-account-sheet"
          handleTestID="tavue.account.grip" handleStyle={styles.handle}
          style={[styles.sheet, expanded && styles.wideSheet, { maxHeight: height - insets.top - insets.bottom - 16 }]}>
          <Pressable style={styles.close} accessibilityRole="button"
            accessibilityLabel={t("closeLabel")} onPress={close} disabled={busy}>
            <Text style={styles.closeText}>×</Text>
          </Pressable>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.content, { paddingBottom: expanded ? space(6) : Math.max(space(6), insets.bottom) }]}>
            {stage === "providers" && height > 720 && <Image accessible={false} resizeMode="contain"
              source={require("../../assets/brand/muffin.png")} style={{ width: 180, height: 120, alignSelf: "center" }} />}
            <Text style={styles.heading} accessibilityRole="header">{t(stage === "code" ? "authCodePlaceholder" : stage === "newPassword" ? "authNewPassword"
              : stage === "email" && mode === "create" ? "authCreateAccount" : stage === "email" && mode === "recover" ? "authForgotPassword" : "profileSignIn")}</Text>
            {stage === "providers" && <Text style={styles.body}>{t("authBody")}</Text>}
            <View style={styles.spacing} />
            {stage === "providers" ? <View style={styles.providers}>
              {visibleProviders.map(({ id, icon, label }) => (
                <Pressable key={id} testID={"tavue.account." + id} accessibilityRole="button"
                  disabled={busy} onPress={() => void handleProvider(id)}
                  style={({ pressed }) => [styles.provider, id === "apple" && styles.apple,
                    id === "email" && styles.email, pressed && styles.pressed]}>
                  <Image source={icon} style={styles.providerIcon} accessible={false} />
                  <Text style={[styles.providerLabel, id === "apple" && styles.appleText, id === "email" && styles.emailText]}>{label}</Text>
                </Pressable>
              ))}
            </View> : <View style={styles.providers}>
              <Text style={styles.body}>{stage === "newPassword" ? t("authPasswordRules")
                : stage === "code" ? email.trim()
                : mode === "password" ? t("authPasswordPrompt") : t("authAskEmail")}</Text>
              {stage === "email" && <TextInput accessibilityLabel={t("authEmailPlaceholder")}
                autoComplete="email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" value={email}
                onChangeText={setEmail} editable={!busy} maxLength={254} style={styles.input}
                placeholder={t("authEmailPlaceholder")} placeholderTextColor={styles.body.color}
                onSubmitEditing={mode === "password" ? undefined : () => void submitEmail()}
              />}
              {stage === "code" && <TextInput accessibilityLabel={t("authCodePlaceholder")} autoComplete="one-time-code"
                keyboardType="number-pad" value={code} onChangeText={value => setCode(value.replace(/\D/g, "").slice(0, 6))}
                editable={!busy} textContentType="oneTimeCode" style={[styles.input, styles.code]} placeholder="······"
                placeholderTextColor={styles.body.color} onSubmitEditing={() => void submitEmail()}
              />}
              {(stage === "newPassword" || (stage === "email" && mode === "password")) && <TextInput
                accessibilityLabel={t(stage === "newPassword" ? "authNewPassword" : "authPassword")}
                key={stage === "newPassword" ? "new-password" : "current-password"}
                testID="tavue.account.password"
                secureTextEntry autoCapitalize="none" autoCorrect={false} spellCheck={false}
                textContentType={Platform.OS === "ios" ? (stage === "newPassword" ? "newPassword" : "password") : undefined}
                autoComplete={Platform.OS !== "ios" ? (stage === "newPassword" ? "new-password" : "current-password") : undefined}
                value={password} onChangeText={value => { setPassword(value); setError(false); }} editable={!busy} style={styles.input}
                placeholder={t(stage === "newPassword" ? "authNewPassword" : "authPassword")}
                placeholderTextColor={styles.body.color} onSubmitEditing={() => void submitEmail()}
              />}
              <Pressable accessibilityRole="button" testID="tavue.account.email-submit"
                accessibilityState={{ busy, disabled: busy }}
                disabled={busy || (stage !== "newPassword" &&
                  (stage === "code" ? code.length !== 6 : !validAddress(email) || (mode === "password" && !password)))}
                style={[styles.provider, styles.apple, busy && styles.pressed]} onPress={() => void submitEmail()}>
                {busy && <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 8 }} />}
                <Text style={[styles.providerLabel, styles.appleText]}>{t(
                  stage === "newPassword" ? (busy ? "authSavingPassword" : "authSavePassword")
                    : stage === "code" ? "authVerifyCode" : mode === "password" ? "profileSignIn" : "authSendCode"
                )}</Text>
              </Pressable>
              {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.notice}>{t(error)}</Text>}
              {stage === "email" && mode === "password" && ([
                ["create", "authCreateAccount"], ["recover", "authForgotPassword"], ["signin", "authUseCode"],
              ] as const).map(([next, label]) => <Pressable key={next} accessibilityRole="button" disabled={busy}
                style={styles.later} onPress={() => emailMode(next)}>
                <Text style={styles.laterText}>{t(label)}</Text>
              </Pressable>)}
              {stage === "code" && <Pressable accessibilityRole="button" disabled={busy || remaining > 0}
                style={styles.later} onPress={() => void submitEmail(true)}>
                <Text style={remaining ? styles.note : styles.laterText}>{t("profileResendCode")}{remaining ? " · " + remaining + "s" : ""}</Text>
              </Pressable>}
              <Pressable accessibilityRole="button" disabled={busy} style={styles.later}
                onPress={() => {
                  if (stage === "code") emailMode(mode);
                  else if (mode !== "password") emailMode("password");
                  else { setStage("providers"); setError(false); setPassword(""); }
                }}>
                <Text style={styles.laterText}>{t(stage === "code" ? "authChangeEmail" : "backWord")}</Text>
              </Pressable>
            </View>}
            {(stage === "providers" && error || previewPressed) && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.notice}>{t(error || "authPreview")}</Text>}
            <Pressable accessibilityRole="button" testID="tavue.account.not-now" style={styles.later} onPress={close} disabled={busy}>
              <Text style={styles.laterText}>{t("authLater")}</Text>
            </Pressable>
            <Text style={styles.note}>{t("authGuestBody")}</Text>
            
          </ScrollView>
        </DraggableSheet>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  expandedBackdrop: { justifyContent: "center", alignItems: "center" },
  sheet: { width: "100%", backgroundColor: colors.background,
    borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderWidth: 1, borderColor: colors.line },
  wideSheet: { width: "100%", maxWidth: 420, borderRadius: radius.sheet },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: colors.lineStrong },
  content: { paddingHorizontal: space(5) },
  close: { position: "absolute", zIndex: 1, right: 12, top: 8, width: 44, height: 44,
    borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.activeGlass, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  closeText: { fontSize: 25, lineHeight: 28, color: colors.text },
  ticket: { width: 49, height: 40, borderRadius: 12, backgroundColor: colors.accentWash,
    alignItems: "center", justifyContent: "center", marginBottom: space(3) },
  ticketMark: { color: colors.accentStrong, fontSize: 20, fontWeight: "600" },
  eyebrow: { fontFamily: fonts.mono, color: colors.accentStrong, fontSize: 9,
    letterSpacing: 1.6, marginBottom: space(1.5) },
  heading: { color: colors.text, fontFamily: fonts.display, fontSize: 32, lineHeight: 39, textAlign: "center", marginTop: 12 },
  body: { textAlign: "center", color: colors.muted, fontFamily: fonts.body, fontSize: 15, lineHeight: 22, marginTop: space(2) },
  spacing: {
    marginTop: space(2), marginBottom: space(3) },
  providers: { gap: space(2.25) },
  provider: { minHeight: 49, flexDirection: "row", justifyContent: "center", alignItems: "center",
    borderWidth: 1, borderColor: "#dadce0", backgroundColor: "#ffffff", borderRadius: 14, gap: 10,
    paddingHorizontal: 18, paddingVertical: space(2) },
  apple: { backgroundColor: "#000000", borderColor: "#55504d" },
  email: { backgroundColor: colors.activeGlass, borderColor: colors.lineStrong },
  providerIcon: { width: 21, height: 21, resizeMode: "contain" },
  providerLabel: { flexShrink: 1, fontFamily: fonts.native, fontWeight: "600", color: "#282524", fontSize: 16, textAlign: "center" },
  appleText: { color: "#ffffff" },
  emailText: { color: colors.text },
  later: { minHeight: 48, justifyContent: "center", alignItems: "center", marginTop: space(2.5) },
  laterText: { color: colors.accentStrong, fontFamily: fonts.bodyBold, fontSize: 14 },
  note: { color: colors.muted, fontFamily: fonts.body, textAlign: "center", fontSize: 11, lineHeight: 16 },
  local: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, marginTop: space(4), paddingTop: space(3) },
  notice: { color: colors.accentStrong, fontFamily: fonts.body, fontSize: 12, marginTop: space(3), lineHeight: 17 },
  code: { fontSize: 25, letterSpacing: 8, textAlign: "center", fontFamily: fonts.bodyBold },
  input: { backgroundColor: colors.surface, minHeight: 52, borderColor: colors.lineStrong, borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 15, fontFamily: fonts.body, color: colors.text, fontSize: 15 },
  pressed: { opacity: 0.75 },
});
