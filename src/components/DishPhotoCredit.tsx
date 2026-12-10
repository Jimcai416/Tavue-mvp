import React from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import type { DishPhoto } from "../../shared/dishPhotoCatalog";
import { useT } from "../lib/i18n";
import { fonts, space, type ThemeColors } from "../theme";
import { useThemeStyles } from "../appearance";

export default function DishPhotoCredit({ photo, exported = false, dark = false }: {
  photo: DishPhoto;
  exported?: boolean;
  dark?: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const credit = [styles.text, dark && styles.light, exported && styles.paper];
  if (exported) return (
    <Text style={credit}>
      {photo.title} · {photo.author} · {photo.license}{"\n"}
      {photo.sourceUrl}{"\n"}{photo.licenseUrl}{"\n"}{t("referencePhotoCrop")}
    </Text>
  );
  return (
    <View style={styles.credit}>
      <Text style={credit}>{photo.title} · {photo.author}</Text>
      <View style={styles.links}>
        <Text accessibilityRole="link" style={[credit, styles.link]} onPress={() => { void Linking.openURL(photo.sourceUrl).catch(() => {}); }}>
          {t("referencePhotoSource")} ↗
        </Text>
        <Text accessibilityRole="link" style={[credit, styles.link]} onPress={() => { void Linking.openURL(photo.licenseUrl).catch(() => {}); }}>
          {photo.license} ↗
        </Text>
      </View>
      <Text style={credit}>{t("referencePhotoCrop")}</Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  credit: { paddingHorizontal: space(4), paddingBottom: space(2), alignItems: "center" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space(3) },
  text: { color: colors.muted, fontFamily: fonts.body, fontSize: 10, lineHeight: 15, textAlign: "center" },
  paper: { color: colors.paperMuted },
  light: { color: "#fff" },
  link: { textDecorationLine: "underline", paddingVertical: space(1) },
});
