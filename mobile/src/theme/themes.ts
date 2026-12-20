// Mobile mirror of frontend/src/themes/themes.js.
//
// The web theme registry is the single source of truth for NexPulse colours.
// Every built-in theme is reproduced here field-for-field and then projected
// onto the native `ThemePalette` shape, so the mobile app uses the same
// palettes as the web app instead of an unrelated approximate palette.
//
// Keep this file in sync with the web registry: if a theme is added or a
// colour changes on web, mirror it here.

import type { ThemePalette } from "./tokens";

export type ThemeType = "dark" | "light";

export interface ThemeSyntax {
  keyword: string;
  string: string;
  number: string;
  fn: string;
  constant: string;
  klass: string;
  operator: string;
  comment: string;
  property: string;
  tag: string;
  attr: string;
  punct: string;
}

export interface WebThemeDefinition {
  id: string;
  name: string;
  description: string;
  type: ThemeType;
  categories: string[];
  bg: string;
  sidebar: string;
  panel: string;
  border: string;
  fg: string;
  muted: string;
  dim: string;
  accent: string;
  selection: string;
  activeLine: string;
  syntax: ThemeSyntax;
}

export interface MobileTheme {
  id: string;
  name: string;
  description: string;
  type: ThemeType;
  categories: string[];
  palette: ThemePalette;
  syntax: ThemeSyntax;
  /** Raw web fields kept for editor-specific slots (gutter, active line). */
  editor: {
    bg: string;
    sidebar: string;
    panel: string;
    fg: string;
    selection: string;
    activeLine: string;
    lineNumber: string;
  };
}

export const THEME_CATEGORIES = ["dark", "light", "minimal", "colorful", "classic", "premium"] as const;

export const BUILT_IN_THEMES: WebThemeDefinition[] = [
  {
    id: "one-dark",
    name: "One Dark Pro",
    description: "Atom's classic: warm graphite with a calm blue accent.",
    type: "dark",
    categories: ["dark", "classic", "premium"],
    bg: "#282c34",
    sidebar: "#21252b",
    panel: "#2c313a",
    border: "#3b4048",
    fg: "#abb2bf",
    muted: "#adb3be",
    dim: "#5c6370",
    accent: "#61afef",
    selection: "#3e4451",
    activeLine: "#2c313c",
    syntax: {
      keyword: "#c678dd",
      string: "#98c379",
      number: "#d19a66",
      fn: "#61afef",
      constant: "#d19a66",
      klass: "#e5c07b",
      operator: "#56b6c2",
      comment: "#5c6370",
      property: "#e06c75",
      tag: "#e06c75",
      attr: "#d19a66",
      punct: "#abb2bf",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    description: "High-contrast purple and pink on a deep violet background.",
    type: "dark",
    categories: ["dark", "colorful", "premium"],
    bg: "#282a36",
    sidebar: "#21222c",
    panel: "#2b2d3a",
    border: "#44475a",
    fg: "#f8f8f2",
    muted: "#a6a9c0",
    dim: "#6272a4",
    accent: "#bd93f9",
    selection: "#44475a",
    activeLine: "#2f3241",
    syntax: {
      keyword: "#ff79c6",
      string: "#f1fa8c",
      number: "#bd93f9",
      fn: "#50fa7b",
      constant: "#bd93f9",
      klass: "#8be9fd",
      operator: "#ff79c6",
      comment: "#6272a4",
      property: "#f8f8f2",
      tag: "#ff79c6",
      attr: "#50fa7b",
      punct: "#f8f8f2",
    },
  },
  {
    id: "github-dark-dimmed",
    name: "GitHub Dark Dimmed",
    description: "GitHub's softer dark theme - low glare, clear structure.",
    type: "dark",
    categories: ["dark", "minimal"],
    bg: "#22272e",
    sidebar: "#1c2128",
    panel: "#2d333b",
    border: "#444c56",
    fg: "#adbac7",
    muted: "#909dab",
    dim: "#768390",
    accent: "#539bf5",
    selection: "#3d444d",
    activeLine: "#2d333b",
    syntax: {
      keyword: "#f47067",
      string: "#96d0ff",
      number: "#6cb6ff",
      fn: "#dcbdfb",
      constant: "#6cb6ff",
      klass: "#f69d50",
      operator: "#768390",
      comment: "#768390",
      property: "#6cb6ff",
      tag: "#8ddb8c",
      attr: "#6cb6ff",
      punct: "#adbac7",
    },
  },
  {
    id: "tokyo-night-storm",
    name: "Tokyo Night Storm",
    description: "Neon city blues with a soft indigo base.",
    type: "dark",
    categories: ["dark", "colorful", "premium"],
    bg: "#24283b",
    sidebar: "#1f2335",
    panel: "#2a2f45",
    border: "#3b4261",
    fg: "#c0caf5",
    muted: "#9aa5ce",
    dim: "#565f89",
    accent: "#7aa2f7",
    selection: "#28344a",
    activeLine: "#2a2f45",
    syntax: {
      keyword: "#bb9af7",
      string: "#9ece6a",
      number: "#ff9e64",
      fn: "#7aa2f7",
      constant: "#ff9e64",
      klass: "#2ac3de",
      operator: "#89ddff",
      comment: "#565f89",
      property: "#73daca",
      tag: "#f7768e",
      attr: "#e0af68",
      punct: "#c0caf5",
    },
  },
  {
    id: "night-owl",
    name: "Night Owl",
    description: "Built for late nights: deep navy, vivid accents, low glare.",
    type: "dark",
    categories: ["dark", "colorful"],
    bg: "#011627",
    sidebar: "#01111d",
    panel: "#0b2942",
    border: "#1d3b53",
    fg: "#d6deeb",
    muted: "#a7b6c9",
    dim: "#637777",
    accent: "#82aaff",
    selection: "#1d3b53",
    activeLine: "#0b2942",
    syntax: {
      keyword: "#c792ea",
      string: "#ecc48d",
      number: "#f78c6c",
      fn: "#82aaff",
      constant: "#f78c6c",
      klass: "#ffcb8b",
      operator: "#7fdbca",
      comment: "#637777",
      property: "#addb67",
      tag: "#7fdbca",
      attr: "#addb67",
      punct: "#d6deeb",
    },
  },
  {
    id: "nord",
    name: "Nord",
    description: "Arctic blues and muted greys; calm and consistent.",
    type: "dark",
    categories: ["dark", "minimal"],
    bg: "#2e3440",
    sidebar: "#292e39",
    panel: "#3b4252",
    border: "#4c566a",
    fg: "#d8dee9",
    muted: "#aebacd",
    dim: "#616e88",
    accent: "#88c0d0",
    selection: "#434c5e",
    activeLine: "#3b4252",
    syntax: {
      keyword: "#81a1c1",
      string: "#a3be8c",
      number: "#b48ead",
      fn: "#88c0d0",
      constant: "#b48ead",
      klass: "#8fbcbb",
      operator: "#81a1c1",
      comment: "#616e88",
      property: "#d8dee9",
      tag: "#81a1c1",
      attr: "#8fbcbb",
      punct: "#d8dee9",
    },
  },
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    description: "Pastel warmth on a soft espresso base.",
    type: "dark",
    categories: ["dark", "colorful", "premium"],
    bg: "#1e1e2e",
    sidebar: "#181825",
    panel: "#252537",
    border: "#313244",
    fg: "#cdd6f4",
    muted: "#a6adc8",
    dim: "#6c7086",
    accent: "#cba6f7",
    selection: "#45475a",
    activeLine: "#252537",
    syntax: {
      keyword: "#cba6f7",
      string: "#a6e3a1",
      number: "#fab387",
      fn: "#89b4fa",
      constant: "#fab387",
      klass: "#f9e2af",
      operator: "#89dceb",
      comment: "#6c7086",
      property: "#89dceb",
      tag: "#f38ba8",
      attr: "#f9e2af",
      punct: "#cdd6f4",
    },
  },
  {
    id: "ayu-mirage",
    name: "Ayu Mirage",
    description: "Warm sand tones over a hazy midnight blue.",
    type: "dark",
    categories: ["dark", "minimal", "premium"],
    bg: "#1f2430",
    sidebar: "#1a1f29",
    panel: "#242936",
    border: "#33415e",
    fg: "#cbccc6",
    muted: "#a1a6b5",
    dim: "#5c6773",
    accent: "#ffcc66",
    selection: "#33415e",
    activeLine: "#242936",
    syntax: {
      keyword: "#ffa759",
      string: "#bae67e",
      number: "#ffcc66",
      fn: "#ffd580",
      constant: "#ffcc66",
      klass: "#73d0ff",
      operator: "#f29e74",
      comment: "#5c6773",
      property: "#95e6cb",
      tag: "#5ccfe6",
      attr: "#ffd580",
      punct: "#cbccc6",
    },
  },
  {
    id: "material-palenight",
    name: "Material Palenight",
    description: "Material depth: indigo surfaces with vivid pastels.",
    type: "dark",
    categories: ["dark", "colorful", "classic"],
    bg: "#292d3e",
    sidebar: "#232635",
    panel: "#2f3346",
    border: "#3a3f58",
    fg: "#a6accd",
    muted: "#959dcb",
    dim: "#676e95",
    accent: "#82aaff",
    selection: "#3a3f58",
    activeLine: "#2f3346",
    syntax: {
      keyword: "#c792ea",
      string: "#c3e88d",
      number: "#f78c6c",
      fn: "#82aaff",
      constant: "#f78c6c",
      klass: "#ffcb6b",
      operator: "#89ddff",
      comment: "#676e95",
      property: "#80cbc4",
      tag: "#f07178",
      attr: "#ffcb6b",
      punct: "#a6accd",
    },
  },
  {
    id: "deep-ocean",
    name: "Deep Ocean",
    description: "Deep midnight blue with teal accents for reduced eye strain.",
    type: "dark",
    categories: ["dark", "minimal"],
    bg: "#0d1117",
    sidebar: "#161b22",
    panel: "#1e2127",
    border: "#262d3a",
    fg: "#c0caf5",
    muted: "#6e7681",
    dim: "#3b4261",
    accent: "#7dcfff",
    selection: "#2a2d3e",
    activeLine: "#1e2127",
    syntax: {
      keyword: "#c792ea",
      string: "#a5d6ce",
      number: "#bbfaa0",
      fn: "#7dcfff",
      constant: "#bbfaa0",
      klass: "#82aaff",
      operator: "#c792ea",
      comment: "#545c64",
      property: "#7dcfff",
      tag: "#82aaff",
      attr: "#7dcfff",
      punct: "#c0caf5",
    },
  },
  {
    id: "cursor-dark",
    name: "Cursor Dark",
    description:
      "Professional dark interface inspired by Cursor IDE - deep charcoal surfaces with restrained accents.",
    type: "dark",
    categories: ["dark", "minimal"],
    bg: "#181818",
    sidebar: "#202020",
    panel: "#252526",
    border: "#353535",
    fg: "#E6E6E6",
    muted: "#A0A0A0",
    dim: "#777777",
    accent: "#61afef",
    selection: "#37373D",
    activeLine: "#2A2A2A",
    syntax: {
      keyword: "#c792ea",
      string: "#a5d6ce",
      number: "#bbfaa0",
      fn: "#61afef",
      constant: "#bbfaa0",
      klass: "#82aaff",
      operator: "#89ddff",
      comment: "#545c64",
      property: "#7dcfff",
      tag: "#82aaff",
      attr: "#7dcfff",
      punct: "#A0A0A0",
    },
  },
  {
    id: "github-light",
    name: "GitHub Light",
    description: "GitHub's default light: crisp, neutral, high legibility.",
    type: "light",
    categories: ["light", "minimal"],
    bg: "#ffffff",
    sidebar: "#f6f8fa",
    panel: "#f6f8fa",
    border: "#d0d7de",
    fg: "#24292f",
    muted: "#57606a",
    dim: "#6e7781",
    accent: "#0969da",
    selection: "#ddf4ff",
    activeLine: "#f6f8fa",
    syntax: {
      keyword: "#cf222e",
      string: "#0a3069",
      number: "#0550ae",
      fn: "#8250df",
      constant: "#0550ae",
      klass: "#953800",
      operator: "#0550ae",
      comment: "#6e7781",
      property: "#116329",
      tag: "#116329",
      attr: "#0550ae",
      punct: "#24292f",
    },
  },
  {
    id: "one-light",
    name: "One Light",
    description: "The light twin of One Dark - soft paper, cool accents.",
    type: "light",
    categories: ["light", "classic"],
    bg: "#fafafa",
    sidebar: "#f0f0f1",
    panel: "#f0f0f1",
    border: "#dcdcdd",
    fg: "#383a42",
    muted: "#696c77",
    dim: "#a0a1a7",
    accent: "#4078f2",
    selection: "#e5e5e6",
    activeLine: "#f2f2f3",
    syntax: {
      keyword: "#a626a4",
      string: "#50a14f",
      number: "#986801",
      fn: "#4078f2",
      constant: "#986801",
      klass: "#c18401",
      operator: "#0184bc",
      comment: "#a0a1a7",
      property: "#e45649",
      tag: "#e45649",
      attr: "#986801",
      punct: "#383a42",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    description: "Ethan Schoonover's precision palette on warm paper.",
    type: "light",
    categories: ["light", "classic"],
    bg: "#fdf6e3",
    sidebar: "#f5efdc",
    panel: "#eee8d5",
    border: "#ded8c4",
    fg: "#4e6369",
    muted: "#5b7178",
    dim: "#8a9a9a",
    accent: "#268bd2",
    selection: "#eee8d5",
    activeLine: "#f5efdc",
    syntax: {
      keyword: "#859900",
      string: "#2aa198",
      number: "#d33682",
      fn: "#268bd2",
      constant: "#d33682",
      klass: "#b58900",
      operator: "#859900",
      comment: "#93a1a1",
      property: "#268bd2",
      tag: "#268bd2",
      attr: "#b58900",
      punct: "#586e75",
    },
  },
];

export const DEFAULT_DARK_THEME = "one-dark";
export const DEFAULT_LIGHT_THEME = "github-light";

const ON_DARK = "#0b0d12";
const ON_LIGHT = "#ffffff";

const expand = (hex: string): string => {
  const value = hex.trim().replace("#", "");
  return value.length === 3
    ? value
        .split("")
        .map((part) => part + part)
        .join("")
    : value;
};

const channel = (hex: string, index: number): number => {
  const value = parseInt(hex.slice(index, index + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

export const relativeLuminance = (hex: string): number => {
  const value = expand(hex);
  return (
    0.2126 * channel(value, 0) +
    0.7152 * channel(value, 2) +
    0.0722 * channel(value, 4)
  );
};

export const contrastRatio = (a: string, b: string): number => {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
};

export const readableOn = (background: string): string =>
  contrastRatio(ON_LIGHT, background) >= contrastRatio(ON_DARK, background)
    ? ON_LIGHT
    : ON_DARK;

export const hexToRgba = (hex: string, alpha: number): string => {
  const value = expand(hex);
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** Blends two hex colours by `amount` (0 = all `a`, 1 = all `b`). */
const mixHex = (a: string, b: string, amount: number): string => {
  const ea = expand(a);
  const eb = expand(b);
  const mix = (idx: number) => {
    const va = parseInt(ea.slice(idx, idx + 2), 16);
    const vb = parseInt(eb.slice(idx, idx + 2), 16);
    return Math.round(va + (vb - va) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${mix(0)}${mix(2)}${mix(4)}`;
};

const secondaryText = (theme: WebThemeDefinition): string =>
  contrastRatio(theme.dim, theme.bg) >= 3 ? theme.dim : theme.muted;

/** Projects a web theme onto the native palette used by every screen. */
export const toMobileTheme = (theme: WebThemeDefinition): MobileTheme => {
  const isDark = theme.type === "dark";
  const bgFloating = isDark
    ? mixHex(theme.panel, "#ffffff", 0.05)
    : "#ffffff";
  const surfacePressed = isDark
    ? mixHex(theme.panel, theme.fg, 0.08)
    : mixHex(theme.panel, theme.fg, 0.06);
  const borderStrong = isDark
    ? mixHex(theme.border, theme.fg, 0.14)
    : mixHex(theme.border, theme.fg, 0.16);
  const terminalBg = isDark
    ? mixHex(theme.sidebar, "#000000", 0.34)
    : "#161b22";
  const terminalSurface = isDark
    ? mixHex(theme.bg, "#000000", 0.22)
    : "#1f242c";
  const terminalBorder = isDark
    ? mixHex(theme.border, "#000000", 0.18)
    : "#30363d";

  const palette: ThemePalette = {
    mode: theme.type,
    bg: theme.bg,
    bgElevated: theme.panel,
    bgFloating,
    surface: theme.panel,
    surfaceSubtle: theme.sidebar,
    surfacePressed,
    border: theme.border,
    borderSubtle: hexToRgba(theme.fg, isDark ? 0.1 : 0.08),
    borderStrong,
    separator: hexToRgba(theme.fg, isDark ? 0.09 : 0.08),
    text: theme.fg,
    textMuted: theme.muted,
    textSubtle: secondaryText(theme),
    textDisabled: hexToRgba(theme.fg, 0.38),
    accent: theme.accent,
    accentMuted: hexToRgba(theme.accent, isDark ? 0.16 : 0.1),
    accentSoft: hexToRgba(theme.accent, isDark ? 0.08 : 0.05),
    accentHover: isDark
      ? mixHex(theme.accent, "#ffffff", 0.12)
      : mixHex(theme.accent, "#000000", 0.12),
    selection: theme.selection,
    onAccent: readableOn(theme.accent),
    success: isDark ? "#22C55E" : "#16A34A",
    warning: isDark ? "#F59E0B" : "#D97706",
    danger: isDark ? "#EF4444" : "#DC2626",
    info: isDark ? "#38BDF8" : "#0284C7",
    codeBg: theme.bg,
    codeText: theme.fg,
    terminalBg,
    terminalSurface,
    terminalBorder,
    terminalText: isDark ? mixHex(theme.fg, "#ffffff", 0.18) : "#e6edf3",
    terminalMuted: isDark ? mixHex(theme.muted, theme.dim, 0.35) : "#8b949e",
    overlay: isDark ? "rgba(0, 0, 0, 0.62)" : "rgba(15, 23, 42, 0.42)",
  };

  return {
    id: theme.id,
    name: theme.name,
    description: theme.description,
    type: theme.type,
    categories: theme.categories,
    palette,
    syntax: theme.syntax,
    editor: {
      bg: theme.bg,
      sidebar: theme.sidebar,
      panel: theme.panel,
      fg: theme.fg,
      selection: theme.selection,
      activeLine: theme.activeLine,
      lineNumber: contrastRatio(theme.dim, theme.bg) >= 2.2 ? theme.dim : theme.muted,
    },
  };
};

export const ALL_THEMES: MobileTheme[] = BUILT_IN_THEMES.map(toMobileTheme);
export const THEMES_BY_ID = new Map(ALL_THEMES.map((theme) => [theme.id, theme]));

export const getTheme = (id: string): MobileTheme =>
  THEMES_BY_ID.get(id) ?? THEMES_BY_ID.get(DEFAULT_DARK_THEME)!;

export const defaultThemeForType = (type: ThemeType): MobileTheme =>
  getTheme(type === "light" ? DEFAULT_LIGHT_THEME : DEFAULT_DARK_THEME);

export const isKnownThemeId = (id: string): boolean => THEMES_BY_ID.has(id);
