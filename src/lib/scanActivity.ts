import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

type Phase = "start" | "progress" | "ready" | "stop" | "cleanup";
type NativeScanActivity = {setState(id: string, phase: Phase, count: number, chinese: boolean): Promise<void>};
const native = Platform.OS === "ios"
  ? requireOptionalNativeModule<NativeScanActivity>("TavueScanActivity") : null;

// Never block a scan on ActivityKit. Serialize to prevent a delayed start after cancellation.
let updates = Promise.resolve();
export function scanActivity(id: string, phase: Phase, count = 0, chinese = false) {
  if (!native || (phase === "progress" && count !== 1 && count % 5 !== 0)) return;
  updates = updates.then(() => native.setState(id, phase, count, chinese)).catch(() => {});
}
