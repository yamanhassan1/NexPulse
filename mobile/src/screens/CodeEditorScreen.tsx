import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { StackNavigation, StackRoute } from "../navigation/types";
import * as Clipboard from "expo-clipboard";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "../components/ScreenHeader";
import { Icon, type IconName } from "../components/icons";
import { BottomWorkspaceNavigation } from "../components/BottomWorkspaceNavigation";
import { BottomSheet } from "../components/BottomSheet";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { ApiError } from "../services/apiClient";
import { getFileContent, updateFileNode } from "../services/fileService";
import {
  clampEditorFontSize,
  PREF_KEYS,
  readEditorFontSize,
  readJsonPreference,
  writeJsonPreference,
} from "../services/preferences";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { detectLanguage } from "../utils/codeUtils";
import { fileIconForName } from "../utils/fileIcon";
import { remoteChangeAction } from "../utils/projectEvents";
import {
  DEFAULT_EDITOR_PREFERENCES,
  normalizeEditorPreferences,
  TAB_SIZE_OPTIONS,
  type EditorPreferences,
} from "../utils/editorPreferences";
import {
  analyzeDiagnostics,
  applySmartEdit,
  duplicateCurrentLine,
  findMatchingBracket,
  getAutocompleteSuggestions,
  getCursorLineCol,
  getOffsetForLine,
  selectCurrentLine,
  toggleLineComment,
  tokenizeCode,
  type TokenKind,
} from "../utils/editorEngine";

interface Props {
  fileId?: string;
  projectId?: string;
  projectName?: string;
  fileName?: string;
  onBack?: () => void;
  onOpenAi?: (fileId: string) => void;
}

const MAX_UNDO_HISTORY = 60;
const SYNTAX_MAX_CHARS = 60_000;

export function CodeEditorScreen(props: Props) {
  const { palette, theme } = useTheme();
  const {
    fileDrafts,
    recentFiles,
    projectEventVersion,
    setFileDraft,
    clearFileDraft,
    recordRecentFile,
    recordActivity,
  } = useWorkspace();
  const navigation = useNavigation<StackNavigation>();
  const route = useRoute<StackRoute<"CodeEditor">>();
  const fileId: string = props.fileId || route.params?.fileId || "";
  const projectId: string = props.projectId || route.params?.projectId || "";
  const projectName: string = props.projectName || route.params?.projectName || "Workspace";
  const fileName: string = props.fileName || route.params?.fileName || "Untitled";
  const draftKey = `${projectId}:${fileId}`;

  const onBack = props.onBack || (() => navigation.goBack());
  const onOpenAi =
    props.onOpenAi ||
    ((id: string) =>
      navigation.navigate("MainTabs", {
        screen: "AITab",
        params: {
          projectId,
          projectName,
          activeFileId: id,
          // Selection-aware AI actions: the assistant receives the active
          // file, its content and the current selection/cursor.
          filePath,
          fileContent: content,
          selection: selection.end > selection.start ? selection : undefined,
          cursorOffset: selection.end,
        },
      }));

  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [revision, setRevision] = useState<string | undefined>(undefined);
  const [filePath, setFilePath] = useState<string>(route.params?.filePath || "");
  const [language, setLanguage] = useState(() => detectLanguage(fileName));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number }>({ start: 0, end: 0 });

  // Toolbars & modals
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [gotoOpen, setGotoOpen] = useState(false);
  const [gotoInput, setGotoInput] = useState("");
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [diagnosticIndex, setDiagnosticIndex] = useState(0);
  const [filesOpen, setFilesOpen] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const [editorPrefs, setEditorPrefs] = useState<EditorPreferences>(DEFAULT_EDITOR_PREFERENCES);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const lineHeight = useMemo(() => Math.round(fontSize * 1.55), [fontSize]);

  // Undo / Redo stacks
  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  const insertedRef = useRef(false);
  const lineJumpRef = useRef(false);

  const isDirty = content !== savedContent;

  const syncUndoState = useCallback(() => {
    setCanUndo(undoRef.current.length > 0);
    setCanRedo(redoRef.current.length > 0);
  }, []);

  const pushHistory = useCallback(
    (snapshot: string) => {
      const stack = undoRef.current;
      if (stack[stack.length - 1] !== snapshot) {
        undoRef.current = [...stack.slice(-(MAX_UNDO_HISTORY - 1)), snapshot];
        redoRef.current = [];
        syncUndoState();
      }
    },
    [syncUndoState],
  );

  const loadFile = useCallback(
    async (ignoreDraft = false) => {
      setLoading(true);
      setError(null);
      try {
        const existingDraft = !ignoreDraft ? fileDrafts[draftKey] : undefined;
        const detail = await getFileContent(fileId, projectId);
        const serverText = detail.content ?? "";
        const resolvedLang = detectLanguage(detail.name || fileName, detail.language);
        setLanguage(resolvedLang);
        setFilePath(detail.path || "");

        if (existingDraft && existingDraft.content !== existingDraft.savedContent) {
          setContent(existingDraft.content);
          setSavedContent(serverText);
          setRevision(detail.sourceRevision);
          if (existingDraft.revision && detail.sourceRevision && existingDraft.revision !== detail.sourceRevision) {
            setError("Server file updated while you had unsaved local edits.");
          }
        } else {
          setContent(serverText);
          setSavedContent(serverText);
          setRevision(detail.sourceRevision);
          clearFileDraft(projectId, fileId);
        }

        undoRef.current = [];
        redoRef.current = [];
        syncUndoState();

        // Insert code handed over by the AI assistant exactly once per screen.
        const insertText = route.params?.insertText;
        if (
          !insertedRef.current &&
          typeof insertText === "string" &&
          insertText &&
          route.params?.fileId === fileId
        ) {
          insertedRef.current = true;
          const baseText =
            existingDraft && existingDraft.content !== existingDraft.savedContent
              ? existingDraft.content
              : serverText;
          const offset = Math.max(
            0,
            Math.min(baseText.length, Number(route.params?.insertOffset) || 0),
          );
          const next = baseText.slice(0, offset) + insertText + baseText.slice(offset);
          const cursor = offset + insertText.length;
          setContent(next);
          setSelection({ start: cursor, end: cursor });
        }
        // Open at a specific line from project search results.
        const initialLine = Number(route.params?.initialLine);
        if (!lineJumpRef.current && Number.isFinite(initialLine) && initialLine > 1) {
          lineJumpRef.current = true;
          const jumpBase =
            existingDraft && existingDraft.content !== existingDraft.savedContent
              ? existingDraft.content
              : serverText;
          const offset = getOffsetForLine(jumpBase, Math.floor(initialLine));
          setSelection({ start: offset, end: offset });
        }
        recordRecentFile({ fileId, projectId, projectName, name: detail.name || fileName, path: detail.path });
      } catch (err) {
        setError((err as Error).message || "Failed to open file.");
      } finally {
        setLoading(false);
      }
    },
    [fileId, projectId, projectName, fileName, draftKey, fileDrafts, clearFileDraft, recordRecentFile, syncUndoState],
  );

  useEffect(() => {
    void loadFile();
  }, [fileId, projectId]);

  useEffect(() => {
    let active = true;
    void readEditorFontSize().then((value) => {
      if (active) setFontSize(value);
    });
    void readJsonPreference<unknown>(
      PREF_KEYS.editorPreferences,
      DEFAULT_EDITOR_PREFERENCES,
    ).then((stored) => {
      if (active) setEditorPrefs(normalizeEditorPreferences(stored));
    });
    return () => {
      active = false;
    };
  }, []);

  const updateEditorPrefs = useCallback(
    (patch: Partial<EditorPreferences>) => {
      setEditorPrefs((current) => {
        const next = normalizeEditorPreferences({ ...current, ...patch });
        void writeJsonPreference(PREF_KEYS.editorPreferences, next);
        return next;
      });
    },
    [],
  );

  const changeFontSize = useCallback(async (delta: number) => {
    setFontSize((current) => {
      const next = clampEditorFontSize(current + delta);
      void writeJsonPreference(PREF_KEYS.editorFontSize, next);
      return next;
    });
  }, []);

  // Persist unsaved edits in WorkspaceContext so Editor <-> Preview never loses drafts
  useEffect(() => {
    if (loading) return;
    if (isDirty) {
      setFileDraft({
        fileId,
        projectId,
        fileName,
        filePath,
        content,
        savedContent,
        revision,
        language,
        updatedAt: Date.now(),
      });
    } else {
      clearFileDraft(projectId, fileId);
    }
  }, [loading, isDirty, fileId, projectId, fileName, filePath, content, savedContent, revision, language, setFileDraft, clearFileDraft]);

  // Another client changed the project: reload a clean buffer, or warn when
  // there are unsaved edits. Local drafts are never overwritten.
  useEffect(() => {
    if (!projectEventVersion || loading || !fileId) return;
    let cancelled = false;
    void (async () => {
      try {
        const detail = await getFileContent(fileId, projectId);
        if (cancelled) return;
        const action = remoteChangeAction({
          serverRevision: detail.sourceRevision,
          localRevision: revision,
          dirty: isDirty,
        });
        if (action === "conflict") {
          setError("This file changed on another device. Your unsaved edits are preserved.");
        } else if (action === "reload") {
          await loadFile();
        }
      } catch {
        /* transient network failures are covered by the next event */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectEventVersion]);

  const handleChangeText = useCallback(
    (nextRaw: string) => {
      pushHistory(content);
      const { text, cursorOffset } = applySmartEdit(content, nextRaw, selection);
      setContent(text);
      if (typeof cursorOffset === "number") {
        setSelection({ start: cursorOffset, end: cursorOffset });
      }
    },
    [content, selection, pushHistory],
  );

  const handleUndo = useCallback(() => {
    if (undoRef.current.length === 0) return;
    const prev = undoRef.current[undoRef.current.length - 1];
    undoRef.current = undoRef.current.slice(0, -1);
    redoRef.current = [...redoRef.current, content];
    setContent(prev);
    syncUndoState();
  }, [content, syncUndoState]);

  const handleRedo = useCallback(() => {
    if (redoRef.current.length === 0) return;
    const next = redoRef.current[redoRef.current.length - 1];
    redoRef.current = redoRef.current.slice(0, -1);
    undoRef.current = [...undoRef.current, content];
    setContent(next);
    syncUndoState();
  }, [content, syncUndoState]);

  const handleSave = useCallback(
    async (overrideRevision?: string) => {
      setSaving(true);
      setError(null);
      try {
        const updated = await updateFileNode(fileId, {
          projectId,
          content,
          language,
          baseRevision: overrideRevision ?? revision,
        });
        setSavedContent(content);
        setRevision(updated.sourceRevision);
        clearFileDraft(projectId, fileId);
        recordActivity({
          kind: "file",
          title: `Saved ${fileName}`,
          detail: `${content.split("\n").length} lines`,
          projectId,
          projectName,
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          Alert.alert(
            "Revision Conflict",
            "This file changed on the server since you opened it. Your local edits are preserved.",
            [
              { text: "Keep Local", style: "cancel" },
              {
                text: "Reload Server",
                onPress: () => void loadFile(true),
              },
              {
                text: "Force Overwrite",
                style: "destructive",
                onPress: async () => {
                  try {
                    const latest = await getFileContent(fileId, projectId);
                    await handleSave(latest.sourceRevision);
                  } catch (reloadErr) {
                    setError((reloadErr as Error).message);
                  }
                },
              },
            ],
          );
        } else {
          setError((err as Error).message || "Save failed.");
        }
      } finally {
        setSaving(false);
      }
    },
    [fileId, projectId, content, language, revision, fileName, projectName, clearFileDraft, recordActivity, loadFile],
  );

  const handleBack = useCallback(() => {
    if (!isDirty) {
      onBack();
      return;
    }
    Alert.alert("Unsaved Changes", `Keep draft or discard unsaved edits to ${fileName}?`, [
      { text: "Keep Editing", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          clearFileDraft(projectId, fileId);
          onBack();
        },
      },
      {
        text: "Save & Close",
        onPress: async () => {
          await handleSave();
          onBack();
        },
      },
    ]);
  }, [isDirty, fileName, onBack, clearFileDraft, projectId, fileId, handleSave]);

  const insertSnippet = useCallback(
    (snippet: string) => {
      pushHistory(content);
      const next = content.slice(0, selection.start) + snippet + content.slice(selection.end);
      const cursor = selection.start + snippet.length;
      setContent(next);
      setSelection({ start: cursor, end: cursor });
    },
    [content, selection, pushHistory],
  );

  const applyAutocomplete = useCallback(
    (insertText: string) => {
      pushHistory(content);
      const before = content.slice(0, selection.start);
      const match = /[A-Za-z_<$][A-Za-z0-9_.-]*$/.exec(before);
      const startPos = match ? selection.start - match[0].length : selection.start;
      const next = content.slice(0, startPos) + insertText + content.slice(selection.end);
      const cursor = startPos + insertText.length;
      setContent(next);
      setSelection({ start: cursor, end: cursor });
    },
    [content, selection, pushHistory],
  );

  const handleSelectAll = useCallback(() => {
    setSelection({ start: 0, end: content.length });
    inputRef.current?.focus();
  }, [content.length]);

  const handleCopySelection = useCallback(async () => {
    const text =
      selection.end > selection.start
        ? content.slice(selection.start, selection.end)
        : content;
    await Clipboard.setStringAsync(text);
  }, [content, selection]);

  const handlePaste = useCallback(async () => {
    const text = await Clipboard.getStringAsync();
    if (!text) return;
    pushHistory(content);
    const next = content.slice(0, selection.start) + text + content.slice(selection.end);
    const cursor = selection.start + text.length;
    setContent(next);
    setSelection({ start: cursor, end: cursor });
  }, [content, selection, pushHistory]);

  // Cursor navigation from the coding toolbar; the input keeps focus so the
  // Android keyboard never closes while moving the caret.
  const moveCursorHorizontal = useCallback((direction: -1 | 1) => {
    setSelection((current) => {
      const position = Math.max(0, Math.min(content.length, current.end + direction));
      return { start: position, end: position };
    });
    inputRef.current?.focus();
  }, [content.length]);

  const moveCursorVertical = useCallback((direction: -1 | 1) => {
    setSelection((current) => {
      const location = getCursorLineCol(content, current.end);
      const lines = content.split("\n");
      const targetLine = Math.max(1, Math.min(lines.length, location.line + direction));
      const lineStart = getOffsetForLine(content, targetLine);
      const lineEnd = lineStart + lines[targetLine - 1].length;
      const position = Math.min(lineStart + location.column - 1, lineEnd);
      return { start: position, end: position };
    });
    inputRef.current?.focus();
  }, [content]);

  // Open-file switcher: recent files for this project, with live dirty markers
  // from the shared draft store so switching can never silently drop edits.
  const openProjectFiles = useMemo(
    () => recentFiles.filter((entry) => entry.projectId === projectId),
    [recentFiles, projectId],
  );

  const isEntryDirty = useCallback(
    (entryId: string) => {
      const draft = fileDrafts[`${projectId}:${entryId}`];
      return Boolean(draft && draft.content !== draft.savedContent);
    },
    [fileDrafts, projectId],
  );

  const dirtyDrafts = useMemo(
    () =>
      Object.values(fileDrafts).filter(
        (draft) => draft.projectId === projectId && draft.content !== draft.savedContent,
      ),
    [fileDrafts, projectId],
  );

  // Saves every unsaved buffer for this project; keeps drafts that fail
  // (e.g. a stale revision) instead of silently discarding them.
  const saveAllDrafts = useCallback(async () => {
    if (dirtyDrafts.length === 0 || saving) return;
    setSaving(true);
    const failures: string[] = [];
    for (const draft of dirtyDrafts) {
      try {
        const updated = await updateFileNode(draft.fileId, {
          projectId: draft.projectId,
          content: draft.content,
          language: draft.language,
          baseRevision: draft.revision,
        });
        clearFileDraft(draft.projectId, draft.fileId);
        if (draft.fileId === fileId) {
          setContent(draft.content);
          setSavedContent(draft.content);
          setRevision(updated.sourceRevision);
        }
      } catch (err) {
        failures.push(`${draft.fileName}: ${(err as Error).message}`);
      }
    }
    setSaving(false);
    if (failures.length) {
      setError(`Some files were not saved. ${failures.join(" ")}`);
    } else {
      setFilesOpen(false);
    }
  }, [dirtyDrafts, saving, fileId, clearFileDraft]);

  // Find matches
  const matchPositions = useMemo(() => {
    if (!findQuery) return [];
    const positions: number[] = [];
    const haystack = content.toLowerCase();
    const needle = findQuery.toLowerCase();
    let idx = haystack.indexOf(needle);
    while (idx !== -1 && positions.length < 500) {
      positions.push(idx);
      idx = haystack.indexOf(needle, idx + needle.length);
    }
    return positions;
  }, [content, findQuery]);

  const jumpToMatch = useCallback(
    (index: number) => {
      if (matchPositions.length === 0) return;
      const wrapped = ((index % matchPositions.length) + matchPositions.length) % matchPositions.length;
      setActiveMatchIdx(wrapped);
      const start = matchPositions[wrapped];
      setSelection({ start, end: start + findQuery.length });
      inputRef.current?.focus();
    },
    [matchPositions, findQuery.length],
  );

  const handleReplaceAll = useCallback(() => {
    if (!findQuery) return;
    pushHistory(content);
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    setContent((prev) => prev.replace(new RegExp(escaped, "gi"), replaceQuery));
  }, [findQuery, replaceQuery, content, pushHistory]);

  const handleGoToLine = useCallback(() => {
    const num = Number.parseInt(gotoInput, 10);
    if (!Number.isFinite(num) || num < 1) return;
    const offset = getOffsetForLine(content, num);
    setSelection({ start: offset, end: offset });
    setGotoOpen(false);
    setGotoInput("");
    inputRef.current?.focus();
  }, [gotoInput, content]);

  const cursorLoc = useMemo(
    () => getCursorLineCol(content, selection.start),
    [content, selection.start],
  );

  const matchingBracket = useMemo(
    () => findMatchingBracket(content, selection.start),
    [content, selection.start],
  );

  const diagnostics = useMemo(
    () => analyzeDiagnostics(content, language),
    [content, language],
  );

  const jumpToDiagnostic = useCallback(
    (direction: -1 | 1) => {
      if (diagnostics.length === 0) return;
      setDiagnosticIndex((current) => {
        const next = (current + direction + diagnostics.length) % diagnostics.length;
        const offset = getOffsetForLine(content, diagnostics[next].line);
        setSelection({ start: offset, end: offset });
        return next;
      });
    },
    [diagnostics, content],
  );

  const autocompleteItems = useMemo(
    () => getAutocompleteSuggestions(content, selection.start, language),
    [content, selection.start, language],
  );

  const tokenColorMap: Record<TokenKind, string> = useMemo(
    () => ({
      plain: theme.editor.fg,
      keyword: theme.syntax.keyword,
      string: theme.syntax.string,
      number: theme.syntax.number,
      comment: theme.syntax.comment,
      type: theme.syntax.klass,
      function: theme.syntax.fn,
      tag: theme.syntax.tag,
      attr: theme.syntax.attr,
      operator: theme.syntax.operator,
    }),
    [theme],
  );

  const deferredContent = useDeferredValue(content);
  const tokenizedLines = useMemo(() => {
    if (deferredContent.length > SYNTAX_MAX_CHARS) return null;
    return tokenizeCode(deferredContent, language, 1500);
  }, [deferredContent, language]);

  const lineCount = useMemo(() => Math.max(1, content.split("\n").length), [content]);

  const lineNumbers = useMemo(
    () => Array.from({ length: lineCount }, (_, i) => String(i + 1)).join("\n"),
    [lineCount],
  );

  const canPreview = /\.(html?|css|js)$/i.test(fileName);

  // Shared code surface, rendered either in a horizontal scroller (default) or
  // wrapped to the viewport (word-wrap preference).
  const codeCanvas = (
    <View style={[styles.codeCanvas, editorPrefs.wordWrap && styles.codeCanvasWrap]}>
      {/* Current line highlight */}
      {editorPrefs.activeLine ? (
        <View
          pointerEvents="none"
          style={[
            styles.activeLineBar,
            {
              top: (cursorLoc.line - 1) * lineHeight,
              height: lineHeight,
              backgroundColor: theme.editor.activeLine,
            },
          ]}
        />
      ) : null}

      {/* Syntax-highlighted overlay */}
      {tokenizedLines ? (
        <View pointerEvents="none" style={styles.highlightOverlay}>
          {tokenizedLines.map((lineTokens, lIdx) => (
            <Text
              key={lIdx}
              style={[TYPOGRAPHY.mono, styles.highlightLine, { fontSize, lineHeight }]}
            >
              {lineTokens.map((tok, tIdx) => (
                <Text key={tIdx} style={{ color: tokenColorMap[tok.kind] }}>
                  {tok.text}
                </Text>
              ))}
              {" "}
            </Text>
          ))}
        </View>
      ) : null}

      <TextInput
        ref={inputRef}
        value={content}
        onChangeText={handleChangeText}
        onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
        selection={selection}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textAlignVertical="top"
        style={[
          TYPOGRAPHY.mono,
          styles.codeInput,
          {
            fontSize,
            lineHeight,
            color: tokenizedLines ? "transparent" : theme.editor.fg,
          },
        ]}
      />
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader
        title={`${fileName}${isDirty ? " •" : ""}`}
        subtitle={`${projectName} • ${language} • Ln ${cursorLoc.line}:${cursorLoc.column}${
          revision ? ` • ${revision.slice(0, 6)}` : ""
        }`}
        onBack={handleBack}
        right={
          <>
            <Pressable
              onPress={() => setFilesOpen(true)}
              style={[styles.iconBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Open files"
            >
              <Icon name="files" size={ICON_SIZES.sm} color={palette.text} />
            </Pressable>
            {diagnostics.length > 0 ? (
              <Pressable
                onPress={() => setDiagnosticsOpen(true)}
                style={[styles.diagBadge, { backgroundColor: palette.surface, borderColor: palette.danger }]}
                accessibilityLabel={`${diagnostics.length} diagnostics`}
              >
                <Icon name="alert" size={14} color={palette.danger} />
                <Text style={[TYPOGRAPHY.micro, { color: palette.danger }]}>{diagnostics.length}</Text>
              </Pressable>
            ) : null}
            {canPreview ? (
              <Pressable
                onPress={() =>
                  navigation.navigate("Preview", {
                    projectId,
                    projectName,
                    entryFileName: /\.html?$/i.test(fileName) ? fileName : undefined,
                  })
                }
                style={[styles.iconBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
                accessibilityLabel="Open live preview"
              >
                <Icon name="play" size={ICON_SIZES.sm} color={palette.success} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => onOpenAi(fileId)}
              style={[styles.iconBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Ask AI about this file"
            >
              <Icon name="ai" size={ICON_SIZES.sm} color={palette.accent} />
            </Pressable>
            <Pressable
              onPress={() => void handleSave()}
              disabled={saving || !isDirty}
              style={[
                styles.saveBtn,
                { backgroundColor: isDirty ? palette.accent : palette.surfaceSubtle },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={palette.onAccent} />
              ) : (
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: isDirty ? palette.onAccent : palette.textSubtle },
                  ]}
                >
                  Save
                </Text>
              )}
            </Pressable>
          </>
        }
      />

      {findOpen ? (
        <View style={[styles.findBar, { backgroundColor: palette.bgElevated, borderBottomColor: palette.border }]}>
          <View style={styles.findRow}>
            <TextInput
              value={findQuery}
              onChangeText={(q) => {
                setFindQuery(q);
                setActiveMatchIdx(0);
              }}
              placeholder="Find..."
              placeholderTextColor={palette.textSubtle}
              style={[styles.findInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface }]}
            />
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              {matchPositions.length ? `${activeMatchIdx + 1}/${matchPositions.length}` : "0"}
            </Text>
            <Pressable onPress={() => jumpToMatch(activeMatchIdx - 1)} style={styles.findNavBtn}>
              <Icon name="chevronUp" size={16} color={palette.text} />
            </Pressable>
            <Pressable onPress={() => jumpToMatch(activeMatchIdx + 1)} style={styles.findNavBtn}>
              <Icon name="chevronDown" size={16} color={palette.text} />
            </Pressable>
            <Pressable onPress={() => setFindOpen(false)}>
              <Icon name="close" size={ICON_SIZES.md} color={palette.textMuted} />
            </Pressable>
          </View>
          <View style={styles.findRow}>
            <TextInput
              value={replaceQuery}
              onChangeText={setReplaceQuery}
              placeholder="Replace with..."
              placeholderTextColor={palette.textSubtle}
              style={[styles.findInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface }]}
            />
            <Pressable
              onPress={handleReplaceAll}
              style={[styles.replaceBtn, { backgroundColor: palette.accentMuted, borderColor: palette.accent }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>Replace All</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {error ? (
        <View style={[styles.errorBar, { backgroundColor: palette.surface, borderColor: palette.danger }]}>
          <Text style={[TYPOGRAPHY.caption, { color: palette.danger, flex: 1 }]}>{error}</Text>
          <Pressable onPress={() => void loadFile(true)}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>Reload</Text>
          </Pressable>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={palette.accent} />
          </View>
        ) : (
          <ScrollView
            style={[styles.editorScroll, { backgroundColor: palette.codeBg }]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.editorRow}>
              {editorPrefs.lineNumbers ? (
                <Text
                  selectable={false}
                  style={[
                    TYPOGRAPHY.mono,
                    styles.gutter,
                    { color: theme.editor.lineNumber, borderRightColor: palette.border, fontSize, lineHeight },
                  ]}
                >
                  {lineNumbers}
                </Text>
              ) : null}
              {editorPrefs.wordWrap ? (
                <View style={styles.flex}>{codeCanvas}</View>
              ) : (
                <ScrollView horizontal style={styles.flex} keyboardShouldPersistTaps="handled">
                  {codeCanvas}
                </ScrollView>
              )}
            </View>
          </ScrollView>
        )}

        {autocompleteItems.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            style={[styles.suggestBar, { backgroundColor: palette.surface, borderTopColor: palette.border }]}
            contentContainerStyle={styles.suggestContent}
          >
            {autocompleteItems.map((item) => (
              <Pressable
                key={item.label}
                onPress={() => applyAutocomplete(item.insertText)}
                style={[styles.suggestChip, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}
              >
                <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>{item.kind[0].toUpperCase()}</Text>
                <Text style={[TYPOGRAPHY.mono, { color: palette.text, fontSize: 12 }]}>{item.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          style={[styles.toolbarScroll, { backgroundColor: palette.bgElevated, borderTopColor: palette.border }]}
          contentContainerStyle={styles.toolbar}
        >
          {([
            { icon: "arrowLeft", label: "Move cursor left", onPress: () => moveCursorHorizontal(-1) },
            { icon: "arrowRight", label: "Move cursor right", onPress: () => moveCursorHorizontal(1) },
            { icon: "arrowUp", label: "Move cursor up", onPress: () => moveCursorVertical(-1) },
            { icon: "arrowDown", label: "Move cursor down", onPress: () => moveCursorVertical(1) },
          ] as { icon: IconName; label: string; onPress: () => void }[]).map((item) => (
            <Pressable
              key={item.icon}
              onPress={item.onPress}
              accessibilityLabel={item.label}
              style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
            >
              <Icon name={item.icon} size={14} color={palette.text} />
            </Pressable>
          ))}
          <Pressable
            onPress={handleUndo}
            disabled={!canUndo}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border, opacity: canUndo ? 1 : 0.4 }]}
          >
            <Icon name="undo" size={14} color={palette.text} />
          </Pressable>
          <Pressable
            onPress={handleRedo}
            disabled={!canRedo}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border, opacity: canRedo ? 1 : 0.4 }]}
          >
            <Icon name="redo" size={14} color={palette.text} />
          </Pressable>
          <Pressable
            onPress={() => void changeFontSize(-1)}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
            accessibilityLabel="Decrease font size"
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>A-</Text>
          </Pressable>
          <Pressable
            onPress={() => void changeFontSize(1)}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
            accessibilityLabel="Increase font size"
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>A+</Text>
          </Pressable>
          <Pressable
            onPress={handleSelectAll}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>All</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleCopySelection()}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Icon name="copy" size={14} color={palette.text} />
          </Pressable>
          <Pressable
            onPress={() => void handlePaste()}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Icon name="clipboard" size={14} color={palette.text} />
          </Pressable>
          {[
            { label: "Tab", value: " ".repeat(editorPrefs.tabSize) },
            { label: "( )", value: "()" },
            { label: "{ }", value: "{}" },
            { label: "[ ]", value: "[]" },
            { label: ";", value: ";" },
            { label: ":", value: ":" },
            { label: ".", value: "." },
            { label: ",", value: ", " },
            { label: "\"", value: '""' },
            { label: "'", value: "''" },
            { label: "=", value: " = " },
            { label: "=>", value: " => " },
            { label: "<", value: "<" },
            { label: ">", value: ">" },
            { label: "/", value: "/" },
            { label: "!", value: "!" },
            { label: "&", value: "&" },
            { label: "|", value: "|" },
          ].map((item) => (
            <Pressable
              key={item.label}
              onPress={() => insertSnippet(item.value)}
              accessibilityLabel={`Insert ${item.label}`}
              style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
            >
              <Text style={[TYPOGRAPHY.mono, { color: palette.text, fontSize: 12 }]}>{item.label}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              pushHistory(content);
              const res = toggleLineComment(content, selection.start, selection.end, language);
              setContent(res.text);
              setSelection(res.selection);
            }}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[TYPOGRAPHY.mono, { color: palette.text, fontSize: 12 }]}>//</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              pushHistory(content);
              const res = duplicateCurrentLine(content, selection.start);
              setContent(res.text);
              setSelection(res.selection);
            }}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Dup</Text>
          </Pressable>
          <Pressable
            onPress={() => setSelection(selectCurrentLine(content, selection.start))}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Line</Text>
          </Pressable>
          <Pressable
            onPress={() => setGotoOpen(true)}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>GoTo</Text>
          </Pressable>
          <Pressable
            onPress={() => setFindOpen((v) => !v)}
            style={[
              styles.toolKey,
              {
                backgroundColor: findOpen ? palette.accentMuted : palette.surface,
                borderColor: findOpen ? palette.accent : palette.border,
              },
            ]}
          >
            <Icon name="search" size={14} color={findOpen ? palette.accent : palette.text} />
          </Pressable>
          <Pressable
            onPress={() => setSettingsOpen(true)}
            accessibilityLabel="Editor settings"
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Icon name="settings" size={14} color={palette.text} />
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {editorPrefs.bracketMatching && matchingBracket ? (
        <View style={[styles.statusStrip, { backgroundColor: palette.bgElevated, borderTopColor: palette.border }]}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
            Matched bracket pair at offsets {matchingBracket.open}–{matchingBracket.close}
          </Text>
        </View>
      ) : null}

      {/* Bottom workspace switcher: the web IDE's panels, one at a time. */}
      <BottomWorkspaceNavigation
        active="editor"
        onSelect={(panel) => {
          if (panel === "files") {
            navigation.navigate("FileExplorer", { projectId, projectName });
          } else if (panel === "terminal") {
            navigation.navigate("Terminal", { projectId, projectName });
          } else if (panel === "ai") {
            onOpenAi(fileId);
          }
        }}
      />

      <Modal visible={filesOpen} transparent animationType="slide" onRequestClose={() => setFilesOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setFilesOpen(false)}>
          <View
            style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}
            onStartShouldSetResponder={() => true}
          >
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginBottom: SPACING.sm }]}>
              Open Files
            </Text>
            {dirtyDrafts.length > 0 ? (
              <Pressable
                onPress={() => void saveAllDrafts()}
                disabled={saving}
                accessibilityLabel="Save all unsaved files"
                style={[styles.replaceBtn, { backgroundColor: palette.accentMuted, borderColor: palette.accent, alignSelf: "flex-start", marginBottom: SPACING.sm }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>
                  {saving ? "Saving…" : `Save all (${dirtyDrafts.length})`}
                </Text>
              </Pressable>
            ) : null}
            {openProjectFiles.length === 0 ? (
              <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>
                No recently opened files in this project yet.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }}>
                {openProjectFiles.map((entry) => {
                  const active = entry.fileId === fileId;
                  const dirty = isEntryDirty(entry.fileId);
                  return (
                    <Pressable
                      key={entry.fileId}
                      onPress={() => {
                        setFilesOpen(false);
                        if (active) return;
                        navigation.push("CodeEditor", {
                          projectId,
                          projectName,
                          fileId: entry.fileId,
                          fileName: entry.name,
                        });
                      }}
                      style={[
                        styles.fileRow,
                        {
                          borderColor: active ? palette.accent : palette.border,
                          backgroundColor: active ? palette.accentMuted : palette.surface,
                        },
                      ]}
                    >
                      <Icon
                        name={fileIconForName(entry.name)}
                        size={ICON_SIZES.sm}
                        color={active ? palette.accent : palette.textMuted}
                      />
                      <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                        {entry.name}
                      </Text>
                      {dirty ? (
                        <View style={[styles.dirtyDot, { backgroundColor: palette.warning }]} />
                      ) : null}
                      {active ? (
                        <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>Open</Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              Unsaved buffers stay in the shared draft store while switching files.
            </Text>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={gotoOpen} transparent animationType="fade" onRequestClose={() => setGotoOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setGotoOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Go to Line (1–{lineCount})</Text>
            <TextInput
              value={gotoInput}
              onChangeText={setGotoInput}
              keyboardType="number-pad"
              placeholder="Line number..."
              placeholderTextColor={palette.textSubtle}
              autoFocus
              onSubmitEditing={handleGoToLine}
              style={[styles.findInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface }]}
            />
            <Pressable
              onPress={handleGoToLine}
              style={[styles.replaceBtn, { backgroundColor: palette.accent, alignSelf: "flex-end" }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.onAccent }]}>Jump</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={diagnosticsOpen} transparent animationType="slide" onRequestClose={() => setDiagnosticsOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setDiagnosticsOpen(false)}>
          <View
            style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.rowBetween}>
              <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
                {diagnostics.length > 0
                  ? `Diagnostics (${Math.min(diagnosticIndex, diagnostics.length - 1) + 1}/${diagnostics.length})`
                  : "Diagnostics (0)"}
              </Text>
              <View style={styles.diagNav}>
                <Pressable
                  onPress={() => jumpToDiagnostic(-1)}
                  accessibilityLabel="Previous diagnostic"
                  hitSlop={8}
                >
                  <Icon name="chevronUp" size={ICON_SIZES.md} color={palette.text} />
                </Pressable>
                <Pressable
                  onPress={() => jumpToDiagnostic(1)}
                  accessibilityLabel="Next diagnostic"
                  hitSlop={8}
                >
                  <Icon name="chevronDown" size={ICON_SIZES.md} color={palette.text} />
                </Pressable>
              </View>
            </View>
            <ScrollView style={{ maxHeight: 280 }}>
              {diagnostics.map((d) => (
                <Pressable
                  key={d.id}
                  onPress={() => {
                    const offset = getOffsetForLine(content, d.line);
                    setSelection({ start: offset, end: offset });
                    setDiagnosticsOpen(false);
                    inputRef.current?.focus();
                  }}
                  style={[styles.diagRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
                >
                  <Icon name="alert" size={16} color={palette.danger} />
                  <View style={styles.flex}>
                    <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>{d.message}</Text>
                    <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                      Line {d.line}, Column {d.column}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <BottomSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Editor Settings"
      >
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              Preferences are stored on this device and applied to every file.
            </Text>
            {([
              { key: "lineNumbers", label: "Line numbers" },
              { key: "activeLine", label: "Highlight active line" },
              { key: "bracketMatching", label: "Bracket matching" },
              { key: "wordWrap", label: "Word wrap" },
            ] as { key: "lineNumbers" | "activeLine" | "bracketMatching" | "wordWrap"; label: string }[]).map((row) => (
              <View key={row.key} style={styles.settingsRow}>
                <Text style={[TYPOGRAPHY.body, { color: palette.text, flex: 1 }]}>{row.label}</Text>
                <Switch
                  value={editorPrefs[row.key]}
                  onValueChange={(value) => updateEditorPrefs({ [row.key]: value })}
                  trackColor={{ false: palette.border, true: palette.accent }}
                  thumbColor={palette.bgElevated}
                />
              </View>
            ))}
            <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle, marginTop: SPACING.xs }]}>
              Tab size
            </Text>
            <View style={styles.settingsRow}>
              {TAB_SIZE_OPTIONS.map((size) => {
                const active = editorPrefs.tabSize === size;
                return (
                  <Pressable
                    key={size}
                    onPress={() => updateEditorPrefs({ tabSize: size })}
                    style={[
                      styles.toolKey,
                      {
                        backgroundColor: active ? palette.accentMuted : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.text }]}>
                      {size} spaces
                    </Text>
                  </Pressable>
                );
              })}
            </View>
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  diagBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    height: 30,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    paddingHorizontal: SPACING.md,
    height: 32,
    borderRadius: RADIUS.md,
    minWidth: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  findBar: {
    padding: SPACING.sm,
    gap: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  findRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  findInput: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.sm,
    fontSize: 13,
    fontFamily: FONTS.sans.regular,
  },
  findNavBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  replaceBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  errorBar: {
    flexDirection: "row",
    alignItems: "center",
    padding: SPACING.sm,
    margin: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  editorScroll: { flex: 1 },
  editorRow: {
    flexDirection: "row",
    minHeight: 420,
    paddingVertical: SPACING.sm,
  },
  gutter: {
    paddingHorizontal: SPACING.sm,
    textAlign: "right",
    minWidth: 44,
    borderRightWidth: StyleSheet.hairlineWidth,
    fontVariant: ["tabular-nums"],
  },
  codeCanvas: {
    position: "relative",
    minWidth: 360,
    minHeight: 400,
  },
  codeCanvasWrap: {
    flex: 1,
    minWidth: 0,
  },
  activeLineBar: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 20,
  },
  highlightOverlay: {
    paddingHorizontal: SPACING.md,
  },
  highlightLine: {},
  codeInput: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SPACING.md,
    paddingTop: 0,
    paddingBottom: 0,
  },
  suggestBar: {
    maxHeight: 42,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  suggestContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
  suggestChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  toolbarScroll: {
    maxHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
  },
  toolKey: {
    minWidth: 34,
    minHeight: 32,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  statusStrip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 3,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: SPACING.xl,
  },
  modalCard: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  modalSheet: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  diagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    marginBottom: SPACING.xs,
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    marginBottom: SPACING.xs,
  },
  dirtyDot: { width: 7, height: 7, borderRadius: 4 },
  diagNav: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  settingsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingVertical: 4,
  },
});
