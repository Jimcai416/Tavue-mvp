import { Alert, AppState, Linking, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getUiLanguage } from "./i18n";
import { downloadPage, newerRelease, type Installed } from "./directRelease";

const lastPrompt = "tavue.direct.lastPrompt";
const day = 86400000;
let nextCheck = 0;

const copy: Record<string, string[]> = {
  English: ["Update available", "Later", "View download"],
  "Chinese (Simplified)": ["发现新版本", "稍后", "前往官网下载"],
  "Chinese (Traditional)": ["有新版本", "稍後", "前往官網下載"],
  French: ["Mise à jour disponible", "Plus tard", "Voir le téléchargement"],
  Italian: ["Aggiornamento disponibile", "Più tardi", "Vai al download"],
  Spanish: ["Actualización disponible", "Más tarde", "Ver descarga"],
  Japanese: ["アップデートがあります", "後で", "ダウンロードページへ"],
  Korean: ["업데이트가 있습니다", "나중에", "다운로드 페이지 열기"],
  Thai: ["มีเวอร์ชันใหม่", "ภายหลัง", "ไปที่หน้าดาวน์โหลด"],
};

// Only the direct APK checks for updates. A slow or unavailable host never blocks scanning.
export function scheduleDirectUpdate() {
  if (Platform.OS !== "android" || process.env.EXPO_PUBLIC_TAVUE_DIRECT_APK !== "1") return;
  let cancelled = false;
  const controller = new AbortController();
  const check = async () => {
    if (Date.now() < nextCheck || AppState.currentState !== "active") return;
    const native = requireOptionalNativeModule<{ installed(): Promise<Installed> }>("TavueDistribution");
    if (!native) return;
    const last = Number(await AsyncStorage.getItem(lastPrompt));
    if (cancelled || (last <= Date.now() && Date.now() - last < day)) return;
    const installed = await native.installed();
    if (cancelled) return;
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(downloadPage + "/latest.json", { signal: controller.signal });
      if (!response.ok) return;
      const version = newerRelease(await response.json(), installed);
      if (cancelled || AppState.currentState !== "active") return;
      nextCheck = Date.now() + day;
      if (!version) return;
      const [title, later, open] = copy[getUiLanguage()] ?? copy.English;
      Alert.alert(title, "Tavue " + version, [
        { text: later, style: "cancel" },
        { text: open, onPress: () => { void Linking.openURL(downloadPage).catch(() => {}); } },
      ], { cancelable: true });
      await AsyncStorage.setItem(lastPrompt, String(Date.now()));
    } finally {
      clearTimeout(timeout);
    }
  };
  const schedule = () => setTimeout(() => { void check().catch(() => {}); }, 6500);
  let timer = schedule();
  const sub = AppState.addEventListener("change", state => {
    clearTimeout(timer);
    if (state === "active") timer = schedule();
  });
  return () => {
    cancelled = true;
    clearTimeout(timer);
    controller.abort();
    sub.remove();
  };
}
