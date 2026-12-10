import { createContext } from "react";

// The root safe-area excludes the navigation bar managed inside the native tab.
export const NativeResultFilter = createContext(false);

export const NativeStatusTop = createContext<number | null>(null);

export type ProfileRailBack = { onPress: () => void; disabled: boolean };
export const NativeProfileRail = createContext<((back: ProfileRailBack | null) => void) | null>(null);
