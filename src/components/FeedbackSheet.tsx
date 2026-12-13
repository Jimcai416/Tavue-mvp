import MuffinPage from "../components/MuffinPage";
import { useReducedMotion } from "../lib/useReducedMotion";
import React, { useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  StyleSheet,
  Pressable,
  Alert,
  Platform,
  ScrollView, KeyboardAvoidingView,
} from "react-native";
import { API_URL } from "../lib/api";
import { track } from "../lib/analytics";
import { getClientId } from "../lib/identity";
import { captureOperationalError } from "../lib/monitoring";
import { useT } from "../lib/i18n";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useThemeStyles, useColors } from "../appearance";
import { API_CLIENT_HEADER, APP_VERSION } from "../config";

export default function FeedbackSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);

  async function send() {
    const message = text.trim();
    if (!message) return;
    setSending(true);
    try {
      const clientId = await getClientId();
      const res = await fetch(`${API_URL}/feedback`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [API_CLIENT_HEADER]: clientId,
        },
        body: JSON.stringify({
          message,
          meta: `${Platform.OS} ${Platform.Version} · v${APP_VERSION}`,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      void track("feedback_submitted");
      setText("");
      setSent(true);
    } catch (error) {
      captureOperationalError({
        operation: "feedback",
        errorCode: error instanceof Error ? `http_${error.message}` : "unknown",
      });
      Alert.alert(t("fbErrTitle"), t("fbErrBody"));
    } finally {
      setSending(false);
    }
  }

  const close = () => { if (!sending) { setSent(false); onClose(); } };
  return (
    <Modal visible={visible} animationType={reduceMotion ? "none" : "slide"} onRequestClose={close}>
      {sent ? <MuffinPage art="menu" title={t("fbThanksTitle")} body={t("fbThanksBody")} primary={[t("done"),close]} /> :
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheet}>
          <Text style={styles.title}>{t("fbTitle")}</Text>
          <Text style={styles.sub}>{t("fbSub")}</Text>
          <TextInput
            style={styles.input}
            multiline
            placeholder={t("fbPlaceholder")}
            placeholderTextColor={colors.muted}
            value={text}
            onChangeText={setText}
            maxLength={2000}
            editable={!sending}
          />
          <Text style={styles.count}>{text.length} / 2000</Text>
          <View style={styles.row}>
            <Pressable style={styles.cancel} onPress={onClose} disabled={sending}>
              <Text style={styles.cancelText}>{t("fbCancel")}</Text>
            </Pressable>
            <Pressable
              style={[styles.send, (!text.trim() || sending) && styles.sendDisabled]}
              onPress={send}
              disabled={!text.trim() || sending}
            >
              <Text style={styles.sendText}>{sending ? t("fbSending") : t("fbSend")}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>}
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.background },
  sheet: { width: "100%", maxWidth: 540, alignSelf: "center", padding: 24, paddingTop: 76, paddingBottom: 52 },
  count: { color: colors.muted, fontSize: 13, textAlign: "right", marginTop: 8 },
  title: { fontFamily: fonts.display, fontSize: 34, color: colors.text },
  sub: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: colors.muted, marginTop: space(1) },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.image,
    height: 196,
    padding: space(3),
    marginTop: space(4),
    fontFamily: fonts.body,
    fontSize: 15,
    color: colors.text,
    textAlignVertical: "top",
  },
  row: { flexDirection: "column-reverse", alignItems: "stretch", gap: space(3), marginTop: space(4) },
  cancel: { paddingVertical: space(3), paddingHorizontal: space(4) },
  cancelText: { textAlign: "center", fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  send: {
    backgroundColor: colors.primaryAction, alignItems: "center", minHeight: 52, justifyContent: "center",
    borderRadius: 16,
    paddingVertical: space(3),
    paddingHorizontal: space(6),
  },
  sendDisabled: { opacity: 0.4 },
  sendText: { color: colors.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 },
});
