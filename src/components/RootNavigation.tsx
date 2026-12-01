import React from "react";
import AdaptiveLayout from "./AdaptiveLayout";
import BottomTabBar, { type RootTab } from "./BottomTabBar";
import { AmbientBackdrop } from "./GlassSurface";

export type RootNavigationProps = React.PropsWithChildren<{
  activeTab: RootTab;
  hidden: boolean;
  compact: boolean;
  onSelect: (tab: RootTab) => void;
}>;

export default function RootNavigation({ activeTab, hidden, compact, onSelect, children }: RootNavigationProps) {
  return <>
    <AmbientBackdrop />
    <AdaptiveLayout navigation={hidden ? null : (
      <BottomTabBar activeTab={activeTab} compact={compact} onSelect={onSelect} />
    )}>
      {children}
    </AdaptiveLayout>
  </>;
}
