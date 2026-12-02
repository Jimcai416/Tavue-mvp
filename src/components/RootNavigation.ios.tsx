import React, { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StyleSheet } from "react-native";
import { ScreenStack, ScreenStackItem, Tabs } from "react-native-screens";
import { useT } from "../lib/i18n";
import { colors } from "../theme";
import AdaptiveLayout from "./AdaptiveLayout";
import { AmbientBackdrop } from "./GlassSurface";
import type { RootNavigationProps } from "./RootNavigation";

const tabs = [
  { key: "scan", label: "tabScan", icon: "viewfinder" },
  { key: "orderHistory", label: "tabHistory", icon: "clock" },
] as const;

function TabContent({ children }: React.PropsWithChildren) {
  return (
    <SafeAreaProvider>
      <AmbientBackdrop />
      <AdaptiveLayout navigation={null}>{children}</AdaptiveLayout>
    </SafeAreaProvider>
  );
}

export default function RootNavigation({
  activeTab, hidden, onSelect, detail, onDetailBack, children,
}: RootNavigationProps) {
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
          {tab.key === activeTab && (tab.key === "scan" ? (
            // Mounted native stack items stay active. UIKit chooses the top controller.
            <ScreenStack style={styles.stack}>
              <ScreenStackItem
                screenId="scan"
                activityState={2}
                headerConfig={{ hidden: true, title: t("tabScan") }}
              >
                <TabContent>{children}</TabContent>
              </ScreenStackItem>
              {detail && (
                <ScreenStackItem
                  screenId="results"
                  activityState={2}
                  onDismissed={onDetailBack}
                  headerConfig={{
                    backgroundColor: colors.background,
                    color: colors.text,
                    hideShadow: true,
                    backButtonDisplayMode: "minimal",
                  }}
                >
                  <TabContent>{detail}</TabContent>
                </ScreenStackItem>
              )}
            </ScreenStack>
          ) : (
            <TabContent>{children}</TabContent>
          ))}
        </Tabs.Screen>
      ))}
    </Tabs.Host>
  );
}


const styles = StyleSheet.create({
  stack: { flex: 1 },
});
