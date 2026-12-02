import React, { PropsWithChildren } from "react";
import {
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { type ThemeColors } from "../theme";
import { useAppearance, useThemeStyles } from "../appearance";

type GlassSurfaceProps = PropsWithChildren<{
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  intensity?: number;
  strong?: boolean;
  nativeGlass?: boolean;
  interactive?: boolean;
  clear?: boolean;
}>;

type EdgeGlassProps = {
  style?: StyleProp<ViewStyle>;
  intensity?: number;
};

export default function GlassSurface({
  children,
  style,
  contentStyle,
  intensity = 48,
  strong = false,
  nativeGlass = true,
  interactive = true,
  clear = false,
}: GlassSurfaceProps) {
  const styles = useThemeStyles(createStyles);
  const { scheme } = useAppearance();
  const useNativeGlass =
    nativeGlass &&
    Platform.OS === "ios" &&
    isGlassEffectAPIAvailable() &&
    isLiquidGlassAvailable();

  const tintColor = clear ? "transparent" : scheme === "dark"
    ? (strong ? "rgba(48,37,34,0.58)" : "rgba(48,37,34,0.36)")
    : (strong ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.14)");

  if (useNativeGlass) {
    return (
      <GlassView
        colorScheme={scheme}
        glassEffectStyle={strong ? "regular" : "clear"}
        isInteractive={interactive}
        tintColor={tintColor}
        style={[styles.frame, style]}
      >
        {!clear && (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.nativeTint,
              strong && styles.nativeTintStrong,
            ]}
          />
        )}
        <View style={contentStyle}>{children}</View>
      </GlassView>
    );
  }

  return (
    <View style={[styles.frame, style]}>
      <BlurView
        tint={clear ? (scheme === "dark" ? "systemUltraThinMaterialDark" : "systemUltraThinMaterialLight") : scheme}
        intensity={intensity}
        experimentalBlurMethod={
          Platform.OS === "android" ? "dimezisBlurView" : "none"
        }
        style={StyleSheet.absoluteFill}
      />
      {!clear && (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.tint,
            strong && styles.tintStrong,
          ]}
        />
      )}
      <View style={contentStyle}>{children}</View>
    </View>
  );
}

/**
 * A borderless material for screen edges. It deliberately uses BlurView on
 * every platform so its opacity can animate as content moves underneath it.
 * Interactive controls layered above still use the native Liquid Glass path.
 */
export function EdgeGlass({ style, intensity = 52 }: EdgeGlassProps) {
  const styles = useThemeStyles(createStyles);
  const { scheme } = useAppearance();
  return (
    <View pointerEvents="none" style={[styles.edgeFrame, style]}>
      <BlurView
        tint={scheme}
        intensity={intensity}
        experimentalBlurMethod={
          Platform.OS === "android" ? "dimezisBlurView" : "none"
        }
        style={StyleSheet.absoluteFill}
      />
      <View style={[StyleSheet.absoluteFill, styles.edgeTint]} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  frame: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.glassLine,
    backgroundColor: colors.glassFrame,
  },
  tint: { backgroundColor: colors.glass },
  tintStrong: { backgroundColor: colors.glassStrong },
  nativeTint: { backgroundColor: colors.nativeGlassTint },
  nativeTintStrong: { backgroundColor: colors.nativeGlassTintStrong },
  edgeFrame: {
    overflow: "hidden",
    backgroundColor: "transparent",
  },
  edgeTint: { backgroundColor: colors.glassEdge },
});
