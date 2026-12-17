import { scheduleDirectUpdate } from "./src/lib/directUpdate";
import { updateLiveMenu } from "./src/lib/liveMenu";
import { drainQueuedScans, scanDiagnostics } from "./src/lib/api";
import { initLanguage, refreshSystemLanguage } from "./src/lib/i18n";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Platform,
  StatusBar,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { CormorantGaramond_500Medium } from "@expo-google-fonts/cormorant-garamond/500Medium";
import { CormorantGaramond_600SemiBold } from "@expo-google-fonts/cormorant-garamond/600SemiBold";
import { DMSans_400Regular } from "@expo-google-fonts/dm-sans/400Regular";
import { DMSans_500Medium } from "@expo-google-fonts/dm-sans/500Medium";
import { DMSans_600SemiBold } from "@expo-google-fonts/dm-sans/600SemiBold";
import { DMSans_700Bold } from "@expo-google-fonts/dm-sans/700Bold";
import { hasWebAccountReturn } from "./src/lib/accountAuth";
import ProfileScreen from "./src/screens/ProfileScreen";
import ScanScreen from "./src/screens/ScanScreen";
import ResultsScreen from "./src/screens/ResultsScreen";
import OrderHistoryScreen from "./src/screens/OrderHistoryScreen";
import { Screen, ScanResult } from "./src/types";
import { type ThemeColors } from "./src/theme";
import { AppearanceProvider, useAppearance, useThemeStyles, useColors } from "./src/appearance";
import { GeneratedDishPhotoProvider } from "./src/components/GeneratedDishPhoto";
import type { SavedScan } from "./src/lib/history";
import type { RootTab } from "./src/components/BottomTabBar";
import RootNavigation from "./src/components/RootNavigation";
import { ServerOrderView, type ServerOrder } from "./src/components/OrderCart";
import type { HomeDrawerAction } from "./src/components/homeDrawerAction";
import { track } from "./src/lib/analytics";
import { correctLaPetitFranceScan } from "./src/lib/laPetitFrance";
import { captureOperationalError, withMonitoring } from "./src/lib/monitoring";

const WEB_FONT_TIMEOUT_MS = 5_000;

function App() {
  useEffect(() => {
    void initLanguage();
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") { refreshSystemLanguage(); void drainQueuedScans(true); }
    });
    return () => sub.remove();
  }, []);
  const { scheme } = useAppearance();
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const [screen, setScreen] = useState<Screen>(() => hasWebAccountReturn() ? { name: "profile" } : { name: "scan" });
  const [serverOrder, setServerOrder] = useState<ServerOrder | null>(null);
  const closeServerOrder = React.useCallback(() => setServerOrder(null), []);
  const [historyDetailOpen, setHistoryDetailOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState<{saved: SavedScan; offer: boolean} | null>(null);
  const currentTab = useRef(screen.name);
  currentTab.current = screen.name;
  const [scanBusy, setScanBusy] = useState(false);
  const [homeMenuOpen, setHomeMenuOpen] = useState(false);
  useEffect(() => {
    if (screen.name === "scan" && !scanBusy && !running && !waiting && !homeMenuOpen && !serverOrder) {
      return scheduleDirectUpdate();
    }
  }, [screen.name, scanBusy, running, waiting, homeMenuOpen, serverOrder]);
  const [homeDrawerCanGoBack, setHomeDrawerCanGoBack] = useState(false);
  const [homeDrawerAction, setHomeDrawerAction] = useState<HomeDrawerAction | null>(null);
  const changeHomeDrawer = React.useCallback((open: boolean) => {
    setHomeDrawerAction(null);
    setHomeMenuOpen(open);
  }, []);
  const [tabBarCompact, setTabBarCompact] = useState(false);
  const latestResult = useRef<Extract<Screen, { name: "results" }> | null>(null);
  const [resultFilterRequest, setResultFilterRequest] = useState(0);
  const openResultFilter = React.useCallback(() => setResultFilterRequest(value => value + 1), []);
  const [webFontFallbackReady, setWebFontFallbackReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    CormorantGaramond_500Medium,
    CormorantGaramond_600SemiBold,
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
  });

  useEffect(() => {
    void track("app_opened");
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android" || screen.name === "scan") return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setScreen({ name: "scan" });
        return true;
      },
    );

    return () => subscription.remove();
  }, [screen.name]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;

    const currentState = window.history.state as { tavueScreen?: Screen["name"] } | null;
    if (!currentState?.tavueScreen) {
      window.history.replaceState(
        { ...(currentState ?? {}), tavueScreen: screen.name === "profile" ? "profile" : "scan" },
        "",
        window.location.href,
      );
    }

    const handlePopState = (event: PopStateEvent) => {
      const destination = (event.state as { tavueScreen?: Screen["name"] } | null)
        ?.tavueScreen;
      if (destination === "results" && latestResult.current) {
        setScreen(latestResult.current);
      } else if (destination === "orderHistory") {
        setScreen({ name: "orderHistory" });
      } else if (destination === "profile") {
        setScreen({ name: "profile" });
      } else {
        setScreen({ name: "scan" });
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const showResults = (result: ScanResult, savedScan?: SavedScan, offerFastScan = false) => {
    closeServerOrder();
    setHomeMenuOpen(false);
    const correctedResult = correctLaPetitFranceScan(result);
    const timing = scanDiagnostics.get(result);
    if (timing && correctedResult !== result) scanDiagnostics.set(correctedResult, timing);
    const next: Extract<Screen, { name: "results" }> = {
      name: "results", result: correctedResult, offerFastScan,
      savedScan: savedScan ? { id: savedScan.id, language: savedScan.language } : undefined,
    };
    latestResult.current = next;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.history.pushState({ tavueScreen: "results" }, "", window.location.href);
    }
    setScreen(next);
  };

  const showScan = () => {
    if (screen.name === "results" && screen.live) screen.live.cancel();
    if (waiting) {
      setWaiting(null);
      setHistoryDetailOpen(false);
      showResults(waiting.saved.result, waiting.saved, waiting.offer);
      return;
    }
    closeServerOrder();
    if (
      Platform.OS === "web" &&
      typeof window !== "undefined" &&
      (window.history.state as { tavueScreen?: string } | null)?.tavueScreen !== "scan"
    ) {
      window.history.back();
      return;
    }
    setScreen({ name: "scan" });
  };

  const showRootTab = (tab: RootTab) => {
    if (screen.name === tab) return;
    closeServerOrder();
    setHistoryDetailOpen(false);
    setHomeMenuOpen(false);
    setTabBarCompact(false);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.history.pushState({ tavueScreen: tab }, "", window.location.href);
    }
    currentTab.current = tab;
    if (tab === "scan" && waiting) return showScan();
    if (tab === "scan") setScreen({ name: "scan" });
    else if (tab === "orderHistory") setScreen({ name: "orderHistory" });
    else setScreen({ name: "profile" });
  };

  useEffect(() => {
    if (fontError) {
      captureOperationalError({ operation: "startup", errorCode: "font_load_failed" });
    }
  }, [fontError]);

  useEffect(() => {
    if (Platform.OS !== "web" || fontsLoaded || fontError) return;

    // A missing web font must never block the whole product. This is especially
    // important for subpath hosts where a bad asset base URL can otherwise leave
    // Android browsers on the launch spinner forever.
    const timeout = setTimeout(() => {
      setWebFontFallbackReady(true);
      captureOperationalError({ operation: "startup", errorCode: "font_load_timeout" });
    }, WEB_FONT_TIMEOUT_MS);

    return () => clearTimeout(timeout);
  }, [fontError, fontsLoaded]);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;

    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (viewport && !viewport.content.includes("viewport-fit=cover")) {
      viewport.content = `${viewport.content}, viewport-fit=cover`;
    }

    document.documentElement.style.backgroundColor = colors.background;
    document.body.style.backgroundColor = colors.background;
    document.documentElement.style.colorScheme = scheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors.background);
    document.documentElement.style.overscrollBehaviorY = "none";
    document.body.style.overscrollBehaviorY = "none";
  }, [colors.background, scheme]);

  useEffect(() => {
    if (historyDetailOpen || scanBusy) setTabBarCompact(false);
  }, [historyDetailOpen, scanBusy]);

  if (!fontsLoaded && !fontError && !webFontFallbackReady) {
    return (
      <View style={styles.fontLoading}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <View style={[styles.canvas, Platform.OS === "web" && styles.webCanvas]}>
        <View
          nativeID={Platform.OS === "web" ? "tavue-app-shell" : undefined}
          style={[styles.root, Platform.OS === "web" && styles.webRoot]}
        >
          <StatusBar
            barStyle={scheme === "dark" ? "light-content" : "dark-content"}
          />
          <RootNavigation
            activeTab={screen.name === "results" ? "scan" : screen.name}
            scanSlot={(screen.name === "scan" || screen.name === "results" || running || scanBusy) && (
                <ScanScreen
                  onLiveMenu={(result, language, cancel) => {
                    // Leave the scanner mounted underneath the native detail stack.
                    // Never steal focus from Profile or History or replace a saved menu.
                    setScreen(current => updateLiveMenu(current, result, language, cancel));
                  }}
                  onResult={(result, saved, offer) => {
                    if (saved && (currentTab.current === "orderHistory" || currentTab.current === "profile")) {
                      setWaiting({ saved, offer: !!offer });
                    } else showResults(result, saved, offer);
                  }}
                  onRunningChange={setRunning}
                  onBusyChange={setScanBusy}
                  onOpenHistory={() => showRootTab("orderHistory")}
                  drawerOpen={homeMenuOpen}
                  drawerAction={homeDrawerAction}
                  onDrawerCanGoBackChange={setHomeDrawerCanGoBack}
                  onDrawerChange={changeHomeDrawer}
                  onTabBarCompactChange={setTabBarCompact}
                />
              )}
            scanState={waiting ? "ready" : running ? "running" : scanBusy && screen.name !== "scan" ? "attention" : undefined}
            hidden={screen.name === "results" || historyDetailOpen || (scanBusy && screen.name === "scan" && (!running || Platform.OS !== "ios"))}
            compact={tabBarCompact}
            onSelect={showRootTab}
            onDetailBack={showScan}
            onOpenResultFilter={screen.name === "results" && screen.savedScan ? openResultFilter : undefined}
            onServerOrderBack={closeServerOrder}
            serverOrder={serverOrder && <ServerOrderView {...serverOrder} onBack={closeServerOrder} onClose={closeServerOrder} nativeBack />}
            homeDrawerOpen={homeMenuOpen}
            homeDrawerCanGoBack={homeDrawerCanGoBack}
            onHomeDrawerBack={() => setHomeDrawerAction({ kind: "back" })}
            onOpenHomeMenu={scanBusy ? undefined : () => changeHomeDrawer(true)}
            onCloseHomeMenu={() => setHomeDrawerAction({ kind: "close" })}
            onHomeMenuSettings={() => setHomeDrawerAction({ kind: "settings" })}
            detail={screen.name === "results" ? (
              <GeneratedDishPhotoProvider dishes={screen.result.dishes} job={screen.result.photo_job}>
                <ResultsScreen
                  live={screen.live}
                  result={screen.result}
                  savedScan={screen.savedScan}
                  filterRequest={resultFilterRequest}
                  offerFastScan={screen.offerFastScan}
                  onFastScanOfferConsumed={() => {
                    if (latestResult.current?.offerFastScan) latestResult.current = { ...latestResult.current, offerFastScan: false };
                    setScreen(current => current.name === "results" && current.offerFastScan ? { ...current, offerFastScan: false } : current);
                  }}
                  onPresentServer={Platform.OS === "ios" ? setServerOrder : undefined}
                  onBack={Platform.OS === "ios" ? undefined : showScan}
                />
              </GeneratedDishPhotoProvider>
            ) : undefined}
          >
          {screen.name === "orderHistory" && (
            <OrderHistoryScreen
              onBack={showScan}
              onDetailChange={setHistoryDetailOpen}
              onTabBarCompactChange={setTabBarCompact}
            />
          )}

          {screen.name === "profile" && <ProfileScreen onTabBarCompactChange={setTabBarCompact} />}

          </RootNavigation>
        </View>
      </View>
    </SafeAreaProvider>
  );
}

function ThemedApp() {
  return <AppearanceProvider><App /></AppearanceProvider>;
}

export default withMonitoring(ThemedApp);

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    overflow: "hidden",
    flex: 1,
    width: "100%",
    backgroundColor: colors.background,
  },
  canvas: {
    flex: 1,
    backgroundColor: colors.background,
  },
  webCanvas: {
    width: "100%",
    backgroundColor: colors.background,
    alignItems: "center",
  },
  webRoot: {
    maxWidth: 1280,
    shadowColor: "#50352F",
    shadowOpacity: 0.12,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 0 },
  },
  fontLoading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
});
