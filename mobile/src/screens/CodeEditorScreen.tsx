import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useNavigation, useRoute } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "../components/ScreenHeader";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { ApiError } from "../services/apiClient";
import { getFileContent, updateFileNode } from "../services/fileService";
import {
  clampEditorFontSize,
  PREF_KEYS,
  readEditorFontSize,
  writeJsonPreference,
} from "../services/preferences";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { detectLanguage } from "../utils/codeUtils";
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
    setFileDraft,
    clearFileDraft,
    recordRecentFile,
    recordActivity,
  } = useWorkspace();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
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
        params: { projectId, projectName, activeFileId: id },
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
  const [filesOpen, setFilesOpen] = useState(false);
  const [fontSize, setFontSize] = useState(13);

  const lineHeight = useMemo(() => Math.round(fontSize * 1.55), [fontSize]);

  // Undo / Redo stacks
  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);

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
    return () => {
      active = false;
    };
  }, []);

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

  const tokenizedLines = useMemo(() => {
    if (content.length > SYNTAX_MAX_CHARS) return null;
    return tokenizeCode(content, language, 1500);
  }, [content, language]);

  const lineCount = useMemo(() => Math.max(1, content.split("\n").length), [content]);

  const lineNumbers = useMemo(
    () => Array.from({ length: lineCount }, (_, i) => String(i + 1)).join("\n"),
    [lineCount],
  );

  const canPreview = /\.(html?|css|js)$/i.test(fileName);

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
              <Ionicons name="albums-outline" size={ICON_SIZES.sm} color={palette.text} />
            </Pressable>
            {diagnostics.length > 0 ? (
              <Pressable
                onPress={() => setDiagnosticsOpen(true)}
                style={[styles.diagBadge, { backgroundColor: palette.surface, borderColor: palette.danger }]}
                accessibilityLabel={`${diagnostics.length} diagnostics`}
              >
                <Ionicons name="alert-circle" size={14} color={palette.danger} />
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
                <Ionicons name="play-outline" size={ICON_SIZES.sm} color={palette.success} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => onOpenAi(fileId)}
              style={[styles.iconBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Ask AI about this file"
            >
              <Ionicons name="sparkles-outline" size={ICON_SIZES.sm} color={palette.accent} />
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
                <ActivityIndicator size="small" color="#fff" />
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
              <Ionicons name="chevron-up" size={16} color={palette.text} />
            </Pressable>
            <Pressable onPress={() => jumpToMatch(activeMatchIdx + 1)} style={styles.findNavBtn}>
              <Ionicons name="chevron-down" size={16} color={palette.text} />
            </Pressable>
            <Pressable onPress={() => setFindOpen(false)}>
              <Ionicons name="close" size={ICON_SIZES.md} color={palette.textMuted} />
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
              <ScrollView horizontal style={styles.flex} keyboardShouldPersistTaps="handled">
                <View style={styles.codeCanvas}>
                  {/* Current line highlight */}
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
              </ScrollView>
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
          <Pressable
            onPress={handleUndo}
            disabled={!canUndo}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border, opacity: canUndo ? 1 : 0.4 }]}
          >
            <Ionicons name="arrow-undo" size={14} color={palette.text} />
          </Pressable>
          <Pressable
            onPress={handleRedo}
            disabled={!canRedo}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border, opacity: canRedo ? 1 : 0.4 }]}
          >
            <Ionicons name="arrow-redo" size={14} color={palette.text} />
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
            <Ionicons name="copy-outline" size={14} color={palette.text} />
          </Pressable>
          <Pressable
            onPress={() => void handlePaste()}
            style={[styles.toolKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Ionicons name="clipboard-outline" size={14} color={palette.text} />
          </Pressable>
          {[
            { label: "Tab", value: "  " },
            { label: "( )", value: "()" },
            { label: "{ }", value: "{}" },
            { label: "[ ]", value: "[]" },
            { label: ";", value: ";" },
            { label: ":", value: ":" },
            { label: "\"", value: '""' },
            { label: "'", value: "''" },
            { label: "=", value: " = " },
            { label: "=>", value: " => " },
          ].map((item) => (
            <Pressable
              key={item.label}
              onPress={() => insertSnippet(item.value)}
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
            <Ionicons name="search" size={14} color={findOpen ? palette.accent : palette.text} />
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {matchingBracket ? (
        <View style={[styles.statusStrip, { backgroundColor: palette.bgElevated, borderTopColor: palette.border }]}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
            Matched bracket pair at offsets {matchingBracket.open}–{matchingBracket.close}
          </Text>
        </View>
      ) : null}

      <Modal visible={filesOpen} transparent animationType="slide" onRequestClose={() => setFilesOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setFilesOpen(false)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginBottom: SPACING.sm }]}>
              Open Files
            </Text>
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
                      <Ionicons
                        name="document-text-outline"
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
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginBottom: SPACING.sm }]}>
              Diagnostics ({diagnostics.length})
            </Text>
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
                  <Ionicons name="alert-circle" size={16} color={palette.danger} />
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
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    minWidth: 56,
    alignItems: "center",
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
    height: 36,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    fontSize: 13,
  },
  findNavBtn: {
    padding: 4,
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
    paddingVertical: SPACING.md,
  },
  gutter: {
    paddingHorizontal: SPACING.sm,
    textAlign: "right",
    minWidth: 42,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  codeCanvas: {
    position: "relative",
    minWidth: 360,
    minHeight: 400,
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
    maxHeight: 46,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
  toolKey: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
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
});
