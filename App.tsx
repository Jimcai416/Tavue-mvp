import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import ScanScreen from "./src/screens/ScanScreen";
import ResultsScreen from "./src/screens/ResultsScreen";
import OrderHistoryScreen from "./src/screens/OrderHistoryScreen";
import { Screen, ScanResult } from "./src/types";
import { type ThemeColors } from "./src/theme";
import { AppearanceProvider, useAppearance, useThemeStyles, useColors } from "./src/appearance";
import { GeneratedDishPhotoProvider } from "./src/components/GeneratedDishPhoto";
import type { RootTab } from "./src/components/BottomTabBar";
import RootNavigation from "./src/components/RootNavigation";
import { track } from "./src/lib/analytics";
import { correctLaPetitFranceScan } from "./src/lib/laPetitFrance";
import { captureOperationalError, withMonitoring } from "./src/lib/monitoring";

const WEB_FONT_TIMEOUT_MS = 5_000;

function App() {
  const { scheme } = useAppearance();
  const styles = useThemeStyles(createStyles);
  const colors = useColors();
  const [screen, setScreen] = useState<Screen>({ name: "scan" });
  const [historyDetailOpen, setHistoryDetailOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [tabBarCompact, setTabBarCompact] = useState(false);
  const latestResult = useRef<ScanResult | null>(null);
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
        { ...(currentState ?? {}), tavueScreen: "scan" },
        "",
        window.location.href,
      );
    }

    const handlePopState = (event: PopStateEvent) => {
      const destination = (event.state as { tavueScreen?: Screen["name"] } | null)
        ?.tavueScreen;
      if (destination === "results" && latestResult.current) {
        setScreen({ name: "results", result: latestResult.current });
      } else if (destination === "orderHistory") {
        setScreen({ name: "orderHistory" });
      } else {
        setScreen({ name: "scan" });
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const showResults = (result: ScanResult) => {
    const correctedResult = correctLaPetitFranceScan(result);
    latestResult.current = correctedResult;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.history.pushState({ tavueScreen: "results" }, "", window.location.href);
    }
    setScreen({ name: "results", result: correctedResult });
  };

  const showScan = () => {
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
    setHistoryDetailOpen(false);
    setTabBarCompact(false);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.history.pushState({ tavueScreen: tab }, "", window.location.href);
    }
    if (tab === "scan") setScreen({ name: "scan" });
    if (tab === "orderHistory") setScreen({ name: "orderHistory" });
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
            hidden={screen.name === "results" || historyDetailOpen || scanBusy}
            compact={tabBarCompact}
            onSelect={showRootTab}
            onDetailBack={showScan}
            detail={screen.name === "results" ? (
              <GeneratedDishPhotoProvider dishes={screen.result.dishes} job={screen.result.photo_job}>
                <ResultsScreen
                  result={screen.result}
                  onBack={Platform.OS === "ios" ? undefined : showScan}
                />
              </GeneratedDishPhotoProvider>
            ) : undefined}
          >
          {(screen.name === "scan" || screen.name === "results") && (
            <ScanScreen
              onResult={showResults}
              onBusyChange={setScanBusy}
              onTabBarCompactChange={setTabBarCompact}
            />
          )}

          {screen.name === "orderHistory" && (
            <OrderHistoryScreen
              onBack={showScan}
              onDetailChange={setHistoryDetailOpen}
              onTabBarCompactChange={setTabBarCompact}
            />
          )}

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
