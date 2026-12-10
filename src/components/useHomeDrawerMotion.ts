
import React from "react";
import { AccessibilityInfo, Animated, Easing, PanResponder } from "react-native";
import { decideDrawerAxis, dragDrawerProgress, drawerSnapMs, settleDrawer } from "./homeDrawerMotion";

type Seed = {
  x: number;
  y: number;
  wasOpen: boolean;
  width: number;
  from: number;
  dx: number;
  latestTimestamp: number;
};

export function useHomeDrawerMotion({
  open, width, onOpenChange, blocked,
}: { open: boolean; width: number; onOpenChange: (open: boolean) => void; blocked: () => boolean }) {
  const progress = React.useRef(new Animated.Value(0)).current;
  const value = React.useRef(0);
  const target = React.useRef(false);
  const generation = React.useRef(0);
  const seed = React.useRef<Seed | null>(null);
  const dragging = React.useRef(false);
  const latest = React.useRef({ open, width, onOpenChange, blocked });
  latest.current = { open, width, onOpenChange, blocked };
  const reduced = React.useRef(false);
  const [reducedMotion, setReducedMotion] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  const [interacting, setInteracting] = React.useState(false);

  const setValue = React.useCallback((next: number) => {
    value.current = next;
    progress.setValue(next);
  }, [progress]);
  React.useEffect(() => {
    const id = progress.addListener(({ value: next }) => { value.current = next; });
    return () => {
      ++generation.current;
      progress.stopAnimation();
      progress.removeListener(id);
    };
  }, [progress]);
  React.useEffect(() => {
    let alive = true;
    const onChange = (next: boolean) => {
      if (alive) { reduced.current = next; setReducedMotion(next); }
    };
    void AccessibilityInfo.isReduceMotionEnabled().then(onChange).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", onChange);
    return () => { alive = false; subscription.remove(); };
  }, []);

  const animateTo = React.useCallback((opening: boolean, done?: () => void) => {
    const run = ++generation.current;
    target.current = opening;
    progress.stopAnimation();
    if (opening) setMounted(true);
    const next = Number(opening);
    const complete = () => {
      if (run !== generation.current) return;
      setValue(next);
      if (!opening) setMounted(false);
      done?.();
    };
    const duration = drawerSnapMs(value.current, opening, reduced.current);
    if (duration === 0) { complete(); return; }
    Animated.timing(progress, {
      toValue: next, duration,
      easing: opening ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
      // Touch updates and settle animation share the same value and reference.
      useNativeDriver: false,
    }).start(({ finished }) => { if (finished) complete(); });
  }, [progress, setValue]);

  const finishGesture = React.useCallback((opening: boolean) => {
    seed.current = null;
    dragging.current = false;
    setInteracting(false);
    if (opening) {
      animateTo(true);
      if (!latest.current.open) latest.current.onOpenChange(true);
    } else {
      animateTo(false, () => {
        if (latest.current.open) latest.current.onOpenChange(false);
      });
    }
  }, [animateTo]);

  // The native toolbar is controlled independently. Gesture-driven snaps set
  // target synchronously; the controlled update never restarts their animation.
  React.useEffect(() => {
    if (target.current !== open) animateTo(open);
  }, [animateTo, open]);

  const dismiss = React.useCallback((next?: () => void) => {
    if (!target.current && !dragging.current) return;
    seed.current = null;
    dragging.current = false;
    setInteracting(false);
    animateTo(false, () => {
      latest.current.onOpenChange(false);
      if (next) requestAnimationFrame(next);
    });
  }, [animateTo]);

  const pan = React.useMemo(() => PanResponder.create({
    onStartShouldSetPanResponderCapture: ({ nativeEvent }) => {
      if (dragging.current) return false;
      const finger = nativeEvent.touches[0];
      const { blocked, width } = latest.current;
      seed.current = !blocked() && nativeEvent.touches.length === 1 && finger
        ? { x: finger.pageX, y: finger.pageY, wasOpen: target.current, from: value.current, width, dx: 0, latestTimestamp: nativeEvent.timestamp }
        : null;
      return false;
    },
    onMoveShouldSetPanResponderCapture: ({ nativeEvent }) => {
      const current = seed.current;
      if (!current || latest.current.blocked() || nativeEvent.touches.length !== 1) {
        seed.current = null;
        return false;
      }
      const travel = nativeEvent.pageX - current.x;
      const axis = decideDrawerAxis(travel, nativeEvent.pageY - current.y, current.wasOpen);
      if (axis === "reject") seed.current = null;
      if (axis === "claim") current.dx = travel;
      return axis === "claim";
    },
    onPanResponderGrant: ({ nativeEvent }) => {
      const current = seed.current;
      if (!current) return;
      ++generation.current;
      progress.stopAnimation();
      current.from = value.current;
      current.latestTimestamp = nativeEvent.timestamp;
      dragging.current = true;
      setMounted(true);
      setInteracting(true);
      setValue(dragDrawerProgress(current.from, current.dx, current.width));
    },
    onPanResponderStart: ({ nativeEvent }) => {
      const current = seed.current;
      if (current && dragging.current && nativeEvent.touches.length !== 1) finishGesture(current.wasOpen);
    },
    onPanResponderMove: ({ nativeEvent }) => {
      const current = seed.current;
      if (!current || !dragging.current) return;
      if (nativeEvent.touches.length !== 1 || latest.current.blocked()) {
        finishGesture(current.wasOpen);
        return;
      }
      current.dx = nativeEvent.pageX - current.x;
      current.latestTimestamp = nativeEvent.timestamp;
      setValue(dragDrawerProgress(current.from, current.dx, current.width));
    },
    onPanResponderRelease: ({ nativeEvent }, state) => {
      const current = seed.current;
      if (!current || !dragging.current) return;
      // Native reports the last move velocity even when the finger pauses.
      const vx = nativeEvent.timestamp - current.latestTimestamp < 110 ? state.vx : 0;
      finishGesture(settleDrawer(value.current, vx, current.dx, current.wasOpen));
    },
    onPanResponderTerminationRequest: () => !dragging.current,
    onPanResponderTerminate: () => {
      const current = seed.current;
      if (current && dragging.current) finishGesture(current.wasOpen);
      seed.current = null;
    },
  }), [finishGesture, progress, setValue]);

  return { progress, mounted, interacting, reducedMotion, dismiss, panHandlers: pan.panHandlers };
}
