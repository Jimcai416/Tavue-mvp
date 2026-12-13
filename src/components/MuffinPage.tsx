import React from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useThemeStyles } from "../appearance";
import { fonts, type ThemeColors } from "../theme";

const illustrations = {
  menu: require("../../assets/brand/muffin.png"),
  dinner: require("../../assets/brand/muffin-pasta.png"),
  camera: require("../../assets/brand/muffin-camera.png"),
  read: require("../../assets/brand/muffin-scan.png"),
};
type Action = [string, () => void];

export default function MuffinPage({ art, title, body, primary, secondary, extra, photo }: {
  art: keyof typeof illustrations; title: string; body?: string; primary: Action;
  secondary?: Action; extra?: Action; photo?: string;
}) {
  const styles = useThemeStyles(createStyles);
  const { height } = useWindowDimensions();
  const button = ([label, onPress]: Action, solid = false) =>
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({pressed}) => [styles.button, solid && styles.solid, pressed && {opacity: 0.7}]}>
      <Text style={[styles.label, solid && styles.light]}>{label}</Text>
    </Pressable>;
  return <ScrollView style={styles.screen} contentContainerStyle={styles.center} alwaysBounceVertical={false}>
    <View style={styles.column}>
      <Image accessible={false} source={photo ? {uri: photo} : illustrations[art]}
        resizeMode={photo ? "cover" : "contain"} style={[styles.image, {height: Math.min(212, height * 0.24)}]} />
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.title}>{title}</Text>
      {!!body && <Text style={styles.body}>{body}</Text>}
      <View style={styles.actions}>
        {extra && button(extra)}
        {button(primary, true)}
        {secondary && button(secondary)}
      </View>
    </View>
  </ScrollView>;
}
const createStyles = (c: ThemeColors) => StyleSheet.create({
  screen: {flex: 1, backgroundColor: c.background},
  center: {flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24, paddingVertical: 52},
  column: {width: "100%", maxWidth: 408, alignItems: "center"},
  image: {width: "90%", borderRadius: 16, marginBottom: 22},
  title: {fontFamily: fonts.display, fontSize: 31, color: c.text, textAlign: "center"},
  body: {fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: c.muted, marginTop: 12, textAlign: "center"},
  actions: {marginTop: 24, gap: 4, width: "100%"},
  button: {minHeight: 50, justifyContent: "center", padding: 12, borderRadius: 16},
  solid: {backgroundColor: c.primaryAction, minHeight: 56},
  label: {fontFamily: fonts.bodySemibold, fontSize: 17, color: c.accentStrong, textAlign: "center"},
  light: {color: c.onAccent},
});
