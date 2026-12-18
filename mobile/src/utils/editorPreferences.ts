// Persisted editor preferences. Values are UI conveniences only and are
// stored through the SecureStore-backed preference service.

export interface EditorPreferences {
  lineNumbers: boolean;
  activeLine: boolean;
  bracketMatching: boolean;
  wordWrap: boolean;
  tabSize: number;
}

export const TAB_SIZE_OPTIONS = [2, 4] as const;

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = {
  lineNumbers: true,
  activeLine: true,
  bracketMatching: true,
  wordWrap: false,
  tabSize: 2,
};

/** Accepts partial/legacy stored values without ever producing an invalid set. */
export const normalizeEditorPreferences = (input: unknown): EditorPreferences => {
  const value = (input ?? {}) as Partial<Record<keyof EditorPreferences, unknown>>;
  const bool = (candidate: unknown, fallback: boolean): boolean =>
    typeof candidate === "boolean" ? candidate : fallback;
  const tab = Number(value.tabSize);
  return {
    lineNumbers: bool(value.lineNumbers, DEFAULT_EDITOR_PREFERENCES.lineNumbers),
    activeLine: bool(value.activeLine, DEFAULT_EDITOR_PREFERENCES.activeLine),
    bracketMatching: bool(value.bracketMatching, DEFAULT_EDITOR_PREFERENCES.bracketMatching),
    wordWrap: bool(value.wordWrap, DEFAULT_EDITOR_PREFERENCES.wordWrap),
    tabSize: (TAB_SIZE_OPTIONS as readonly number[]).includes(tab)
      ? tab
      : DEFAULT_EDITOR_PREFERENCES.tabSize,
  };
};
