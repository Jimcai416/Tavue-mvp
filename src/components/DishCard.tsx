import { menuPrice, printedTitle } from "../lib/currency";
import React from "react";
import {
  GestureResponderEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { getUiLanguage, useT } from "../lib/i18n";
import { dietaryLabel } from "../lib/dietaryLabels";
import type { DietaryFit } from "../lib/dietary";
import { Dish, DishFlag } from "../types";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useThemeStyles } from "../appearance";
import DishPhoto, { useDishImage, useDishPhotoState } from "./GeneratedDishPhoto";

const FLAG_KEYS: Record<DishFlag, string> = {
  spicy: "flagSpicy",
  raw: "flagRaw",
  offal: "flagOffal",
  contains_nuts: "flagNuts",
  contains_shellfish: "flagShellfish",
  contains_gluten: "flagGluten",
  contains_dairy: "flagDairy",
  vegetarian: "flagVegetarian",
  vegan: "flagVegan",
  house_special: "flagHouseSpecial",
};

export function DishFlagPill({ flag }: { flag: DishFlag }) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const positive = flag === "vegetarian" || flag === "vegan" || flag === "house_special";
  const warning = flag.startsWith("contains_") || flag === "raw" || flag === "offal";

  return (
    <View
      style={[
        styles.flag,
        positive && styles.flagPositive,
        warning && styles.flagWarning,
      ]}
    >
      <Text
        style={[
          styles.flagText,
          positive && styles.flagTextPositive,
          warning && styles.flagTextWarning,
        ]}
      >
        {t(FLAG_KEYS[flag] as any)}
      </Text>
    </View>
  );
}

export default function DishCard({
  menuCurrency,
  dish,
  photoDish,
  interimName,
  originalOnly = false,
  onPress,
  onAdd,
  convertedPrice,
  qty = 0,
  personalRisk = false,
  dietFit,
}: {
  menuCurrency?: string | null;
  dish: Dish;
  photoDish?: Dish;
  interimName?: string;
  originalOnly?: boolean;
  onPress?: () => void;
  onAdd?: () => void;
  convertedPrice?: string | null;
  qty?: number;
  personalRisk?: boolean;
  dietFit?: DietaryFit | null;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();

  function handleAdd(event: GestureResponderEvent) {
    event.stopPropagation();
    onAdd?.();
  }
  const photo = useDishImage(photoDish ?? dish);
  const photoState = useDishPhotoState(photoDish ?? dish);
  const title = printedTitle(dish.original_name,dish.price);
  const photoLabel = photoState === "queued" ? t("dishPhotoQueued")
    : photoState === "running" ? t("dishPhotoGenerating")
    : photoState === "failed" ? t("dishPhotoFailed")
    : photoState === "limit" ? t("dishPhotoLimit")
    : photoState === "waiting" ? t("dishPhotoWaiting")
    : photoState === "ready" ? t("dishPhotoDownloadFailed")
    : photoState === "unavailable" ? t("dishPhotoUnready") : null;


  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
    >
      <View style={styles.imageWrap}>
        {photo ? (
          <DishPhoto {...photo} style={styles.image} />
        ) : (
          <View style={[styles.image, styles.placeholder]}>
            <Text style={styles.placeholderGlyph}>
              {dish.original_name.trim().slice(0, 1).toUpperCase()}
            </Text>
            {photoLabel && <Text style={styles.placeholderStatus} numberOfLines={1}>{photoLabel}</Text>}
          </View>
        )}
        {dish.spice_level > 0 && (
          <View style={styles.spiceBadge}>
            <Text style={styles.spiceText} accessibilityLabel={t("flagSpicy") + " " + dish.spice_level + "/3"}>
              {"🌶️".repeat(dish.spice_level)}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.body}>
        <Text style={styles.originalName} numberOfLines={2}>
          {interimName || (originalOnly ? title : printedTitle(dish.translated_name || title,dish.price))}
        </Text>
        {(interimName ? interimName !== dish.original_name : !originalOnly && !!dish.translated_name && dish.translated_name !== dish.original_name) &&
          <Text style={styles.translatedName} numberOfLines={2}>{title}</Text>}
        {!!(dish.price || convertedPrice) && <View style={styles.priceGroup}>
          {!!dish.price && <Text style={styles.priceText}>{menuPrice(dish.price, menuCurrency, t("menuPriceLabel"))}</Text>}
          {!!convertedPrice && <Text style={styles.convertedPrice}>{convertedPrice}</Text>}
        </View>}

        {!!dish.menu_addons?.length && !interimName && (
          <Text style={styles.description}>{t("printedMenuAddons")} · {dish.menu_addons.length} ›</Text>
        )}
        {personalRisk && (
          <View style={styles.riskBadge}>
            <Text style={styles.riskText}>{dietaryLabel(getUiLanguage(), "allergenWarning")}</Text>
          </View>
        )}
        {!!dish.printed_note && !personalRisk && !originalOnly && !interimName &&
          <Text style={styles.description} numberOfLines={2}>{dish.printed_note_translated || dish.printed_note}</Text>}
        {dietFit && !personalRisk && (
          <Text style={[styles.dietNote, dietFit === "possible" && styles.dietPossible]}>
            {dietaryLabel(getUiLanguage(), dietFit)}
          </Text>
        )}
        <View style={styles.footer}>
          <View style={styles.flagRow}>
            {dish.flags.slice(0, 2).map((flag) => (
              <DishFlagPill key={flag} flag={flag} />
            ))}
            {dish.flags.length > 2 && (
              <Text style={styles.moreFlags}>+{dish.flags.length - 2}</Text>
            )}
          </View>

          {onAdd && (
            <Pressable
              style={[styles.addBtn, qty > 0 && styles.addBtnActive]}
              onPress={handleAdd}
              hitSlop={8}
              accessibilityLabel={t("addToOrder")}
            >
              <Text style={[styles.addBtnText, qty > 0 && styles.addBtnTextActive]}>
                {qty > 0 ? qty : "+"}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: {
    minHeight: 114,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: space(5),
    paddingVertical: space(3),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  cardPressed: { opacity: 0.78, transform: [{ scale: 0.995 }] },
  imageWrap: {
    // Both dimensions must be explicit. A percentage-height Image inside a
    // minHeight-only parent can be measured from the remote image's intrinsic
    // aspect ratio on iOS, which lets one portrait image stretch the whole row.
    width: 98,
    height: 94,
    flexShrink: 0,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: colors.background,
  },
  image: { width: "100%", height: "100%" },
  placeholder: { alignItems: "center", justifyContent: "center" },
  placeholderGlyph: {
    fontFamily: fonts.display,
    fontSize: 48,
    color: colors.lineStrong,
  },
  placeholderStatus: {
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: 10,
    textAlign: "center",
    marginHorizontal: 4,
    marginTop: 1,
  },
  spiceBadge: {
    position: "absolute",
    left: space(2),
    bottom: space(2),
    borderRadius: radius.pill,
    // Keep the red peppers readable against photos in either theme.
    backgroundColor: "#FFE1DD",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#A62424",
    paddingHorizontal: space(1.5),
    paddingVertical: 2,
  },
  spiceText: {
    color: "#A62424",
    fontSize: 12,
    lineHeight: 16,
  },
  riskBadge: { marginTop: 7, borderLeftWidth: 3, borderColor: colors.danger, paddingLeft: 8 },
  riskText: { color: colors.danger, fontFamily: fonts.bodyBold, fontSize: 14, lineHeight: 20 },
  body: {
    flex: 1,
    minHeight: 96,
    paddingLeft: space(3),
    paddingRight: space(1),
    paddingVertical: space(1),
  },
  originalName: { fontFamily: fonts.bodyBold, fontSize: 17, lineHeight: 23, color: colors.text },
  translatedName: { fontFamily: fonts.body, fontSize: 15, lineHeight: 19, color: colors.muted, marginTop: 3 },
  priceGroup: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: 7, marginTop: 6 },
  priceText: { flexShrink: 1, fontFamily: fonts.bodyBold, fontSize: 18, color: colors.text, fontVariant: ["tabular-nums"] },
  convertedPrice: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  description: {
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 15,
    color: colors.text,
    marginTop: space(1.5),
    opacity: 0.82,
  },
  dietNote: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, marginTop: space(1) },
  dietPossible: { color: colors.accentStrong },
  footer: {
    minHeight: 30,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: "auto",
    paddingTop: space(1),
  },
  flagRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space(1),
    flexWrap: "wrap",
    paddingRight: space(1),
  },
  flag: {
    borderRadius: radius.pill,
    backgroundColor: colors.background,
    paddingHorizontal: space(1.5),
    paddingVertical: 3,
  },
  flagPositive: { backgroundColor: colors.sageWash },
  flagWarning: { backgroundColor: colors.dangerWash },
  flagText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 8,
    lineHeight: 10,
    color: colors.muted,
  },
  flagTextPositive: { color: colors.sage },
  flagTextWarning: { color: colors.danger },
  moreFlags: {
    fontFamily: fonts.bodyMedium,
    fontSize: 8,
    color: colors.muted,
  },
  addBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  addBtnActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  addBtnText: {
    color: colors.accent,
    fontFamily: fonts.bodyBold,
    fontSize: 18,
    lineHeight: 20,
  },
  addBtnTextActive: { color: colors.onAccent, fontSize: 12 },
});
