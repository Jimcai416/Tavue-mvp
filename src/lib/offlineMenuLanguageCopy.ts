const en = {
  downloadedShort: "Downloaded", notDownloadedShort: "Not downloaded",
  title: "Offline languages", intro: "Download a language pair to translate already-scanned menus on this iPhone. Scanning a new menu still needs internet.",
  from: "Saved menu language", to: "Translate to", download: "Download languages", supported: "Ready to download",
  installed: "Downloaded and ready", unsupported: "Not supported offline", unavailable: "Offline translation unavailable on this iPhone",
  checking: "Checking availability…", downloading: "Waiting for iPhone download…", incomplete: "Download not completed. You can try again.",
  missing_languages: "Language pack not downloaded", timed_out: "On-device translation took too long", engine_failure: "On-device translation unavailable for this menu",
  offlinePrompt: "Download this language pair to translate the saved menu on this iPhone.", online: "Translate online",
};
const zh: typeof en = {
  downloadedShort: "已下载", notDownloadedShort: "未下载",
  title: "离线语言", intro: "下载语言组合后，可在这台 iPhone 上离线翻译已扫描的菜单。扫描新菜单仍需联网。",
  from: "已保存的菜单语言", to: "翻译为", download: "下载语言", supported: "可下载",
  installed: "已下载，可离线使用", unsupported: "不支持离线翻译", unavailable: "这台 iPhone 暂不可使用离线翻译",
  checking: "正在检查…", downloading: "正在等待 iPhone 下载…", incomplete: "下载未完成，可以重试。",
  missing_languages: "尚未下载语言包", timed_out: "本机翻译用时过长", engine_failure: "这份菜单暂无法在本机翻译",
  offlinePrompt: "下载这个语言组合，即可在本机翻译这份已扫描的菜单。", online: "在线翻译",
};
const hk: typeof en = {
  downloadedShort: "已下載", notDownloadedShort: "未下載",
  title: "離線語言", intro: "下載語言組合後，可在這台 iPhone 上離線翻譯已掃描的餐牌。掃描新餐牌仍需連線。",
  from: "已儲存的餐牌語言", to: "翻譯為", download: "下載語言", supported: "可下載",
  installed: "已下載，可離線使用", unsupported: "不支援離線翻譯", unavailable: "這台 iPhone 暫不可使用離線翻譯",
  checking: "正在檢查…", downloading: "正在等待 iPhone 下載…", incomplete: "下載未完成，可以重試。",
  missing_languages: "尚未下載語言包", timed_out: "本機翻譯用時過長", engine_failure: "這份餐牌暫無法在本機翻譯",
  offlinePrompt: "下載這個語言組合，即可在本機翻譯這份已掃描的餐牌。", online: "線上翻譯",
};
export function offlineMenuLanguageCopy(uiLanguage: string) {
  return uiLanguage === "Chinese (Simplified)" ? zh : uiLanguage === "Chinese (Traditional)" ? hk : en;
}
