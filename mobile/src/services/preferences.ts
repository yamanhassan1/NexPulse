import {
  clearStoredValue,
  getStoredValue,
  setStoredValue,
} from "./secureSession";
import type { AiMode } from "../types/api";

/**
 * Device-local preferences.
 *
 * These are UI conveniences (theme, editor font size, favourite models) and
 * are deliberately stored on the device. Account-wide state such as projects,
 * files, conversations and proposals always comes from the gateway.
 *
 * Values never contain credentials, so the hardened secure store is used as a
 * safe default rather than an unencrypted key/value store.
 */
export const PREF_KEYS = {
  themeId: "nexpulse.theme.id",
  themeFollowSystem: "nexpulse.theme.follow-system",
  themeFavorites: "nexpulse.theme.favorites",
  themeRecents: "nexpulse.theme.recents",
  editorFontSize: "nexpulse.editor.font-size",
  editorPreferences: "nexpulse.editor.preferences",
  aiDefaultMode: "nexpulse.ai.default-mode",
  aiDefaultModel: "nexpulse.ai.default-model",
  modelFavorites: "nexpulse.ai.model-favorites",
  modelRecents: "nexpulse.ai.model-recents",
} as const;

export type PreferenceKey = (typeof PREF_KEYS)[keyof typeof PREF_KEYS];

export const readJsonPreference = async <T>(
  key: PreferenceKey,
  fallback: T,
): Promise<T> => {
  try {
    const raw = await getStoredValue(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const writeJsonPreference = async (
  key: PreferenceKey,
  value: unknown,
): Promise<void> => {
  try {
    await setStoredValue(key, JSON.stringify(value));
  } catch {
    /* preferences are a convenience; the app works without them */
  }
};

export const readStringPreference = async (
  key: PreferenceKey,
): Promise<string | null> => {
  try {
    return await getStoredValue(key);
  } catch {
    return null;
  }
};

export const writeStringPreference = async (
  key: PreferenceKey,
  value: string,
): Promise<void> => {
  try {
    await setStoredValue(key, value);
  } catch {
    /* ignore */
  }
};

export const clearPreference = async (key: PreferenceKey): Promise<void> => {
  try {
    await clearStoredValue(key);
  } catch {
    /* ignore */
  }
};

export const DEFAULT_EDITOR_FONT_SIZE = 13;
export const MIN_EDITOR_FONT_SIZE = 11;
export const MAX_EDITOR_FONT_SIZE = 20;

export const clampEditorFontSize = (value: number): number => {
  if (!Number.isFinite(value)) return DEFAULT_EDITOR_FONT_SIZE;
  return Math.min(
    MAX_EDITOR_FONT_SIZE,
    Math.max(MIN_EDITOR_FONT_SIZE, Math.round(value)),
  );
};

export const readEditorFontSize = async (): Promise<number> => {
  const stored = await readJsonPreference<number>(
    PREF_KEYS.editorFontSize,
    DEFAULT_EDITOR_FONT_SIZE,
  );
  return clampEditorFontSize(stored);
};

export const readAiDefaultMode = async (): Promise<AiMode | null> => {
  const stored = await readStringPreference(PREF_KEYS.aiDefaultMode);
  return stored === "ask" || stored === "build" || stored === "agent"
    ? stored
    : null;
};

export const readAiDefaultModel = async (): Promise<string> =>
  (await readStringPreference(PREF_KEYS.aiDefaultModel)) || "";
