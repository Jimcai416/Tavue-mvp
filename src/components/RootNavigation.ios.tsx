import React, { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Tabs } from "react-native-screens";
import { useT } from "../lib/i18n";
import { colors } from "../theme";
import AdaptiveLayout from "./AdaptiveLayout";
import { AmbientBackdrop } from "./GlassSurface";
import type { RootNavigationProps } from "./RootNavigation";

const tabs = [
  { key: "scan", label: "tabScan", icon: "viewfinder" },
  { key: "orderHistory", label: "tabHistory", icon: "clock" },
  { key: "profile", label: "tabProfile", icon: "person.crop.circle" },
] as const;

export default function RootNavigation({ activeTab, hidden, onSelect, children }: RootNavigationProps) {
  const t = useT();
  const [provenance, setProvenance] = useState(0);

  return (
    <Tabs.Host
      navStateRequest={{ selectedScreenKey: activeTab, baseProvenance: provenance }}
      tabBarHidden={hidden}
      nativeContainerStyle={{ backgroundColor: colors.background }}
      ios={{ tabBarTintColor: colors.accentStrong }}
      onTabSelected={({ nativeEvent }) => {
        setProvenance(nativeEvent.provenance);
        const tab = tabs.find(({ key }) => key === nativeEvent.selectedScreenKey);
        if (tab && tab.key !== activeTab && nativeEvent.actionOrigin !== "programmatic-js") onSelect(tab.key);
      }}
    >
      {tabs.map(tab => (
        <Tabs.Screen
          key={tab.key}
          screenKey={tab.key}
          title={t(tab.label)}
          ios={{ icon: { type: "sfSymbol", name: tab.icon }, overrideScrollViewContentInsetAdjustmentBehavior: false }}
        >
          {tab.key === activeTab && (
            <SafeAreaProvider>
              <AmbientBackdrop />
              <AdaptiveLayout navigation={null}>{children}</AdaptiveLayout>
            </SafeAreaProvider>
          )}
        </Tabs.Screen>
      ))}
    </Tabs.Host>
  );
}
