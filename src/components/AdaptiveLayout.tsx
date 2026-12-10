import React, { createContext, useContext, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const LayoutContext = createContext({
  wide: false,
  expanded: false,
  sideNavigation: false,
  bottomNavOverlay: false,
  short: false,
  contentWidth: 390,
});
export const useAdaptiveLayout = () => useContext(LayoutContext);

// Measure the app window, including Web split windows, rather than a device model.
export default function AdaptiveLayout({
  children,
  navigation,
}: React.PropsWithChildren<{ navigation: React.ReactNode }>) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({
    width: window.width,
    height: window.height,
  });
  const width = size.width - insets.left - insets.right;
  const wide = width >= 700;
  const split = width >= 352 && size.width >= 430 && size.width >= size.height * 0.66;
  const expanded = wide || split;
  const sideNavigation = Boolean(navigation) && expanded;
  const rail = sideNavigation ? SIDE_NAVIGATION_WIDTH : 0;
  return (
    <View
      style={{ flex: 1 }}
      onLayout={({ nativeEvent: { layout } }) => {
        setSize((current) =>
          current.width === layout.width && current.height === layout.height
            ? current
            : { width: layout.width, height: layout.height },
        );
      }}
    >
      <LayoutContext.Provider
        value={{
          wide,
          expanded,
          sideNavigation,
          bottomNavOverlay: Boolean(navigation) && !sideNavigation,
          short: size.height - insets.top - insets.bottom < 600,
          contentWidth: width - rail,
        }}
      >
        <View
          style={{
            flex: 1,
            paddingLeft: insets.left,
            paddingRight: insets.right + rail,
          }}
        >
          {children}
        </View>
        {navigation}
      </LayoutContext.Provider>
    </View>
  );
}

export const SIDE_NAVIGATION_GAP = 8;
export const SIDE_NAVIGATION_WIDTH = 48 + SIDE_NAVIGATION_GAP * 2;
