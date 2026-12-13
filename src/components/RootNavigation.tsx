import React from "react";
import AdaptiveLayout from "./AdaptiveLayout";
import BottomTabBar, { type RootTab } from "./BottomTabBar";

export type RootNavigationProps = React.PropsWithChildren<{
  scanSlot?: React.ReactNode;
  scanState?: "ready" | "running" | "attention";
  activeTab: RootTab;
  hidden: boolean;
  compact: boolean;
  detail?: React.ReactNode;
  onDetailBack: () => void;
  onOpenResultFilter?: () => void;
  serverOrder?: React.ReactNode;
  onServerOrderBack?: () => void;
  homeDrawerOpen?: boolean;
  homeDrawerCanGoBack?: boolean;
  onHomeDrawerBack?: () => void;
  onOpenHomeMenu?: () => void;
  onCloseHomeMenu?: () => void;
  onHomeMenuSettings?: () => void;
  onSelect: (tab: RootTab) => void;
}>;

export default function RootNavigation({ activeTab, hidden, compact, onSelect, detail, scanSlot, children }: RootNavigationProps) {
  return <>
    <AdaptiveLayout navigation={hidden ? null : (
      <BottomTabBar activeTab={activeTab} compact={compact} onSelect={onSelect} />
    )}>
      {detail ?? (activeTab === "scan" ? scanSlot : children)}
    </AdaptiveLayout>
  </>;
}
