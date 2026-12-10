import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true, changed = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", next => {
      changed = true;
      if (active) setReduced(next);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(initial => {
      if (active && !changed) setReduced(initial);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);
  return reduced;
}
