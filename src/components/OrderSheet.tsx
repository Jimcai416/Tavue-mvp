import { useReducedMotion } from "../lib/useReducedMotion";
import React, { useRef } from "react";
import {
  Modal, ScrollView,
  View,
  Text,
  StyleSheet,
  Pressable,
  Alert,
} from "react-native";
import { Dish } from "../types";
import { useT } from "../lib/i18n";
import { convertedPriceForDish, menuPrice } from "../lib/currency";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useThemeStyles } from "../appearance";
import DishPhoto, { useDishImage } from "./GeneratedDishPhoto";
import DishPhotoCredit from "./DishPhotoCredit";

// "Order this" chit. The screen is midnight; the captured card stays light
// paper so it pops when shared into bright chat threads.
// Share requires: npx expo install react-native-view-shot expo-sharing

export default function OrderSheet({
  menuCurrency,
  dish,
  onClose,
  showConverted = true,
}: {
  menuCurrency?: string | null;
  dish: Dish | null;
  onClose: () => void;
  showConverted?: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const reduceMotion = useReducedMotion();
  const photo = useDishImage(dish);
  const cardRef = useRef<React.ElementRef<typeof View>>(null);

  async function share() {
    try {
      const { captureRef } = require("react-native-view-shot");
      const Sharing = require("expo-sharing");
      const uri = await captureRef(cardRef, { format: "png", quality: 1 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri);
      }
    } catch {
      Alert.alert(
        "One-time setup needed",
        "Run: npx expo install react-native-view-shot expo-sharing, then restart."
      );
    }
  }

  if (!dish) return null;
  const convertedPrice = showConverted ? convertedPriceForDish(dish) : null;

  return (
    <Modal visible transparent={false} animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose}>
      <ScrollView style={{backgroundColor: styles.container.backgroundColor}} contentContainerStyle={styles.container}>
        <Pressable onPress={onClose} hitSlop={12} style={styles.closeWrap}>
          <Text style={styles.close}>✕</Text>
        </Pressable>

        <View style={styles.card} ref={cardRef} collapsable={false}>
          {photo && <DishPhoto {...photo} style={styles.image} />}

          <Text
            style={styles.original}
            numberOfLines={3}
            adjustsFontSizeToFit
            minimumFontScale={0.4}
          >
            {dish.original_name}
          </Text>

          {dish.romanized ? <Text style={styles.romanized}>{dish.romanized}</Text> : null}

          <Text style={styles.translated}>{dish.translated_name}</Text>

          {dish.price ? (
            <View style={styles.pricePill}>
              <Text style={styles.priceText}>
                {menuPrice(dish.price, menuCurrency, t("menuPriceLabel"))}
                {convertedPrice ? `  ·  ${convertedPrice}` : ""}
              </Text>
            </View>
          ) : null}

          <Text style={styles.wordmark}>Tavue</Text>
          {photo?.attribution && <DishPhotoCredit photo={photo.attribution} exported />}
        </View>

        <Text style={styles.hint}>{t("orderHint")}</Text>

        <View style={styles.buttons}>
          <Pressable style={styles.shareBtn} onPress={share}>
            <Text style={styles.shareBtnText}>{t("shareImage")}</Text>
          </Pressable>
          <Pressable style={styles.doneBtn} onPress={onClose}>
            <Text style={styles.doneBtnText}>{t("done")}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexGrow: 1, width: "100%", maxWidth: 560, alignSelf: "center", paddingBottom: 44,
    backgroundColor: colors.background,
    padding: space(5),
    paddingTop: space(14),
  },
  closeWrap: { position: "absolute", top: space(14), right: space(5), zIndex: 2 },
  close: { fontSize: 24, color: colors.muted },
  card: {
    backgroundColor: "#FCF9F2",
    borderWidth: 0,
    borderColor: colors.paperLine,
    borderRadius: radius.card,
    padding: space(6),
    alignItems: "center",
    marginTop: space(4),
  },
  image: {
    width: "100%",
    height: 160,
    borderRadius: radius.image,
    marginBottom: space(5),
    backgroundColor: colors.paperLine,
  },
  original: {
    fontFamily: fonts.native,
    fontSize: 56,
    lineHeight: 66,
    fontWeight: "600",
    color: colors.ink,
    textAlign: "center",
  },
  romanized: {
    fontFamily: fonts.body,
    fontSize: 16,
    fontStyle: "italic",
    color: colors.paperMuted,
    marginTop: space(2),
    textAlign: "center",
  },
  translated: {
    fontFamily: fonts.bodySemibold,
    fontSize: 18,
    color: colors.ink,
    marginTop: space(3),
    textAlign: "center",
  },
  pricePill: {
    backgroundColor: "transparent",
    borderRadius: 0,
    paddingHorizontal: space(4),
    paddingVertical: space(1.5),
    marginTop: space(4),
  },
  priceText: { color: colors.paperAccent, fontFamily: fonts.bodyBold, fontSize: 15 },
  wordmark: {
    fontFamily: fonts.display,
    fontSize: 13,
    letterSpacing: 3,
    color: colors.paperAccent,
    marginTop: space(5),
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
    marginTop: space(4),
  },
  buttons: { paddingTop: 16, marginTop: "auto", gap: space(3) },
  shareBtn: {
    backgroundColor: colors.primaryAction,
    borderRadius: radius.pill,
    paddingVertical: space(4),
    alignItems: "center",
  },
  shareBtnText: { color: colors.onAccent, fontFamily: fonts.bodyBold, fontSize: 16 },
  doneBtn: {
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    borderRadius: radius.pill,
    paddingVertical: space(4),
    alignItems: "center",
  },
  doneBtnText: { color: colors.text, fontFamily: fonts.bodySemibold, fontSize: 16 },
});
