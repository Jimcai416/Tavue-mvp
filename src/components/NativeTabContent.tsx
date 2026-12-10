import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AdaptiveLayout from "./AdaptiveLayout";

/** Apply content insets inside each native screen, not around its navigation controller. */
export default function NativeTabContent({ children }: React.PropsWithChildren) {
  return (
    <SafeAreaProvider>
      <AdaptiveLayout navigation={null}>{children}</AdaptiveLayout>
    </SafeAreaProvider>
  );
}
