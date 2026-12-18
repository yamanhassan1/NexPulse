export type ThemeMode = "dark" | "light" | "system";

// Typography mirrors frontend/index.html: Inter for the interface and
// JetBrains Mono for code, the editor and the terminal. The font files are
// loaded once in App.tsx; these names are the loaded family identifiers.
export const FONTS = {
  sans: {
    regular: "Inter_400Regular",
    medium: "Inter_500Medium",
    semibold: "Inter_600SemiBold",
    bold: "Inter_700Bold",
  },
  mono: {
    regular: "JetBrainsMono_400Regular",
    medium: "JetBrainsMono_500Medium",
  },
} as const;

export interface ThemePalette {
  mode: "dark" | "light";
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentMuted: string;
  onAccent: string;
  success: string;
  warning: string;
  danger: string;
  codeBg: string;
  codeText: string;
}

// Projections of the web's default dark (One Dark Pro) and light (GitHub
// Light) themes. The live palette always comes from ThemeContext; these are
// fallbacks for consumers outside the provider.
export const DARK_PALETTE: ThemePalette = {
  mode: "dark",
  bg: "#282c34",
  bgElevated: "#2c313a",
  surface: "#2c313a",
  surfaceSubtle: "#21252b",
  border: "#3b4048",
  borderStrong: "#3b4048",
  text: "#abb2bf",
  textMuted: "#adb3be",
  textSubtle: "#5c6370",
  accent: "#61afef",
  accentMuted: "rgba(97, 175, 239, 0.16)",
  onAccent: "#0b0d12",
  success: "#22C55E",
  warning: "#F59E0B",
  danger: "#EF4444",
  codeBg: "#282c34",
  codeText: "#abb2bf",
};

export const LIGHT_PALETTE: ThemePalette = {
  mode: "light",
  bg: "#ffffff",
  bgElevated: "#f6f8fa",
  surface: "#f6f8fa",
  surfaceSubtle: "#f6f8fa",
  border: "#d0d7de",
  borderStrong: "#d0d7de",
  text: "#24292f",
  textMuted: "#57606a",
  textSubtle: "#6e7781",
  accent: "#0969da",
  accentMuted: "rgba(9, 105, 218, 0.1)",
  onAccent: "#ffffff",
  success: "#16A34A",
  warning: "#D97706",
  danger: "#DC2626",
  codeBg: "#ffffff",
  codeText: "#24292f",
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADIUS = {
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
} as const;

// Web hierarchy: 28px semibold page titles, 14px body, 13px field labels,
// 12px meta, JetBrains Mono for code. Letter spacing is tightened on display
// text exactly as the web's `tracking-tight` classes are.
export const TYPOGRAPHY = {
  brand: { fontFamily: FONTS.sans.semibold, fontSize: 17, letterSpacing: -0.4 },
  titleLg: { fontFamily: FONTS.sans.semibold, fontSize: 28, letterSpacing: -0.7 },
  title: { fontFamily: FONTS.sans.semibold, fontSize: 20, letterSpacing: -0.3 },
  subtitle: { fontFamily: FONTS.sans.semibold, fontSize: 16, letterSpacing: -0.2 },
  body: { fontFamily: FONTS.sans.regular, fontSize: 14, lineHeight: 21 },
  bodyMedium: { fontFamily: FONTS.sans.medium, fontSize: 14, lineHeight: 21 },
  bodySemibold: { fontFamily: FONTS.sans.semibold, fontSize: 14, lineHeight: 21 },
  caption: { fontFamily: FONTS.sans.medium, fontSize: 12, lineHeight: 16 },
  micro: { fontFamily: FONTS.sans.medium, fontSize: 11, lineHeight: 15 },
  mono: { fontFamily: FONTS.mono.regular, fontSize: 13, lineHeight: 20 },
  monoMedium: { fontFamily: FONTS.mono.medium, fontSize: 13, lineHeight: 20 },
} as const;

export const ICON_SIZES = {
  sm: 15,
  md: 18,
  lg: 22,
  xl: 28,
} as const;

/** Minimum accessible touch target (Android/Material guidance: 48dp). */
export const TOUCH_TARGET = 44;

export const DURATIONS = {
  fast: 140,
  normal: 220,
  slow: 320,
} as const;
