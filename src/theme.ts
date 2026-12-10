import { Platform } from "react-native";

// Tavue design tokens — warm porcelain × lively food accents.
// The neutral canvas gives food photography room to carry the colour. Tomato
// coral is reserved for action, while citrus adds small moments of appetite.

export const colors = {
  background: "#F7F3EE",
  surface: "#FFFDFC",
  surfaceRaised: "#FFFFFF",
  line: "#E7DED7",
  lineStrong: "#D6C8BE",
  text: "#241D1B",
  muted: "#71645F",
  mutedSoft: "#A59994",
  accent: "#E4573F",
  accentSoft: "#FFF2EF",
  glassFrame: "rgba(255,255,255,0.18)",
  nativeGlassTint: "rgba(255,255,255,0.08)",
  nativeGlassTintStrong: "rgba(255,255,255,0.16)",
  stampFill: "rgba(255,255,255,0.62)",
  menuLocaleFill: "rgba(185, 81, 62, 0.06)",
  sheetButtonFill: "rgba(255,255,255,0.72)",
  controlGlass: "rgba(255,255,255,0.48)",
  activeGlass: "rgba(43,33,29,0.065)",
  rewardLine: "#F2D58B",
  paperMuted: "#654C41",
  paperAccent: "#844831",
  accentStrong: "#B83A29",
  primaryAction: "#B9513E",
  onAccent: "#FFFFFF",
  onAccentMuted: "rgba(255, 255, 255, 0.84)",
  accentMuted: "#E9A51A",
  accentWash: "#FFF0C7",
  sage: "#4F775A",
  sageWash: "#E8F1E7",
  danger: "#B73732",
  dangerWash: "#FCE8E4",
  paper: "#FFF8E8",
  ink: "#241D1B",
  paperLine: "#E6D7BD",
  imageShade: "rgba(62, 26, 20, 0.14)",
  overlay: "rgba(37, 25, 22, 0.48)",
  glass: "rgba(255, 255, 255, 0.48)",
  glassStrong: "rgba(255, 255, 255, 0.68)",
  glassEdge: "rgba(247, 243, 238, 0.44)",
  glassLine: "rgba(255, 255, 255, 0.82)",
};

export type ThemeColors = typeof colors;

export const darkColors: ThemeColors = {
  ...colors,
  background: "#171312",
  surface: "#231C1A",
  surfaceRaised: "#302522",
  line: "#4B3B35",
  lineStrong: "#70574E",
  text: "#F8EEE5",
  muted: "#CBBAB0",
  mutedSoft: "#A99388",
  accent: "#FF927B",
  accentStrong: "#FFB2A1",
  accentSoft: "#412A26",
  primaryAction: "#FF927B",
  onAccent: "#271812",
  onAccentMuted: "#41251D",
  accentMuted: "#FFD17A",
  accentWash: "#3B2B1E",
  sage: "#A9D2AE",
  sageWash: "#26382E",
  danger: "#FFAEA6",
  dangerWash: "#492A28",
  overlay: "rgba(0,0,0,0.63)",
  glass: "rgba(48,37,34,0.50)",
  glassStrong: "rgba(48,37,34,0.82)",
  glassEdge: "rgba(23,19,18,0.64)",
  glassLine: "rgba(203,167,150,0.26)",
  glassFrame: "rgba(48,37,34,0.32)",
  nativeGlassTint: "rgba(48,37,34,0.24)",
  nativeGlassTintStrong: "rgba(48,37,34,0.43)",
  stampFill: "#302522",
  menuLocaleFill: "#412A26",
  sheetButtonFill: "#302522",
  controlGlass: "rgba(48,37,34,0.80)",
  activeGlass: "rgba(255,182,159,0.18)",
  rewardLine: "#765332",
};

export const fonts = {
  display: "CormorantGaramond_600SemiBold",
  displayMedium: "CormorantGaramond_500Medium",
  body: "DMSans_400Regular",
  bodyMedium: "DMSans_500Medium",
  bodySemibold: "DMSans_600SemiBold",
  bodyBold: "DMSans_700Bold",
  // Native text is a deliberate fallback for scripts not covered by the Latin fonts.
  native: Platform.select({
    ios: "System",
    android: "sans-serif",
    default: "system-ui",
  }),
  mono: "DMSans_600SemiBold",
};

// The three top-level tabs share one title size and line box.
export const rootTabTitle = {
  fontFamily: fonts.display,
  fontSize: 28,
  lineHeight: 38,
} as const;

export const space = (n: number) => n * 4;

// Shared by the in-page and sidebar settings, rather than inherited from either parent.
export const settingsRhythm = { rowMinHeight: 49, rowGap: space(4), sectionGap: space(4) } as const;
export const settingsTitleStyle = { fontFamily: fonts.display, fontSize: 35, lineHeight: 40 } as const;

export const radius = {
  card: 18,
  sheet: 26,
  pill: 999,
  image: 14,
  button: 16,
};

export const shadow = {
  card: {
    shadowColor: "#50352F",
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  glass: {
    shadowColor: "#50352F",
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 3,
  },
};
