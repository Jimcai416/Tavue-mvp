import type { ScanResult, Screen } from "../types";

// The cancel function identifies one scan. Ignore callbacks after a swipe back,
// a retry from an older session, or switching away to history/profile.
export function updateLiveMenu(
  current: Screen, result: ScanResult | null, language: string, cancel: () => void,
): Screen {
  if (current.name === "results" && current.live?.cancel === cancel) {
    if (!result) return {name:"scan"};
    if (result.dishes.length <= current.result.dishes.length) return current;
    return {...current,result};
  }
  if (!result?.dishes.length || current.name !== "scan") return current;
  return {name:"results", result, live:{language,cancel}};
}
