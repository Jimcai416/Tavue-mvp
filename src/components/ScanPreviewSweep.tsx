import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useColors } from "../appearance";

const BEAM_HEIGHT = 44;
const CYCLE_MS = 1080;
const EDGE_ALPHA = "00";

export default function ScanPreviewSweep() {
  const { accent } = useColors();
  const [previewHeight, setPreviewHeight] = useState(0);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const phase = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let live = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      changed = true;
      setReduceMotion(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (live && !changed) setReduceMotion(enabled);
    }).catch(() => {
      // A static marker is a safe fallback if the platform's preference can't be read.
      if (live && !changed) setReduceMotion(true);
    });
    return () => { live = false; subscription.remove(); };
  }, []);

  const animate = reduceMotion === false && previewHeight > 0;
  useEffect(() => {
    if (!animate) return;
    phase.setValue(0);
    const loop = Animated.loop(Animated.timing(phase, {
      toValue: 1,
      duration: CYCLE_MS,
      easing: Easing.linear,
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [animate, phase]);

  const transparent = `${accent}${EDGE_ALPHA}`;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => setPreviewHeight(nativeEvent.layout.height)}
    >
      {animate ? (
        <Animated.View style={[styles.beam, {
          opacity: phase.interpolate({ inputRange: [0, 0.12, 0.89, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateY: phase.interpolate({
            inputRange: [0, 1],
            outputRange: [-BEAM_HEIGHT, previewHeight],
          }) }],
        }]}>
          <LinearGradient
            colors={[transparent, `${accent}32`, `${accent}09`, transparent]}
            locations={[0, 0.69, 0.75, 1]}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={[transparent, `${accent}DE`, `${accent}DE`, transparent]}
            locations={[0, 0.15, 0.85, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.beamLine}
          />
        </Animated.View>
      ) : reduceMotion === true ? (
        <View style={[styles.staticLine, { backgroundColor: `${accent}9C` }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  beam: { position: "absolute", left: 0, right: 0, top: 0, height: BEAM_HEIGHT },
  beamLine: { position: "absolute", left: 12, right: 12, top: 30, height: 1.5 },
  staticLine: { position: "absolute", left: 16, right: 16, top: "48%", height: 1 },
});
