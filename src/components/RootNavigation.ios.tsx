import React, { useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { ScreenStack, ScreenStackItem, Tabs } from "react-native-screens";
import type { ScreenStackHeaderConfigProps } from "react-native-screens";
import { useT } from "../lib/i18n";
import { useAppearance } from "../appearance";
import NativeTabContent from "./NativeTabContent";
import { NativeProfileRail, NativeResultFilter, NativeStatusTop, type ProfileRailBack } from "./nativeStatusInsets";
import type { RootNavigationProps } from "./RootNavigation";

const tabs = [
  { key: "scan", label: "tabScan", icon: "viewfinder" },
  { key: "orderHistory", label: "tabHistory", icon: "clock" },
  { key: "profile", label: "tabProfile", icon: "person.crop.circle" },
] as const;

export default function RootNavigation({
  activeTab, scanSlot, scanState, hidden, onSelect, detail, onDetailBack, onOpenResultFilter, serverOrder, onServerOrderBack, homeDrawerOpen, homeDrawerCanGoBack, onHomeDrawerBack, onOpenHomeMenu, onCloseHomeMenu, onHomeMenuSettings, children,
}: RootNavigationProps) {
  const { colors, scheme } = useAppearance();
  const { top: systemTop, left, right } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const duoRail = Platform.OS === "ios" && !Platform.isPad && (right >= 35 && left < 35 ||
    width >= 430 && height >= width && width - left - right >= 352 && width >= height * 0.66);
  const nativeFilter = duoRail && !!onOpenResultFilter;
  const [profileBack, setProfileBack] = useState<ProfileRailBack | null>(null);
  const t = useT();
  const [provenance, setProvenance] = useState(0);
  const homeItems: ScreenStackHeaderConfigProps["headerRightBarButtonItems"] = homeDrawerOpen ? [
    {
      type: "button",
      icon: { type: "sfSymbol", name: "xmark" },
      accessibilityLabel: t("closeLabel"),
      identifier: "tavue.drawer.close",
      visibilityPriority: "high",
      onPress: () => onCloseHomeMenu?.(),
    },
    homeDrawerCanGoBack ? {
      type: "button",
      icon: { type: "sfSymbol", name: "chevron.backward" },
      accessibilityLabel: t("backWord"),
      identifier: "tavue.drawer.back",
      visibilityPriority: "high",
      onPress: () => onHomeDrawerBack?.(),
    } : {
      type: "button",
      icon: { type: "sfSymbol", name: "gearshape" },
      accessibilityLabel: t("settingsTitle"),
      identifier: "tavue.drawer.settings",
      visibilityPriority: "high",
      onPress: () => onHomeMenuSettings?.(),
    },
  ] : [
    {
      type: "button",
      icon: { type: "sfSymbol", name: "line.3.horizontal" },
      accessibilityLabel: t("navigationMenu"),
      identifier: "tavue.home.menu",
      visibilityPriority: "high",
      disabled: hidden && !detail,
      onPress: () => onOpenHomeMenu?.(),
    },
  ];

  return (
    <Tabs.Host
      navStateRequest={{ selectedScreenKey: activeTab, baseProvenance: provenance }}
      tabBarHidden={hidden || homeDrawerOpen}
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
          title={t(tab.key !== "scan" || !scanState ? tab.label :
            scanState === "running" ? "scanWorking" : scanState === "ready" ? "scanReady" : "tabScan")}
          ios={{ icon: { type: "sfSymbol", name: tab.key !== "scan" || !scanState ? tab.icon :
            scanState === "running" ? "hourglass" : scanState === "ready" ? "checkmark.circle.fill" : "exclamationmark.circle" }, overrideScrollViewContentInsetAdjustmentBehavior: false }}
        >
          {(tab.key === activeTab || (tab.key === "scan" && !!scanSlot)) && (tab.key === "scan" ? (
            // Mounted native stack items stay active. UIKit chooses the top controller.
            <ScreenStack style={styles.stack}>
              <ScreenStackItem
                screenId="scan"
                activityState={2}
                headerConfig={onOpenHomeMenu ? {
                  // UIKit moves this toolbar action into the Duo's system
                  // controls column when appropriate; it isn't overlaid on a
                  // hard-coded right margin inside the React content.
                  title: "",
                  translucent: true,
                  backgroundColor: "transparent",
                  color: colors.text,
                  hideShadow: true,
                  headerRightBarButtonItems: homeItems,
                } : { hidden: true, title: t("tabScan") }}
              >
                <NativeStatusTop.Provider value={systemTop}><NativeTabContent>{scanSlot}</NativeTabContent></NativeStatusTop.Provider>
              </ScreenStackItem>
              {detail && (
                <ScreenStackItem
                  screenId="results"
                  activityState={2}
                  onDismissed={onDetailBack}
                  scrollEdgeEffects={{ top: "hidden", bottom: "automatic", left: "automatic", right: "automatic" }}
                  headerConfig={{
                    // EdgeGlass on Results owns the top material. Let it and the
                    // scrolling content extend under the native toolbar; its back
                    // button and safe-area layout remain owned by UIKit.
                    translucent: true,
                    backgroundColor: "transparent",
                    color: colors.text,
                    hideShadow: true,
                    backButtonDisplayMode: "minimal",
                    headerRightBarButtonItems: nativeFilter ? [{
                      type: "button",
                      icon: { type: "sfSymbol", name: "line.3.horizontal.decrease" },
                      accessibilityLabel: t("filterTitle"),
                      identifier: "tavue.results.filter.native",
                      visibilityPriority: "high",
                      onPress: () => onOpenResultFilter?.(),
                    }] : undefined,
                  }}
                >
                  <NativeResultFilter.Provider value={nativeFilter}>
                    <NativeTabContent>{detail}</NativeTabContent>
                  </NativeResultFilter.Provider>
                </ScreenStackItem>
              )}
              {detail && serverOrder && (
                <ScreenStackItem
                  screenId="server-order"
                  activityState={2}
                  onDismissed={onServerOrderBack}
                  statusBarStyle={scheme === "dark" ? "light" : "dark"}
                  headerConfig={{
                    title: "",
                    backgroundColor: colors.background,
                    color: colors.text,
                    backButtonDisplayMode: "minimal",
                    hideShadow: true,
                  }}
                >
                  <View style={[styles.stack, { backgroundColor: colors.background }]}>
                    <NativeTabContent>{serverOrder}</NativeTabContent>
                  </View>
                </ScreenStackItem>
              )}
            </ScreenStack>
          ) : tab.key === "profile" ? (
            <ScreenStack style={styles.stack}>
              <ScreenStackItem screenId="profile-root" activityState={2} headerConfig={duoRail && profileBack ? {
                title: "",
                translucent: true,
                backgroundColor: "transparent",
                color: colors.text,
                hideShadow: true,
                headerRightBarButtonItems: [{
                  type: "button",
                  icon: { type: "sfSymbol", name: "chevron.backward" },
                  accessibilityLabel: t("backWord"),
                  identifier: "tavue.profile.back",
                  visibilityPriority: "high",
                  disabled: profileBack.disabled,
                  onPress: profileBack.onPress,
                }],
              } : { hidden: true }}>
                <NativeProfileRail.Provider value={duoRail ? setProfileBack : null}>
                  <NativeStatusTop.Provider value={systemTop}>
                    <NativeTabContent>{children}</NativeTabContent>
                  </NativeStatusTop.Provider>
                </NativeProfileRail.Provider>
              </ScreenStackItem>
            </ScreenStack>
          ) : (
            // Like Scan, History provides its own full-width native stack.
            // Applying content insets around that stack excludes the Duo rail.
            <NativeStatusTop.Provider value={systemTop}>{children}</NativeStatusTop.Provider>
          ))}
        </Tabs.Screen>
      ))}
    </Tabs.Host>
  );
}


const styles = StyleSheet.create({
  stack: { flex: 1 },
});
