import AsyncStorage from "@react-native-async-storage/async-storage";

const HINT_DISMISSED_KEY = "tavue.homeDietaryHint.dismissed.v1";

type HomeDietaryCopy = {
  unset: string;
  configured: string;
  hint: string;
};

const copy: Record<string, HomeDietaryCopy> = {
  English: { unset: "Not set", configured: "Set", hint: "Any foods you avoid? Set preferences first, or scan now." },
  "Chinese (Simplified)": { unset: "未设置", configured: "已设置", hint: "有忌口？可以先设置，也可以直接扫码。" },
  "Chinese (Traditional)": { unset: "未設定", configured: "已設定", hint: "有忌口？可以先設定，也可以直接掃描。" },
  French: { unset: "Non définies", configured: "Définies", hint: "Des aliments à éviter ? Réglez vos préférences ou scannez le menu." },
  Italian: { unset: "Non impostate", configured: "Impostate", hint: "Eviti certi alimenti? Imposta le preferenze o scansiona il menu." },
  Spanish: { unset: "Sin configurar", configured: "Configuradas", hint: "¿Evitas algún alimento? Configura tus preferencias o escanea el menú." },
  Japanese: { unset: "未設定", configured: "設定済み", hint: "避けたい食材はありますか？設定せずにスキャンすることもできます。" },
  Korean: { unset: "설정 안 함", configured: "설정됨", hint: "피하는 음식이 있나요? 식단을 설정하거나 바로 스캔할 수 있어요." },
  Thai: { unset: "ยังไม่ได้ตั้งค่า", configured: "ตั้งค่าแล้ว", hint: "มีอาหารที่เลี่ยงไหม ตั้งค่าก่อนหรือสแกนเมนูได้เลย" },
};

export function homeDietaryCopy(language: string): HomeDietaryCopy {
  return copy[language] ?? copy.English;
}

export async function wasHomeDietaryHintDismissed(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(HINT_DISMISSED_KEY)) === "1";
  } catch {
    // Do not present a first-use treatment if we cannot confirm its state.
    return true;
  }
}

export function dismissHomeDietaryHint(): void {
  void AsyncStorage.setItem(HINT_DISMISSED_KEY, "1").catch(() => {});
}
