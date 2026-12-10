import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useT } from "../lib/i18n";
import { radius, space, type ThemeColors } from "../theme";
import { useColors, useThemeStyles } from "../appearance";
import { SIDE_NAVIGATION_GAP, SIDE_NAVIGATION_WIDTH, useAdaptiveLayout } from "./AdaptiveLayout";
import GlassSurface from "./GlassSurface";

export type RootTab = "scan" | "orderHistory" | "profile";

export const TAB_BAR_CONTENT_INSET = 94;

const ROOT_TABS: RootTab[] = ["scan", "orderHistory", "profile"];
const TAB_GAP = space(1);
const BAR_PADDING = 4;
const BAR_HEIGHT = 52;
const TAB_HEIGHT = BAR_HEIGHT - BAR_PADDING * 2;
const DRAG_START_DISTANCE = 5;
const COMPACT_SCALE = 0.86;
const RELEASE_LOOKAHEAD_MS = 100;
const clampTabPosition = (index: number) => Math.max(0, Math.min(ROOT_TABS.length - 1, index));


function ScanGlyph({ active }: { active: boolean }) {
  const colors = useColors();
  const styles = useThemeStyles(createStyles);
  const tint = active ? colors.text : colors.muted;
  return (
    <View style={styles.scanGlyph}>
      <View style={[styles.scanCorner, styles.scanTopLeft, { borderColor: tint }]} />
      <View style={[styles.scanCorner, styles.scanTopRight, { borderColor: tint }]} />
      <View style={[styles.scanCorner, styles.scanBottomLeft, { borderColor: tint }]} />
      <View style={[styles.scanCorner, styles.scanBottomRight, { borderColor: tint }]} />
      <View style={[styles.scanDot, { backgroundColor: tint }]} />
    </View>
  );
}

function HistoryGlyph({ active }: { active: boolean }) {
  const colors = useColors();
  const styles = useThemeStyles(createStyles);
  const tint = active ? colors.text : colors.muted;
  return (
    <View style={[styles.historyGlyph, { borderColor: tint }]}>
      <View style={[styles.clockHand, { backgroundColor: tint }]} />
      <View style={[styles.clockMinute, { backgroundColor: tint }]} />
    </View>
  );
}

function ProfileGlyph({ active }: { active: boolean }) {
  const colors = useColors();
  const tint = active ? colors.text : colors.muted;
  return (
    <View style={[profileIcon.ring, { borderColor: tint }]}>
      <View style={[profileIcon.head, { backgroundColor: tint }]} />
      <View style={[profileIcon.shoulders, { borderColor: tint }]} />
    </View>
  );
}
const profileIcon = StyleSheet.create({
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: "center", overflow: "hidden" },
  head: { width: 5, height: 5, borderRadius: 3, marginTop: 4 },
  shoulders: { width: 11, height: 6, marginTop: 2, borderWidth: 1.5, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomWidth: 0 },
});

export default function BottomTabBar({
  activeTab,
  compact = false,
  onSelect,
}: {
  activeTab: RootTab;
  compact?: boolean;
  onSelect: (tab: RootTab) => void;
}) {
  const styles = useThemeStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { sideNavigation } = useAdaptiveLayout();
  const t = useT();
  const activeIndex = ROOT_TABS.indexOf(activeTab);
  const indicatorPosition = useRef(new Animated.Value(activeIndex)).current;
  const settledTarget = useRef<number | null>(activeIndex);
  const gestureState = useRef<{ start: number; grantDx: number; step: number; position: number; activeIndex: number } | null>(null);
  const settleAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const dragLensAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const compactProgress = useRef(new Animated.Value(compact ? 1 : 0)).current;
  const compactValue = useRef(compact ? 1 : 0);
  const lensResponse = useRef(new Animated.Value(1)).current;
  const tabLifts = useRef(
    ROOT_TABS.map((_, index) => new Animated.Value(index === activeIndex ? 1 : 0))
  ).current;
  const [barWidth, setBarWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(true);
  const tabs: Array<{
    id: RootTab;
    label: string;
    icon: (active: boolean) => React.ReactNode;
  }> = [
    { id: "scan", label: t("tabScan"), icon: (active) => <ScanGlyph active={active} /> },
    {
      id: "orderHistory",
      label: t("tabHistory"),
      icon: (active) => <HistoryGlyph active={active} />,
    },
    { id: "profile", label: t("tabProfile"), icon: (active) => <ProfileGlyph active={active} /> },
  ];

  useEffect(() => {
    if (sideNavigation) return;
    let listening = true;
    let receivedEvent = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      receivedEvent = true;
      setReduceMotion(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (listening && !receivedEvent) setReduceMotion(enabled);
    }).catch(() => {});
    return () => {
      listening = false;
      subscription?.remove();
    };
  }, [sideNavigation]);

  const tabWidth = Math.max(
    0,
    (barWidth - BAR_PADDING * 2 - TAB_GAP * (ROOT_TABS.length - 1)) /
      ROOT_TABS.length
  );
  const tabStep = tabWidth + TAB_GAP;
  const latest = useRef({ activeIndex, onSelect, reduceMotion, tabStep, tabWidth, sideNavigation });
  latest.current = { activeIndex, onSelect, reduceMotion, tabStep, tabWidth, sideNavigation };

  const stopSettling = useCallback(() => {
    settleAnimation.current?.stop();
    settleAnimation.current = null;
    dragLensAnimation.current?.stop();
    dragLensAnimation.current = null;
  }, []);

  const settle = useCallback((index: number, forceInstant = false) => {
    const target = clampTabPosition(index);
    // The release already owns this spring. The parent's activeTab update
    // acknowledges it rather than starting another spring or lens pulse.
    if (!forceInstant && settledTarget.current === target) return;
    settledTarget.current = target;
    stopSettling();

    if (forceInstant || latest.current.reduceMotion) {
      indicatorPosition.setValue(target);
      lensResponse.setValue(1);
      tabLifts.forEach((lift, index) => lift.setValue(index === target ? 1 : 0));
      return;
    }

    // Keep these few values on JS so a new drag can take ownership of the
    // current position synchronously instead of racing a native stop callback.
    const spring = (value: Animated.Value, toValue: number) => Animated.spring(value, {
      toValue,
      damping: 21,
      stiffness: 265,
      mass: 0.68,
      overshootClamping: true,
      isInteraction: false,
      useNativeDriver: false,
    });
    const animation = Animated.parallel([
      spring(indicatorPosition, target),
      spring(lensResponse, 1),
      ...tabLifts.map((lift, index) => spring(lift, index === target ? 1 : 0)),
    ]);
    settleAnimation.current = animation;
    animation.start(() => {
      if (settleAnimation.current === animation) settleAnimation.current = null;
    });
  }, [indicatorPosition, lensResponse, stopSettling, tabLifts]);

  useEffect(() => {
    if (sideNavigation) {
      gestureState.current = null;
      settledTarget.current = null;
      stopSettling();
      return;
    }
    if (gestureState.current) {
      if (reduceMotion) {
        dragLensAnimation.current?.stop();
        lensResponse.setValue(1);
      }
      return;
    }
    settle(activeIndex, reduceMotion);
  }, [activeIndex, lensResponse, reduceMotion, settle, sideNavigation, stopSettling]);

  useEffect(() => {
    if (sideNavigation) return;
    if (reduceMotion) {
      compactProgress.setValue(compact ? 1 : 0);
      return;
    }
    const animation = Animated.spring(compactProgress, {
      toValue: compact ? 1 : 0,
      damping: 20,
      stiffness: 235,
      mass: 0.72,
      isInteraction: false,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [compact, compactProgress, reduceMotion, sideNavigation]);

  useEffect(() => {
    const listener = compactProgress.addListener(({ value }) => { compactValue.current = value; });
    return () => compactProgress.removeListener(listener);
  }, [compactProgress]);

  useEffect(() => stopSettling, [stopSettling]);

  const panResponder = useMemo(
    () => PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        !latest.current.sideNavigation && latest.current.tabWidth > 0 &&
        gesture.numberActiveTouches === 1 &&
        Math.abs(gesture.dx) >= DRAG_START_DISTANCE &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15,
      onPanResponderGrant: (_, gesture) => {
        const { activeIndex, tabStep } = latest.current;
        stopSettling();
        settledTarget.current = null;
        // All attached animations are JS-driven. Capture the displayed values
        // after stopping, and measure travel in the currently visible scale.
        let start = activeIndex;
        indicatorPosition.stopAnimation((value) => { start = value; });
        gestureState.current = {
          start, grantDx: gesture.dx, position: start, activeIndex,
          step: tabStep * (1 - (1 - COMPACT_SCALE) * compactValue.current),
        };
        if (!latest.current.reduceMotion) {
          const animation = Animated.spring(lensResponse, {
            toValue: 0,
            damping: 19,
            stiffness: 260,
            mass: 0.58,
            isInteraction: false,
            useNativeDriver: false,
          });
          dragLensAnimation.current = animation;
          animation.start();
        }
      },
      onPanResponderMove: (_, gesture) => {
        const drag = gestureState.current;
        if (!drag || drag.step <= 0 || gesture.numberActiveTouches !== 1) return;
        const next = clampTabPosition(drag.start + (gesture.dx - drag.grantDx) / drag.step);
        drag.position = next;
        indicatorPosition.setValue(next);
        tabLifts.forEach((value, index) =>
          value.setValue(latest.current.reduceMotion ? Number(index === Math.round(next))
            : Math.max(0, 1 - Math.abs(next - index)))
        );
      },
      onPanResponderRelease: (_, gesture) => {
        const drag = gestureState.current;
        if (!drag) return;
        gestureState.current = null;
        const { activeIndex, onSelect } = latest.current;
        // If navigation changed externally mid-gesture, don't override it.
        const target = activeIndex !== drag.activeIndex || drag.step <= 0 ? activeIndex :
          clampTabPosition(Math.round(drag.position + Math.max(-0.45, Math.min(0.45,
            gesture.vx * RELEASE_LOOKAHEAD_MS / drag.step))));
        settle(target);
        if (target !== activeIndex) onSelect(ROOT_TABS[target]);
      },
      onPanResponderTerminate: () => {
        if (!gestureState.current) return;
        gestureState.current = null;
        settle(latest.current.activeIndex);
      },
      onPanResponderTerminationRequest: () => false,
    }),
    [indicatorPosition, lensResponse, settle, stopSettling, tabLifts]
  );

  if (sideNavigation) {
    return (
      <View style={[styles.rail, { right: insets.right + SIDE_NAVIGATION_GAP, top: insets.top, bottom: insets.bottom }]} pointerEvents="box-none">
        <GlassSurface style={styles.railGlass} contentStyle={styles.railTabs} intensity={18} clear>
          {tabs.map(tab => (
            <Pressable key={tab.id} accessibilityRole="tab" accessibilityLabel={tab.label}
              accessibilityState={{ selected: activeTab === tab.id }} onPress={() => onSelect(tab.id)}
              style={({ pressed }) => [styles.railTab, activeTab === tab.id && styles.railActive, pressed && styles.tabPressed]}>
              {tab.icon(activeTab === tab.id)}
            </Pressable>
          ))}
        </GlassSurface>
      </View>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.layer, { left: insets.left, right: insets.right, height: Math.max(insets.bottom, space(2)) + 132 }]}
    >
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.positioner,
          {
            bottom: Math.max(insets.bottom, space(2.5)),
            transform: [
              {
                translateY: compactProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 7],
                }),
              },
              {
                scaleX: compactProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, COMPACT_SCALE],
                }),
              },
              {
                scaleY: compactProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, COMPACT_SCALE],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.barFrame} {...panResponder.panHandlers}>
          <GlassSurface
            style={styles.glass}
            contentStyle={styles.tabs}
            intensity={18}
            clear
          >
          <View
            style={StyleSheet.absoluteFill}
            onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
            pointerEvents="none"
          >
            {tabWidth > 0 && (
              <Animated.View
                style={[
                  styles.activeLensFrame,
                  {
                    left: BAR_PADDING,
                    width: tabWidth,
                    transform: [
                      { translateX: Animated.multiply(indicatorPosition, tabStep) },
                      {
                        scaleX: lensResponse.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.92, 1],
                        }),
                      },
                    ],
                  },
                ]}
              />
            )}
          </View>

          {tabs.map((tab, index) => {
          const active = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(tab.id)}
              style={({ pressed }) => [
                styles.tab,
                pressed && styles.tabPressed,
              ]}
            >
              <Animated.View
                style={[
                  styles.tabContent,
                  {
                    opacity: tabLifts[index].interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.78, 1],
                    }),
                    transform: [
                      {
                        translateY: tabLifts[index].interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, -1.5],
                        }),
                      },
                      {
                        scale: tabLifts[index].interpolate({
                          inputRange: [0, 1],
                          outputRange: [1, 1.045],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {tab.icon(active)}
              </Animated.View>
            </Pressable>
          );
          })}
          </GlassSurface>
        </View>
      </Animated.View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  rail: { position: "absolute", width: SIDE_NAVIGATION_WIDTH - SIDE_NAVIGATION_GAP * 2, justifyContent: "center", zIndex: 80 },
  railGlass: { borderRadius: 28 },
  railTabs: { padding: 4, gap: 8 },
  railTab: { height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24 },
  railActive: { backgroundColor: colors.activeGlass },
  layer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 79,
  },
  positioner: {
    position: "absolute",
    left: space(5),
    right: space(5),
    zIndex: 80,
  },
  barFrame: {
    width: "100%",
  },
  glass: {
    height: BAR_HEIGHT,
    borderRadius: radius.pill,
    borderColor: "rgba(255,255,255,0.18)",
    backgroundColor: "transparent",
  },
  tabs: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    padding: BAR_PADDING,
    gap: TAB_GAP,
  },
  activeLensFrame: {
    position: "absolute",
    top: BAR_PADDING,
    height: TAB_HEIGHT,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    backgroundColor: colors.activeGlass,
  },
  tab: {
    flex: 1,
    height: TAB_HEIGHT,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    zIndex: 2,
  },
  tabContent: {
    alignItems: "center",
    justifyContent: "center",
  },
  tabPressed: {
    opacity: 0.68,
  },
  scanGlyph: {
    width: 21,
    height: 20,
  },
  scanCorner: {
    position: "absolute",
    width: 7,
    height: 7,
  },
  scanTopLeft: { left: 0, top: 0, borderLeftWidth: 1.5, borderTopWidth: 1.5 },
  scanTopRight: { right: 0, top: 0, borderRightWidth: 1.5, borderTopWidth: 1.5 },
  scanBottomLeft: { left: 0, bottom: 0, borderLeftWidth: 1.5, borderBottomWidth: 1.5 },
  scanBottomRight: { right: 0, bottom: 0, borderRightWidth: 1.5, borderBottomWidth: 1.5 },
  scanDot: {
    position: "absolute",
    width: 4,
    height: 4,
    borderRadius: 2,
    left: 8.5,
    top: 8,
  },
  historyGlyph: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  clockHand: {
    position: "absolute",
    width: 1.5,
    height: 6,
    left: 8.75,
    top: 3,
    borderRadius: 1,
  },
  clockMinute: {
    position: "absolute",
    width: 5,
    height: 1.5,
    left: 8.75,
    top: 8.5,
    borderRadius: 1,
    transform: [{ rotate: "30deg" }],
  },
});
