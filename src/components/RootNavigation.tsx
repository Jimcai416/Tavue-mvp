import React from "react";
import AdaptiveLayout from "./AdaptiveLayout";
import BottomTabBar, { type RootTab } from "./BottomTabBar";

export type RootNavigationProps = React.PropsWithChildren<{
  activeTab: RootTab;
  hidden: boolean;
  compact: boolean;
  detail?: React.ReactNode;
  onDetailBack: () => void;
  onSelect: (tab: RootTab) => void;
}>;

export default function RootNavigation({ activeTab, hidden, compact, onSelect, detail, children }: RootNavigationProps) {
  return <>
    <AdaptiveLayout navigation={hidden ? null : (
      <BottomTabBar activeTab={activeTab} compact={compact} onSelect={onSelect} />
    )}>
      {detail ?? children}
    </AdaptiveLayout>
  </>;
}
