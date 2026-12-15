import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import {
  PREF_KEYS,
  readJsonPreference,
  writeJsonPreference,
} from "../services/preferences";
import type { ThemeMode, ThemePalette } from "../theme/tokens";
import {
  ALL_THEMES,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  defaultThemeForType,
  getTheme,
  isKnownThemeId,
  type MobileTheme,
} from "../theme/themes";

interface ThemeContextValue {
  theme: MobileTheme;
  themeId: string;
  themes: MobileTheme[];
  palette: ThemePalette;
  isDark: boolean;
  /** Backwards-compatible binary mode: dark, light or follow the device. */
  mode: ThemeMode;
  followSystem: boolean;
  systemScheme: "dark" | "light";
  favorites: string[];
  recents: string[];
  setTheme: (id: string) => Promise<void>;
  setMode: (mode: ThemeMode) => Promise<void>;
  setFollowSystem: (follow: boolean) => Promise<void>;
  toggleTheme: () => Promise<void>;
  toggleFavorite: (id: string) => Promise<void>;
  resetPreferences: () => Promise<void>;
}

const fallbackTheme = getTheme(DEFAULT_DARK_THEME);

const ThemeContext = createContext<ThemeContextValue>({
  theme: fallbackTheme,
  themeId: fallbackTheme.id,
  themes: ALL_THEMES,
  palette: fallbackTheme.palette,
  isDark: true,
  mode: "dark",
  followSystem: false,
  systemScheme: "dark",
  favorites: [],
  recents: [],
  setTheme: async () => {},
  setMode: async () => {},
  setFollowSystem: async () => {},
  toggleTheme: async () => {},
  toggleFavorite: async () => {},
  resetPreferences: async () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const scheme = useColorScheme();
  const systemScheme: "dark" | "light" = scheme === "light" ? "light" : "dark";
  const [themeId, setThemeId] = useState(DEFAULT_DARK_THEME);
  const [followSystem, setFollowSystemState] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const [storedTheme, storedFollow, storedFavorites, storedRecents] =
        await Promise.all([
          readJsonPreference<string>(PREF_KEYS.themeId, DEFAULT_DARK_THEME),
          readJsonPreference<boolean>(PREF_KEYS.themeFollowSystem, false),
          readJsonPreference<string[]>(PREF_KEYS.themeFavorites, []),
          readJsonPreference<string[]>(PREF_KEYS.themeRecents, []),
        ]);
      if (!active) return;
      if (typeof storedTheme === "string" && isKnownThemeId(storedTheme)) {
        setThemeId(storedTheme);
      }
      setFollowSystemState(Boolean(storedFollow));
      setFavorites(
        Array.isArray(storedFavorites)
          ? storedFavorites.filter((id) => isKnownThemeId(id))
          : [],
      );
      setRecents(
        Array.isArray(storedRecents)
          ? storedRecents.filter((id) => isKnownThemeId(id))
          : [],
      );
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const resolvedId = followSystem
    ? systemScheme === "light"
      ? DEFAULT_LIGHT_THEME
      : DEFAULT_DARK_THEME
    : themeId;
  const theme = getTheme(resolvedId);

  const rememberRecent = useCallback((id: string) => {
    setRecents((current) => {
      const next = [id, ...current.filter((item) => item !== id)].slice(0, 6);
      void writeJsonPreference(PREF_KEYS.themeRecents, next);
      return next;
    });
  }, []);

  const setTheme = useCallback(
    async (id: string) => {
      const next = isKnownThemeId(id) ? id : DEFAULT_DARK_THEME;
      setThemeId(next);
      setFollowSystemState(false);
      rememberRecent(next);
      await Promise.all([
        writeJsonPreference(PREF_KEYS.themeId, next),
        writeJsonPreference(PREF_KEYS.themeFollowSystem, false),
      ]);
    },
    [rememberRecent],
  );

  const setFollowSystem = useCallback(async (follow: boolean) => {
    setFollowSystemState(follow);
    await writeJsonPreference(PREF_KEYS.themeFollowSystem, follow);
  }, []);

  const setMode = useCallback(
    async (mode: ThemeMode) => {
      if (mode === "system") {
        await setFollowSystem(true);
        return;
      }
      await setTheme(defaultThemeForType(mode).id);
    },
    [setFollowSystem, setTheme],
  );

  const toggleTheme = useCallback(async () => {
    const targetType = theme.type === "dark" ? "light" : "dark";
    const remembered = recents
      .map((id) => ALL_THEMES.find((item) => item.id === id))
      .find((item) => item && item.type === targetType);
    await setTheme((remembered ?? defaultThemeForType(targetType)).id);
  }, [recents, setTheme, theme.type]);

  const toggleFavorite = useCallback(async (id: string) => {
    if (!isKnownThemeId(id)) return;
    setFavorites((current) => {
      const next = current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id];
      void writeJsonPreference(PREF_KEYS.themeFavorites, next);
      return next;
    });
  }, []);

  const resetPreferences = useCallback(async () => {
    setFollowSystemState(false);
    setThemeId(DEFAULT_DARK_THEME);
    setFavorites([]);
    setRecents([]);
    await Promise.all([
      writeJsonPreference(PREF_KEYS.themeId, DEFAULT_DARK_THEME),
      writeJsonPreference(PREF_KEYS.themeFollowSystem, false),
      writeJsonPreference(PREF_KEYS.themeFavorites, []),
      writeJsonPreference(PREF_KEYS.themeRecents, []),
    ]);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      themeId: theme.id,
      themes: ALL_THEMES,
      palette: theme.palette,
      isDark: theme.type === "dark",
      mode: followSystem ? "system" : theme.type,
      followSystem,
      systemScheme,
      favorites,
      recents,
      setTheme,
      setMode,
      setFollowSystem,
      toggleTheme,
      toggleFavorite,
      resetPreferences,
    }),
    [
      theme,
      followSystem,
      systemScheme,
      favorites,
      recents,
      setTheme,
      setMode,
      setFollowSystem,
      toggleTheme,
      toggleFavorite,
      resetPreferences,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
