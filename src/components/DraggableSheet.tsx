import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type PropsWithChildren, type Ref } from "react";
import {
  AccessibilityInfo, Animated, Easing, PanResponder, Platform, StyleSheet, View,
  type StyleProp, type ViewStyle,
} from "react-native";
import { shouldCaptureSheetDrag, shouldDismissSheetDrag, sheetDragOffset } from "./sheetDrag";

export type DraggableSheetHandle = {
  dismiss: (dragDistance?: number) => void;
  previewDrag: (distance: number) => void;
  cancelPreviewDrag: () => void;
};

type Props = PropsWithChildren<{
  style: StyleProp<ViewStyle>;
  handleStyle: StyleProp<ViewStyle>;
  onClose: () => void;
  active?: boolean;
  disabled?: boolean;
  nativeID?: string;
  handleTestID?: string;
  dismissRef?: Ref<DraggableSheetHandle>;
}>;

// The grip is the only installed gesture recognizer. A sheet may opt into
// programmatic dismissal from its own native or sibling gestures.
export default function DraggableSheet({
  style, handleStyle, onClose, active = true, disabled = false,
  nativeID, handleTestID, dismissRef, children,
}: Props) {
  const offset = useRef(new Animated.Value(0)).current;
  const height = useRef(0);
  const closing = useRef(false);
  const reduceMotion = useRef(false);
  const latest = useRef({ onClose, active, disabled });
  latest.current = { onClose, active, disabled };
  const useNativeDriver = Platform.OS !== "web";

  useEffect(() => {
    if (!active) {
      closing.current = false;
      offset.stopAnimation();
      offset.setValue(0);
    }
  }, [active, offset]);
  useEffect(() => () => { offset.stopAnimation(); }, [offset]);
  useEffect(() => {
    let listening = true;
    let receivedEvent = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      receivedEvent = true;
      reduceMotion.current = enabled;
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (listening && !receivedEvent) reduceMotion.current = enabled;
    }, () => {});
    return () => {
      listening = false;
      subscription.remove();
    };
  }, []);

  const snapBack = useCallback(() => {
    if (closing.current) return;
    if (reduceMotion.current) {
      offset.stopAnimation();
      offset.setValue(0);
      return;
    }
    Animated.spring(offset, {
      toValue: 0,
      stiffness: 320,
      damping: 30,
      mass: 0.8,
      overshootClamping: true,
      useNativeDriver,
    }).start();
  }, [offset, useNativeDriver]);

  const dismiss = useCallback((dragDistance = 0) => {
    const current = latest.current;
    if (!current.active || current.disabled || closing.current) return;
    closing.current = true;
    offset.stopAnimation();
    const destination = Math.max(160, height.current + 24, dragDistance + 24);
    if (reduceMotion.current) {
      offset.setValue(destination);
      latest.current.onClose();
      return;
    }
    Animated.timing(offset, {
      toValue: destination,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver,
    }).start(({ finished }) => {
      closing.current = false;
      if (finished && latest.current.active && !latest.current.disabled) {
        latest.current.onClose();
      } else if (finished && latest.current.active) {
        snapBack();
      }
    });
  }, [offset, snapBack, useNativeDriver]);

  const previewDrag = useCallback((distance: number) => {
    const current = latest.current;
    if (!current.active || current.disabled || closing.current || !Number.isFinite(distance)) return;
    offset.setValue(sheetDragOffset(distance));
  }, [offset]);

  useImperativeHandle(dismissRef, () => ({
    dismiss, previewDrag, cancelPreviewDrag: snapBack,
  }), [dismiss, previewDrag, snapBack]);

  const pan = useMemo(() => {
    const canStart = () => latest.current.active && !latest.current.disabled && !closing.current;
    return PanResponder.create({
      // This dedicated grip owns native touches from touch-down. Waiting for a
      // move can leave the first swipe with a host or scroll recognizer.
      onStartShouldSetPanResponderCapture: (event) =>
        Platform.OS !== "web" && canStart() && event.nativeEvent.touches.length === 1,
      onMoveShouldSetPanResponder: (_, gesture) =>
        canStart() && shouldCaptureSheetDrag(gesture),
      onPanResponderGrant: () => {
        offset.stopAnimation();
      },
      onPanResponderMove: (_, gesture) => {
        if (!canStart() || gesture.numberActiveTouches > 1) return;
        previewDrag(gesture.dy);
      },
      onPanResponderRelease: (_, gesture) => {
        const current = latest.current;
        if (!current.active || current.disabled || !shouldDismissSheetDrag(gesture, height.current)) {
          snapBack();
          return;
        }
        dismiss(gesture.dy);
      },
      onPanResponderTerminate: snapBack,
      onPanResponderTerminationRequest: () => false,
    });
  }, [dismiss, offset, previewDrag, snapBack]);

  return (
    <Animated.View
      nativeID={nativeID}
      style={[style, { transform: [{ translateY: offset }] }]}
      onLayout={({ nativeEvent }) => { height.current = nativeEvent.layout.height; }}
      accessibilityViewIsModal
      onAccessibilityEscape={disabled ? undefined : onClose}
    >
      <View
        testID={handleTestID}
        style={styles.hitArea}
        accessible={false}
        collapsable={false}
        pointerEvents="box-only"
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={handleStyle} />
      </View>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hitArea: {
    minHeight: 48,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
});
