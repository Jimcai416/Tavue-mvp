import { useReducedMotion } from "../lib/useReducedMotion";
import React from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ImagePickerAsset } from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemeStyles } from "../appearance";
import { useT } from "../lib/i18n";
import { fonts, radius, space, ThemeColors } from "../theme";

export type ReviewAction = "add" | "scan" | "cancel";

export default function MenuPageReview({
  pages, onRemove, onAction, onDismiss, fromCamera,
}: {
  pages: ImagePickerAsset[] | null; onRemove: (index: number) => void;
  onAction: (action: ReviewAction) => void; onDismiss: () => void; fromCamera: boolean;
}) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const s = useThemeStyles(createStyles);
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={pages !== null} animationType={reduceMotion ? "none" : "slide"} presentationStyle="pageSheet"
      onRequestClose={() => onAction("cancel")} onDismiss={onDismiss}>
      <View style={[s.container, { paddingBottom: Math.max(insets.bottom, space(5)) }]}>
        <View style={s.heading}>
          <Text style={s.title} accessibilityRole="header">{t("reviewPagesTitle")}</Text>
          <Pressable style={s.close} accessibilityRole="button" accessibilityLabel={t("closeLabel")}
            onPress={() => onAction("cancel")}><Text style={s.closeText}>×</Text></Pressable>
        </View>
        <ScrollView style={s.body} contentContainerStyle={s.bodyContent}>
          {pages?.map((page, index) => (
            <View style={s.page} key={page.uri + ":" + index}>
              <Image source={{uri: page.uri}} style={s.thumb} resizeMode="contain" />
              <Text style={s.label}>{index + 1} / {pages.length}</Text>
              <Pressable style={s.close} accessibilityRole="button"
                accessibilityLabel={t("removePage") + " " + (index + 1)}
                onPress={() => onRemove(index)}><Text style={s.closeText}>−</Text></Pressable>
            </View>
          ))}
        </ScrollView>
        <View style={s.footer}>
          {(pages?.length ?? 0) < 8 && <Pressable accessibilityRole="button" style={s.add}
            onPress={() => onAction("add")}><Text style={s.label}>{t(fromCamera ? "takeAnotherPage" : "choosePhotos")}</Text></Pressable>}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !pages?.length }}
            style={[s.primary, !pages?.length && s.disabled]} disabled={!pages?.length}
            onPress={() => onAction("scan")}><Text style={s.primaryLabel}>{t("scanThesePages")}</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (c: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.background, paddingTop: 18, paddingHorizontal: space(5) },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 16 },
  title: { flexShrink: 1, fontFamily: fonts.display, fontSize: 30, color: c.text, paddingVertical: 3 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.glassStrong, alignItems: "center", justifyContent: "center" },
  closeText: { color: c.text, fontSize: 25 }, body: { flex: 1 }, bodyContent: { gap: 10, paddingBottom: 16 },
  page: { borderRadius: radius.image, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line,
    padding: 8, gap: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  thumb: { width: "58%", height: 110, borderRadius: 10, backgroundColor: c.activeGlass },
  label: { color: c.text, fontFamily: fonts.bodySemibold, fontSize: 14 },
  footer: { gap: 9, paddingTop: 10 },
  add: { alignItems: "center", justifyContent: "center", minHeight: 46, backgroundColor: c.glassStrong, borderRadius: radius.pill },
  primary: { alignItems: "center", justifyContent: "center", minHeight: 50, backgroundColor: c.primaryAction, borderRadius: radius.pill },
  primaryLabel: { color: c.onAccent, fontFamily: fonts.bodyBold, fontSize: 15 },
  disabled: { opacity: 0.45 },
});
