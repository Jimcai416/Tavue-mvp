import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Appearance, Platform, useColorScheme } from "react-native";
import { colors, darkColors, type ThemeColors } from "./theme";

export const appearanceModes = ["system", "light", "dark"] as const;
export type AppearanceMode = typeof appearanceModes[number];
const STORAGE_KEY = "tavue.appearance";

export function resolveAppearance(mode: AppearanceMode, system: string | null | undefined): "light" | "dark" {
  return mode === "system" ? (system === "dark" ? "dark" : "light") : mode;
}

export function parseAppearance(value: string | null): AppearanceMode {
  return value === "dark" || value === "light" ? value : "system";
}

const AppearanceContext = createContext<{
  mode: AppearanceMode;
  scheme: "light" | "dark";
  colors: ThemeColors;
  setMode: (mode: AppearanceMode) => void;
}>({ mode: "system", scheme: "light", colors, setMode: () => {} });

export function AppearanceProvider({ children }: React.PropsWithChildren) {
  const system = useColorScheme();
  const [mode, updateMode] = useState<AppearanceMode>("system");
  const localSelection = useRef(false);
  const writes = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (active && !localSelection.current) updateMode(parseAppearance(saved));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") {
      Appearance.setColorScheme(mode === "system" ? "unspecified" : mode);
    }
  }, [mode]);

  const setMode = useCallback((next: AppearanceMode) => {
    localSelection.current = true;
    updateMode(next);
    writes.current = writes.current.then(() => AsyncStorage.setItem(STORAGE_KEY, next)).catch(() => {});
  }, []);
  const scheme = resolveAppearance(mode, system);
  const value = useMemo(() => ({
    mode, scheme, colors: scheme === "dark" ? darkColors : colors, setMode,
  }), [mode, scheme, setMode]);

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  return useContext(AppearanceContext);
}

export function useColors() {
  return useAppearance().colors;
}

export function useThemeStyles<T>(factory: (palette: ThemeColors) => T): T {
  const palette = useColors();
  return useMemo(() => factory(palette), [factory, palette]);
}
