import { useReducedMotion } from "../lib/useReducedMotion";
import React, { useEffect, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  ALLERGENS, AVOIDANCES, DIETS, EMPTY_FOOD_PROFILE,
  type Diet, type FoodProfile,
  getFoodProfile,
  saveFoodProfile,
} from "../lib/preferences";
import { fonts, radius, space, type ThemeColors } from "../theme";
import { useThemeStyles } from "../appearance";
import { getUiLanguage, useT } from "../lib/i18n";
import { dietaryLabel, type DietaryLabel } from "../lib/dietaryLabels";
import DraggableSheet from "./DraggableSheet";

export default function FoodProfileSheet({
  visible,
  onClose,
  onSaved,
}: {
  visible: boolean;
  onClose: () => void;
  onSaved?: (profile: FoodProfile) => void;
}) {
  const styles = useThemeStyles(createStyles);
  const t = useT();
  const reduceMotion = useReducedMotion();
  const redesign = Platform.OS === "ios";
  const label = (key: DietaryLabel) => dietaryLabel(getUiLanguage(), key);
  const [profile, setProfile] = useState<FoodProfile>(EMPTY_FOOD_PROFILE);
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let current = true;
    setReady(false);
    setExpanded(false);
    setError(false);
    if (visible) void getFoodProfile().then(value => {
      if (current) {
        setProfile(value);
        setExpanded(["flexitarian", "lacto", "ovo"].includes(value.diet));
        setReady(true);
      }
    });
    return () => { current = false; };
  }, [visible]);

  function toggle<K extends "avoid" | "allergens">(group: K, id: FoodProfile[K][number]) {
    setProfile(current => {
      const items: readonly string[] = current[group];
      return { ...current, [group]: items.includes(id) ? items.filter(x => x !== id) : [...items, id] };
    });
  }

  async function done() {
    if (!ready || saving) return;
    setSaving(true);
    setError(false);
    try {
      await saveFoodProfile(profile);
      onSaved?.(profile);
      onClose();
    } catch {
      setError(true);
    } finally { setSaving(false); }
  }

  function choice(id: DietaryLabel, active: boolean, onPress: () => void, radio = false) {
    return (
      <Pressable key={id} accessibilityRole={radio ? "radio" : "checkbox"} accessibilityState={{ checked: active, disabled: !ready }}
        disabled={!ready}
        style={[styles.choice, active && styles.choiceActive, radio && redesign && styles.preferenceRow, radio && redesign && active && styles.preferenceRowActive]}
        onPress={onPress}>
        <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label(id)}</Text>
        <Text style={[styles.check, active && styles.checkActive]} accessibilityElementsHidden>{active ? "✓" : radio ? "○" : "+"}</Text>
      </Pressable>
    );
  }

  const selectDiet = (diet: Diet) => setProfile(current => ({ ...current, diet }));
  const presetDiets = DIETS.filter(diet => ["none", "pescatarian", "vegetarian", "vegan"].includes(diet));
  const extraDiets = DIETS.filter(diet => !presetDiets.includes(diet));

  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={saving ? () => {} : onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} disabled={saving} accessible={false} />
        <DraggableSheet style={styles.sheet} handleStyle={styles.handle} onClose={onClose}
          active={visible} disabled={saving} handleTestID="tavue.dietary.grab">

          <Text style={styles.title} accessibilityRole="header">{label("title")}</Text>
          <Text style={styles.subtitle}>{label("intro")}</Text>
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.section} accessibilityRole="header">{label("diet")}</Text>
            <View style={redesign ? styles.preferenceGroup : styles.grid}>
              {[...presetDiets, ...(expanded ? extraDiets : extraDiets.filter(diet => diet === profile.diet))].map(diet =>
                choice(diet, profile.diet === diet, () => selectDiet(diet), true))}
            </View>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.more} onPress={() => setExpanded(value => !value)}>
              <Text style={styles.moreText}>{label(expanded ? "less" : "more")}</Text>
            </Pressable>
            <Text style={styles.section} accessibilityRole="header">{label("avoid")}</Text>
            <View style={styles.grid}>{AVOIDANCES.map(id => choice(id, profile.avoid.includes(id), () => toggle("avoid", id)))}</View>
            <Text style={styles.section} accessibilityRole="header">{label("allergens")}</Text>
            <View style={styles.grid}>{ALLERGENS.map(id => choice(id, profile.allergens.includes(id), () => toggle("allergens", id)))}</View>
            <View style={styles.spicy}>{choice("spicy", profile.preferSpicy, () => setProfile(current => ({ ...current, preferSpicy: !current.preferSpicy })))}</View>
          </ScrollView>
          {error && <Text accessibilityRole="alert" style={styles.subtitle}>{label("saveFailure")}</Text>}
          <Pressable accessibilityRole="button" disabled={!ready || saving} style={[styles.done, (!ready || saving) && styles.dim]} onPress={() => void done()}><Text style={styles.doneText}>{t("done")}</Text></Pressable>
        </DraggableSheet>
      </View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  sheet: { width: "100%", maxWidth: 540, alignSelf: "center", maxHeight: "88%", backgroundColor: colors.background, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: space(5), paddingBottom: space(7) },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.lineStrong },
  title: { fontFamily: fonts.bodyBold, fontSize: 26, lineHeight: 34, color: colors.text, marginTop: 8 },
  subtitle: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, marginVertical: 10 },
  section: { fontFamily: fonts.bodyBold, fontSize: 18, color: colors.text, marginTop: 20, marginBottom: 8 },
  preferenceGroup: {},
  preferenceRow: { minHeight: 50 },
  preferenceRowActive: { backgroundColor: colors.menuLocaleFill },
  grid: { alignItems: "stretch" },
  choice: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 50, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingHorizontal: 6 },
  choiceActive: { backgroundColor: colors.menuLocaleFill },
  more: { alignSelf: "flex-start", minHeight: 40, justifyContent: "center", paddingRight: space(3) },
  moreText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.accentStrong },
  spicy: { marginTop: space(4), marginBottom: space(2) },
  dim: { opacity: 0.55 },
  choiceText: { flexShrink: 1, fontFamily: fonts.bodyMedium, fontSize: 16, color: colors.text },
  choiceTextActive: { color: colors.accentStrong },
  check: { fontFamily: fonts.bodyBold, fontSize: 18, color: colors.mutedSoft },
  checkActive: { color: colors.accent },
  done: { minHeight: 52, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryAction, borderRadius: radius.button, marginTop: space(5) },
  doneText: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.onAccent },
});
