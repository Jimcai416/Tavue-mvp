// Resolve a preferred UI locale without consulting the menu translation target.
const names: Record<string, string> = {
  en: "English", fr: "French", it: "Italian", es: "Spanish",
  ja: "Japanese", ko: "Korean", th: "Thai",
};

export function resolveUiLanguage(tags: readonly string[]): string {
  for (const tag of tags) {
    const parts = tag.toLowerCase().replace(/_/g, "-").split("-u-")[0].split("-");
    const language = parts[0];
    if (language === "zh" || language === "yue") {
      const traditional = parts.includes("hant") || (!parts.includes("hans") &&
        (language === "yue" || parts.some(region => ["tw", "mo", "hk"].includes(region))));
      return traditional ? "Chinese (Traditional)" : "Chinese (Simplified)";
    }
    if (Object.prototype.hasOwnProperty.call(names, language)) return names[language];
  }
  return "English";
}
