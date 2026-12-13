import { useReducedMotion } from "../lib/useReducedMotion";
import DraggableSheet, { type DraggableSheetHandle } from "./DraggableSheet";
import { sheetOverscrollOffset, shouldCaptureSheetDrag, shouldDismissSheetDrag, shouldDismissSheetOverscroll } from "./sheetDrag";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Dish } from "../types";
import { getUiLanguage, useT } from "../lib/i18n";
import { printedMenuAddons } from "../lib/printedMenuAddons";
import { compactDishReference } from "../lib/compactDishReference";
import { dietaryLabel } from "../lib/dietaryLabels";
import type { Allergen, DietaryFit } from "../lib/dietary";
import { convertedPriceForDish, menuPrice } from "../lib/currency";
import { getWineProducerInfo, shouldReplaceGenericWineIngredients, wineDetailLabels } from "../lib/wineProducerInfo";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useThemeStyles } from "../appearance";
import { DishFlagPill } from "./DishCard";
import DishPhoto, { useDishImage } from "./GeneratedDishPhoto";
import DishPhotoCredit from "./DishPhotoCredit";

export default function DishDetailSheet({
  menuCurrency,
  dish,
  photoDish,
  qty,
  onAdd,
  onRemove,
  onShowServer,
  onClose,
  showConverted = true,
  compactScan = false,
  detailLanguage,
  personalRisk = [],
  dietFit,
}: {
  menuCurrency?: string | null;
  dish: Dish | null;
  photoDish?: Dish | null;
  qty: number;
  onAdd: (dish: Dish) => void;
  onRemove: (dish: Dish) => void;
  onShowServer: (dish: Dish) => void;
  onClose: () => void;
  showConverted?: boolean;
  compactScan?: boolean;
  detailLanguage?: string | null;
  personalRisk?: Allergen[];
  dietFit?: DietaryFit | null;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const reducedMotion = useReducedMotion();
  const { height, width } = useWindowDimensions();
  const compactPreview = Platform.OS === "ios";
  const sideBySide = compactPreview && width >= 620;
  const [openedPhotoFor, setOpenedPhotoFor] = useState<Dish | null>(null);
  const sheet = useRef<DraggableSheetHandle>(null);
  const scrollPosition = useRef(0);
  const scrollDragStart = useRef<number | null>(null);
  const bodyPullDistance = useRef(0);
  const footerDrag = useMemo(() => PanResponder.create({
    // The sticky footer is a sibling of the native scroll view. Claim only a
    // clearly vertical pull, never a touch-down or normal button tap.
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      compactPreview && Math.abs(scrollPosition.current) <= 2 &&
      gesture.dy >= 16 && shouldCaptureSheetDrag(gesture),
    onPanResponderMove: (_, gesture) => {
      if (gesture.numberActiveTouches === 1) sheet.current?.previewDrag(gesture.dy);
    },
    onPanResponderRelease: (_, gesture) => {
      if (shouldDismissSheetDrag(gesture, height)) sheet.current?.dismiss(gesture.dy);
      else sheet.current?.cancelPreviewDrag();
    },
    onPanResponderTerminate: () => sheet.current?.cancelPreviewDrag(),
  }), [compactPreview, height]);
  const photo = useDishImage(photoDish ?? dish);
  const photoOpen = !!dish && openedPhotoFor === dish;
  const sheetContentVisible = !!dish && !photoOpen;
  const reference = compactScan && sheetContentVisible && dish && detailLanguage && !dish.description
    ? compactDishReference(dish.original_name, detailLanguage) : null;
  useEffect(() => {
    if (!sheetContentVisible) {
      scrollPosition.current = 0;
      scrollDragStart.current = null;
      bodyPullDistance.current = 0;
    }
  }, [sheetContentVisible]);
  if (!dish) return null;
  const closePhoto = () => setOpenedPhotoFor(null);
  const convertedPrice = showConverted ? convertedPriceForDish(dish) : null;
  const producerInfo = getWineProducerInfo(dish.original_name);
  const wineLabels = wineDetailLabels(getUiLanguage());
  const showUnspecifiedWineIngredients = !!producerInfo && shouldReplaceGenericWineIngredients(dish.ingredients);

  const addons = printedMenuAddons(dish.menu_addons);
  const titleAndSummary = (
    <>
      <View style={styles.eyebrowRow}>
        <Text style={styles.eyebrow}>{(dish.category || t("menuGuide")).toUpperCase()}</Text>
        {dish.price ? (
          <Text style={styles.price}>{menuPrice(dish.price, menuCurrency, t("menuPriceLabel"))}{convertedPrice ? ` · ${convertedPrice}` : ""}</Text>
        ) : null}
      </View>
      <Text style={styles.original}>{dish.translated_name || dish.original_name}</Text>
      {!!dish.translated_name && dish.translated_name !== dish.original_name &&
        <Text style={styles.translated}>{dish.original_name}</Text>}
      {dish.romanized ? <Text style={styles.romanized}>{dish.romanized}</Text> : null}
      {dish.description ? <Text style={styles.description}>{dish.description}</Text> : null}
      {!dish.description && dish.printed_note ? (
        <View style={styles.printedSection}>
          <Text style={styles.eyebrow}>{t("printedMenuNote")}</Text>
          <Text style={styles.description}>{dish.printed_note_translated || dish.printed_note}</Text>
        </View>
      ) : null}
      {Array.isArray(dish.printed_markers) && dish.printed_markers.length > 0 && (
        <View style={styles.printedSection} testID="tavue.dish.printed-markers">
          <Text style={styles.eyebrow}>{t("printedMenuMarkers")}</Text>
          <Text style={styles.printedHint}>{dish.printed_markers.join(" · ")}</Text>
        </View>
      )}
      {addons.length > 0 && (
        <View style={styles.printedSection} testID="tavue.dish.printed-addons">
          <Text style={styles.eyebrow}>{t("printedMenuAddons")}</Text>
          {addons.map((addon, index) => (
            <View key={index} style={styles.printedOption}>
              <Text style={styles.printedOptionName}>{addon.translated_name || addon.original_name}</Text>
              {addon.price !== null && <Text style={styles.price}>{menuPrice(addon.price, menuCurrency, t("menuPriceLabel"))}</Text>}
            </View>
          ))}
        </View>
      )}
      {reference && (
        <View style={styles.printedSection} testID="tavue.dish.general-guide">
          <Text style={styles.eyebrow}>{t("generalDishGuide")}</Text>
          <Text style={styles.description}>{reference}</Text>
        </View>
      )}
      {compactScan && !dish.description && !dish.printed_note && (
        <Text style={styles.printedHint}>{t("compactIngredientsNote")}</Text>
      )}
      {dish.flags.length > 0 && (
        <View style={styles.flagRow}>
          {dish.flags.map((flag) => <DishFlagPill key={flag} flag={flag} />)}
        </View>
      )}
    </>
  );
  const openPhoto = () => setOpenedPhotoFor(dish);
  const photoLabel = t("viewFullDishPhoto");
  const photoKey = photo && (typeof photo.source === "number" ? photo.source : "uri" in photo.source ? photo.source.uri : undefined);

  return (
    <Modal visible transparent animationType={reducedMotion ? "none" : "slide"} onRequestClose={photoOpen ? closePhoto : onClose}>
      {photoOpen ? (
        <SafeAreaProvider style={styles.photoViewer}>
          <StatusBar barStyle="light-content" />
          <SafeAreaView style={styles.photoViewer} edges={Platform.OS === "web" ? [] : undefined}>
            <View style={styles.photoViewerHeader}>
              <View style={{flex: 1, paddingVertical: 12}}>
                <Text style={styles.photoViewerTitle} numberOfLines={2}>{dish.translated_name || dish.original_name}</Text>
                {!!dish.translated_name && dish.translated_name !== dish.original_name &&
                  <Text style={styles.viewerOriginal} numberOfLines={2}>{dish.original_name}</Text>}
              </View>
              <Pressable accessibilityRole="button" onPress={closePhoto} style={styles.photoViewerClose}>
                <Text style={styles.photoViewerCloseText}>{t("done")}</Text>
              </Pressable>
            </View>
            {photo ? <DishPhoto {...photo} style={styles.fullPhoto} resizeMode="contain" /> : (
              <Text style={styles.fullPhotoUnavailable}>{t("dishPhotoUnavailable")}</Text>
            )}
            {photo?.attribution && <DishPhotoCredit photo={photo.attribution} dark />}
          </SafeAreaView>
        </SafeAreaProvider>
      ) : (
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <DraggableSheet style={styles.sheet} handleStyle={styles.handle}
          onClose={onClose} handleTestID="tavue.dish.grab" dismissRef={sheet}>

          <ScrollView
            style={styles.scrollViewport}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator
            bounces={compactPreview}
            alwaysBounceVertical={compactPreview}
            directionalLockEnabled={compactPreview}
            automaticallyAdjustContentInsets={false}
            contentInsetAdjustmentBehavior="never"
            scrollEventThrottle={16}
            onScroll={compactPreview ? ({ nativeEvent }) => {
              scrollPosition.current = nativeEvent.contentOffset.y;
              if (scrollDragStart.current === null) return;
              const nextDistance = sheetOverscrollOffset(scrollDragStart.current, scrollPosition.current);
              if (nextDistance !== bodyPullDistance.current) {
                bodyPullDistance.current = nextDistance;
                sheet.current?.previewDrag(nextDistance);
              }
            } : undefined}
            onScrollBeginDrag={compactPreview ? ({ nativeEvent }) => {
              scrollDragStart.current = nativeEvent.contentOffset.y;
              bodyPullDistance.current = 0;
            } : undefined}
            onScrollEndDrag={compactPreview ? ({ nativeEvent }) => {
              const startY = scrollDragStart.current;
              scrollDragStart.current = null;
              const endY = nativeEvent.contentOffset.y;
              scrollPosition.current = endY;
              const previousDistance = bodyPullDistance.current;
              bodyPullDistance.current = 0;
              const distance = sheetOverscrollOffset(startY, endY);
              if (shouldDismissSheetOverscroll(startY, endY)) sheet.current?.dismiss(distance);
              else if (previousDistance > 0 || distance > 0) sheet.current?.cancelPreviewDrag();
            } : undefined}
            nestedScrollEnabled
            testID="tavue.dish.scroll"
          >
            {photo && !compactPreview && (
              <Pressable onPress={openPhoto} accessibilityRole="button" accessibilityLabel={photoLabel}>
                <DishPhoto {...photo} style={[styles.image, { height: Math.max(160, Math.min(320, height * 0.42)) }]} resizeMode="contain" />
                <Text style={styles.photoExpandLabel}>{photoLabel} ↗</Text>
              </Pressable>
            )}
            {photo?.attribution && !compactPreview && <DishPhotoCredit photo={photo.attribution} />}

            <View style={[styles.content, compactPreview && styles.compactContent]}>
              {compactPreview && photo ? (
                <View style={sideBySide ? styles.wideHero : styles.compactHero}>
                  <View style={sideBySide ? styles.widePhotoColumn : styles.compactPhotoColumn}>
                    <DishPreview
                      key={photoKey}
                      photo={photo}
                      label={photoLabel}
                      onPress={openPhoto}
                      maxWidth={sideBySide ? Math.min(285, width * 0.42) : Math.max(96, Math.min(640, width) - space(10))}
                      maxHeight={Math.max(128, Math.min(sideBySide ? 285 : 360, height * (sideBySide ? 0.32 : 0.50)))}
                      fillColumn={true}
                    />
                    {photo.attribution && <DishPhotoCredit photo={photo.attribution} />}
                  </View>
                  <View style={sideBySide && styles.summaryColumn}>{titleAndSummary}</View>
                </View>
              ) : titleAndSummary}


              {(personalRisk.length > 0 || dietFit) && (
                <View style={styles.section}>
                  {personalRisk.length > 0 && <Text style={styles.safetyText}>
                    {dietaryLabel(getUiLanguage(), "allergenWarning")} {personalRisk.map(id => dietaryLabel(getUiLanguage(), id)).join(" · ")}
                  </Text>}
                  {dietFit && <Text style={styles.safetyText}>{dietaryLabel(getUiLanguage(), dietFit)}</Text>}
                </View>
              )}

              {showUnspecifiedWineIngredients ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>{wineLabels.menuIngredients}</Text>
                  <Text style={styles.menuUnspecified}>{wineLabels.menuUnspecified}</Text>
                </View>
              ) : (dish.ingredients?.length ?? 0) > 0 && (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>{t("ingredients")}</Text>
                  <View style={styles.ingredientRow}>
                    {(dish.ingredients ?? []).map((ingredient) => (
                      <View key={ingredient} style={styles.ingredient}>
                        <Text style={styles.ingredientText}>{ingredient}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {producerInfo && (
                <View style={styles.producerCard}>
                  <View style={styles.producerHeader}>
                    <Text accessibilityRole="header" style={styles.producerTitle}>{wineLabels.grapesTitle}</Text>
                    <View style={styles.producerBadge}>
                      <Text style={styles.producerBadgeText}>{wineLabels.producerLabel}</Text>
                    </View>
                  </View>
                  <View style={styles.ingredientRow}>
                    {(wineLabels.grapes ?? producerInfo.grapes).map(grape => (
                      <View key={grape} style={styles.ingredient}>
                        <Text style={styles.ingredientText}>{grape}</Text>
                      </View>
                    ))}
                  </View>
                  <Pressable accessibilityRole="link" style={styles.producerSource}
                    onPress={() => { void Linking.openURL(producerInfo.sourceUrl).catch(() => {}); }}>
                    <Text style={styles.producerSourceText}>{producerInfo.sourceName} · {wineLabels.sourceLink} ↗</Text>
                  </Pressable>
                </View>
              )}

              {dish.worth_it ? (
                <View style={styles.advice}>
                  <Text style={styles.adviceMark}>“</Text>
                  <View style={styles.adviceCopy}>
                    <Text style={styles.adviceLabel}>{t("tavueTake")}</Text>
                    <Text style={styles.adviceText}>{dish.worth_it}</Text>
                  </View>
                </View>
              ) : null}

              <View style={styles.safetyNote}>
                <Text style={styles.safetyIcon}>AI</Text>
                <Text style={styles.safetyText}>{t("allergensNote")}</Text>
              </View>
            </View>
          </ScrollView>

          <View style={styles.actions} {...(compactPreview ? footerDrag.panHandlers : undefined)}>
            <Pressable style={styles.serverBtn} onPress={() => onShowServer(dish)}>
              <Text style={styles.serverBtnText}>{t("showServer")}</Text>
            </Pressable>

            {qty > 0 ? (
              <View style={styles.stepper}>
                <Pressable style={styles.stepBtn} onPress={() => onRemove(dish)}>
                  <Text style={styles.stepText}>−</Text>
                </Pressable>
                <View style={styles.qtyCopy}>
                  <Text style={styles.qty}>{qty}</Text>
                  <Text style={styles.qtyLabel}>{t("inYourOrder")}</Text>
                </View>
                <Pressable style={[styles.stepBtn, styles.stepBtnFilled]} onPress={() => onAdd(dish)}>
                  <Text style={[styles.stepText, styles.stepTextFilled]}>+</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable style={styles.addBtn} onPress={() => onAdd(dish)}>
                <Text style={styles.addBtnText}>{t("addToOrder")}</Text>
                <Text style={styles.addBtnArrow}>＋</Text>
              </Pressable>
            )}
          </View>
        </DraggableSheet>
      </View>
      )}
    </Modal>
  );
}

function DishPreview({ photo, label, onPress, maxWidth, maxHeight, fillColumn }: {
  photo: NonNullable<ReturnType<typeof useDishImage>>;
  label: string;
  onPress: () => void;
  maxWidth: number;
  maxHeight: number;
  fillColumn: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const [loadedRatio, setLoadedRatio] = useState<number>();
  const asset = typeof photo.source === "number" ? Image.resolveAssetSource(photo.source) : null;
  const ratio = loadedRatio ?? (asset?.width && asset.height ? asset.width / asset.height : 1);
  const width = Math.min(maxWidth, maxHeight * ratio);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={[styles.previewButton, fillColumn && styles.fullWidthPreview]}>
      <View style={[styles.previewFrame, { width: fillColumn ? "100%" : width, height: width / ratio }]}>
        <DishPhoto {...photo} resizeMode="cover" style={[styles.previewImage, { width: "100%", height: width / ratio }]}
          onLoad={({ nativeEvent: { source } }) => {
            if (source?.width > 0 && source?.height > 0) setLoadedRatio(source.width / source.height);
          }} />
      </View>
      <Text style={styles.photoExpandLabel}>{label} ↗</Text>
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: colors.overlay,
  },
  sheet: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    // A bounded body lets the ScrollView take the remaining height above the actions.
    height: "92%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: "hidden",
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.lineStrong,
  },
  scrollViewport: { flex: 1, minHeight: 0 },
  scrollContent: { paddingBottom: space(3) },
  image: {
    width: "100%",
    backgroundColor: colors.background,
  },
  photoExpandLabel: { alignSelf: "center", padding: space(2), color: colors.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 12 },
  photoViewer: { flex: 1, backgroundColor: "#171411" },
  photoViewerHeader: { flexDirection: "row", alignItems: "center", paddingHorizontal: space(4), gap: space(2) },
  photoViewerTitle: { fontSize: 20, color: "#fff", fontFamily: fonts.bodySemibold },
  viewerOriginal: { fontSize: 15, color: "#E7DED7", fontFamily: fonts.body, marginTop: 4 },
  photoViewerClose: { minHeight: 44, justifyContent: "center", paddingHorizontal: space(2) },
  photoViewerCloseText: { color: "#fff", fontFamily: fonts.bodySemibold },
  fullPhoto: { flex: 1, minHeight: 0, margin: space(2) },
  fullPhotoUnavailable: { alignSelf: "center", marginTop: space(6), color: "#fff", fontFamily: fonts.body },
  content: { padding: space(5), paddingBottom: space(3) },
  compactContent: { paddingTop: space(1) },
  compactHero: { gap: space(3) },
  wideHero: { flexDirection: "row", alignItems: "center", gap: space(6) },
  compactPhotoColumn: { alignSelf: "stretch", minWidth: 0 },
  widePhotoColumn: { width: "45%" },
  summaryColumn: { flex: 1, minWidth: 0 },
  previewButton: { alignItems: "center", maxWidth: "100%" },
  fullWidthPreview: { alignSelf: "stretch" },
  previewFrame: { overflow: "hidden", alignItems: "center", borderRadius: radius.image, backgroundColor: colors.background },
  previewBackdrop: { position: "absolute", width: "100%", height: "100%", opacity: 0.72 },
  previewImage: { backgroundColor: colors.background },
  eyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space(3),
  },
  eyebrow: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.5,
    color: colors.accent,
  },
  price: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.accentStrong,
  },
  original: {
    fontFamily: fonts.native,
    fontSize: 25,
    lineHeight: 32,
    fontWeight: "600",
    color: colors.text,
    marginTop: space(2),
  },
  romanized: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontStyle: "italic",
    color: colors.muted,
    marginTop: 2,
  },
  translated: { fontFamily: fonts.body, fontSize: 17, lineHeight: 23, color: colors.muted, marginTop: 5 },
  description: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
    marginTop: space(4),
  },
  flagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space(1.5),
    marginTop: space(4),
  },
  section: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    marginTop: space(5),
    paddingTop: space(4),
  },
  printedSection: { gap: space(1.5), marginTop: space(3) },
  printedOption: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space(3) },
  printedOptionName: { flex: 1, fontFamily: fonts.body, color: colors.text, fontSize: 14, lineHeight: 20 },
  printedHint: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, lineHeight: 17, marginTop: space(2) },
  sectionLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.5,
    color: colors.muted,
    textTransform: "uppercase",
  },
  ingredientRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space(1.5),
    marginTop: space(2.5),
  },
  ingredient: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.pill,
    paddingHorizontal: space(2.5),
    paddingVertical: space(1.5),
  },
  ingredientText: {
    fontFamily: fonts.body,
    fontSize: 11,
    color: colors.text,
  },
  menuUnspecified: {
    color: colors.muted, fontFamily: fonts.body, fontSize: 12, marginTop: space(1.5),
  },
  producerCard: {
    paddingHorizontal: space(3.5),
    paddingTop: space(3),
    marginTop: space(3),
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.image,
  },
  producerHeader: {
    flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: space(2),
  },
  producerTitle: { color: colors.text, fontFamily: fonts.bodyBold, fontSize: 14 },
  producerBadge: {
    borderRadius: radius.pill, paddingVertical: space(1), paddingHorizontal: space(2),
    backgroundColor: colors.accentWash, maxWidth: "100%",
  },
  producerBadgeText: { color: colors.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 10 },
  producerSource: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  producerSourceText: { color: colors.accentStrong, fontFamily: fonts.bodySemibold, fontSize: 11, textDecorationLine: "underline" },
  advice: {
    flexDirection: "row",
    borderRadius: radius.image,
    backgroundColor: colors.accentWash,
    padding: space(3.5),
    marginTop: space(5),
  },
  adviceMark: {
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 35,
    color: colors.accent,
    marginRight: space(2),
  },
  adviceCopy: { flex: 1 },
  adviceLabel: {
    fontFamily: fonts.mono,
    fontSize: 8,
    letterSpacing: 1.2,
    color: colors.accentStrong,
  },
  adviceText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.text,
    marginTop: space(1),
  },
  safetyNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: space(2),
    marginTop: space(4),
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: space(3),
  },
  safetyIcon: {
    width: 26,
    height: 18,
    borderRadius: 9,
    textAlign: "center",
    fontFamily: fonts.bodyBold,
    fontSize: 8,
    lineHeight: 18,
    letterSpacing: 0.5,
    color: colors.accentStrong,
    backgroundColor: colors.accentWash,
  },
  safetyText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 10,
    lineHeight: 15,
    color: colors.muted,
  },
  actions: {
    flexShrink: 0,
    flexDirection: "row",
    gap: space(2.5),
    paddingHorizontal: space(5),
    paddingTop: space(3),
    paddingBottom: space(7),
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  serverBtn: {
    minHeight: 52,
    justifyContent: "center",
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    paddingHorizontal: space(3),
  },
  serverBtnText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: colors.text,
  },
  addBtn: {
    flex: 1,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: radius.button,
    backgroundColor: colors.accent,
    paddingHorizontal: space(4),
  },
  addBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.onAccent,
  },
  addBtnArrow: { color: colors.onAccent, fontSize: 18 },
  stepper: {
    flex: 1,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: radius.button,
    backgroundColor: colors.background,
    paddingHorizontal: space(2),
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  stepBtnFilled: { backgroundColor: colors.accent, borderColor: colors.accent },
  stepText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 18,
    color: colors.text,
    lineHeight: 21,
  },
  stepTextFilled: { color: colors.onAccent },
  qtyCopy: { alignItems: "center" },
  qty: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: colors.text,
  },
  qtyLabel: {
    fontFamily: fonts.body,
    fontSize: 8,
    color: colors.muted,
  },
});
