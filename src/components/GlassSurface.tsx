import React, { PropsWithChildren } from "react";
import {
  Animated,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { type ThemeColors } from "../theme";
import { useAppearance, useColors, useThemeStyles } from "../appearance";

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
  feathered?: boolean;
};

export function scrollGlassOpacity(offset: Animated.Value) {
  return offset.interpolate({
    inputRange: [0, 6, 24, 60, 100],
    outputRange: [0, 0.03, 0.28, 0.78, 1],
    extrapolate: "clamp",
  });
}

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
export function EdgeGlass({ style, intensity = 52, feathered = false }: EdgeGlassProps) {
  const styles = useThemeStyles(createStyles);
  const { scheme } = useAppearance();
  const colors = useColors();
  return (
    <View pointerEvents="none" style={[styles.edgeFrame, feathered && styles.featheredFrame, style]}>
      <BlurView
        tint={scheme}
        intensity={intensity}
        experimentalBlurMethod={
          Platform.OS === "android" ? "dimezisBlurView" : "none"
        }
        style={StyleSheet.absoluteFill}
      />
      {feathered ? <>
        {/* Make the native blur boundary fully opaque before fading that same
            canvas over content, so the end of the blur never draws a seam. */}
        <LinearGradient
          colors={[colors.glassEdge, colors.glassEdge, colors.background]}
          locations={[0, 0.48, 1]}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={[colors.background, colors.background + "DA", colors.background + "82", colors.background + "32", colors.background + "00"]}
          locations={[0, 0.19, 0.50, 0.78, 1]}
          style={styles.featherBottom}
        />
      </> : <View style={[StyleSheet.absoluteFill, styles.edgeTint]} />}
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
  featheredFrame: { overflow: "visible" },
  featherBottom: { position: "absolute", left: 0, right: 0, top: "100%", height: 34 },
});
