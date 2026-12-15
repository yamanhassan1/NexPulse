export type ThemeMode = "dark" | "light" | "system";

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

export const DARK_PALETTE: ThemePalette = {
  mode: "dark",
  bg: "#0B0F17",
  bgElevated: "#111723",
  surface: "#151C2B",
  surfaceSubtle: "#1C2436",
  border: "#232C3F",
  borderStrong: "#323E57",
  text: "#F3F6FC",
  textMuted: "#B0BACD",
  textSubtle: "#7A869F",
  accent: "#5B8CFF",
  accentMuted: "rgba(91, 140, 255, 0.14)",
  onAccent: "#FFFFFF",
  success: "#22C55E",
  warning: "#F59E0B",
  danger: "#EF4444",
  codeBg: "#0D121C",
  codeText: "#E2E8F0",
};

export const LIGHT_PALETTE: ThemePalette = {
  mode: "light",
  bg: "#F8FAFC",
  bgElevated: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceSubtle: "#F1F5F9",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  text: "#0F172A",
  textMuted: "#475569",
  textSubtle: "#64748B",
  accent: "#2563EB",
  accentMuted: "rgba(37, 99, 235, 0.10)",
  onAccent: "#FFFFFF",
  success: "#16A34A",
  warning: "#D97706",
  danger: "#DC2626",
  codeBg: "#F1F5F9",
  codeText: "#0F172A",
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
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
} as const;

export const TYPOGRAPHY = {
  titleLg: { fontSize: 24, fontWeight: "700" as const, letterSpacing: -0.4 },
  title: { fontSize: 20, fontWeight: "600" as const, letterSpacing: -0.3 },
  subtitle: { fontSize: 16, fontWeight: "600" as const },
  body: { fontSize: 14, fontWeight: "400" as const, lineHeight: 20 },
  bodyMedium: { fontSize: 14, fontWeight: "500" as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: "500" as const },
  micro: { fontSize: 11, fontWeight: "500" as const },
  mono: { fontFamily: "monospace", fontSize: 13, lineHeight: 20 },
} as const;

export const ICON_SIZES = {
  sm: 15,
  md: 18,
  lg: 22,
  xl: 28,
} as const;

export const DURATIONS = {
  fast: 140,
  normal: 220,
  slow: 320,
} as const;
