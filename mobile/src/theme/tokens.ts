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
  bgFloating: string;
  surface: string;
  surfaceSubtle: string;
  surfacePressed: string;
  border: string;
  borderSubtle: string;
  borderStrong: string;
  separator: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  textDisabled: string;
  accent: string;
  accentMuted: string;
  accentSoft: string;
  accentHover: string;
  selection: string;
  onAccent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  codeBg: string;
  codeText: string;
  terminalBg: string;
  terminalSurface: string;
  terminalBorder: string;
  terminalText: string;
  terminalMuted: string;
  overlay: string;
}

// Projections of the web's default dark (One Dark Pro) and light (GitHub
// Light) themes. The live palette always comes from ThemeContext; these are
// fallbacks for consumers outside the provider.
export const DARK_PALETTE: ThemePalette = {
  mode: "dark",
  bg: "#282c34",
  bgElevated: "#2c313a",
  bgFloating: "#323842",
  surface: "#2c313a",
  surfaceSubtle: "#21252b",
  surfacePressed: "#353b45",
  border: "#3b4048",
  borderSubtle: "rgba(171, 178, 191, 0.12)",
  borderStrong: "#4b525d",
  separator: "rgba(171, 178, 191, 0.10)",
  text: "#abb2bf",
  textMuted: "#adb3be",
  textSubtle: "#6a7280",
  textDisabled: "rgba(171, 178, 191, 0.38)",
  accent: "#61afef",
  accentMuted: "rgba(97, 175, 239, 0.16)",
  accentSoft: "rgba(97, 175, 239, 0.08)",
  accentHover: "#4d9fe3",
  selection: "#3e4451",
  onAccent: "#0b0d12",
  success: "#22C55E",
  warning: "#F59E0B",
  danger: "#EF4444",
  info: "#38BDF8",
  codeBg: "#282c34",
  codeText: "#abb2bf",
  terminalBg: "#181a1f",
  terminalSurface: "#21252b",
  terminalBorder: "#2f343d",
  terminalText: "#e6edf3",
  terminalMuted: "#7d8590",
  overlay: "rgba(0, 0, 0, 0.58)",
};

export const LIGHT_PALETTE: ThemePalette = {
  mode: "light",
  bg: "#ffffff",
  bgElevated: "#f6f8fa",
  bgFloating: "#ffffff",
  surface: "#f6f8fa",
  surfaceSubtle: "#f0f3f6",
  surfacePressed: "#e8ecef",
  border: "#d0d7de",
  borderSubtle: "rgba(36, 41, 47, 0.09)",
  borderStrong: "#afb8c1",
  separator: "rgba(36, 41, 47, 0.08)",
  text: "#24292f",
  textMuted: "#57606a",
  textSubtle: "#6e7781",
  textDisabled: "rgba(36, 41, 47, 0.38)",
  accent: "#0969da",
  accentMuted: "rgba(9, 105, 218, 0.10)",
  accentSoft: "rgba(9, 105, 218, 0.05)",
  accentHover: "#0550ae",
  selection: "#ddf4ff",
  onAccent: "#ffffff",
  success: "#16A34A",
  warning: "#D97706",
  danger: "#DC2626",
  info: "#0284C7",
  codeBg: "#ffffff",
  codeText: "#24292f",
  terminalBg: "#161b22",
  terminalSurface: "#1f242c",
  terminalBorder: "#30363d",
  terminalText: "#e6edf3",
  terminalMuted: "#8b949e",
  overlay: "rgba(15, 23, 42, 0.42)",
};

export const SPACING = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADIUS = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 10,
  xl: 14,
  sheet: 18,
  full: 9999,
} as const;

// Refined developer IDE hierarchy: tight display headings, calm 14px body,
// crisp 12-13px supporting text, tabular metadata, and JetBrains Mono for code.
export const TYPOGRAPHY = {
  brand: { fontFamily: FONTS.sans.semibold, fontSize: 17, letterSpacing: -0.4 },
  titleLg: { fontFamily: FONTS.sans.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.6 },
  title: { fontFamily: FONTS.sans.semibold, fontSize: 21, lineHeight: 27, letterSpacing: -0.4 },
  titleSm: { fontFamily: FONTS.sans.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.3 },
  subtitle: { fontFamily: FONTS.sans.semibold, fontSize: 15, lineHeight: 21, letterSpacing: -0.2 },
  section: { fontFamily: FONTS.sans.semibold, fontSize: 11, lineHeight: 15, letterSpacing: 0.7 },
  body: { fontFamily: FONTS.sans.regular, fontSize: 14, lineHeight: 20 },
  bodyMedium: { fontFamily: FONTS.sans.medium, fontSize: 14, lineHeight: 20 },
  bodySemibold: { fontFamily: FONTS.sans.semibold, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: FONTS.sans.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: FONTS.sans.medium, fontSize: 12, lineHeight: 16 },
  micro: { fontFamily: FONTS.sans.medium, fontSize: 11, lineHeight: 15 },
  mono: { fontFamily: FONTS.mono.regular, fontSize: 13, lineHeight: 20 },
  monoMedium: { fontFamily: FONTS.mono.medium, fontSize: 13, lineHeight: 20 },
  monoSm: { fontFamily: FONTS.mono.regular, fontSize: 12, lineHeight: 18 },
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
