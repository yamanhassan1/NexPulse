import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { StackNavigation, StackRoute } from "../navigation/types";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { Icon, type IconName } from "../components/icons";
import { useTheme } from "../contexts/ThemeContext";
import {
  replaceInProject,
  searchProjectFiles,
  type ProjectSearchMatch,
  type ProjectSearchResponse,
} from "../services/searchService";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";

interface OptionChip {
  key: "caseSensitive" | "wholeWord" | "regex";
  label: string;
  icon: IconName;
}

const OPTIONS: OptionChip[] = [
  { key: "caseSensitive", label: "Case", icon: "braces" },
  { key: "wholeWord", label: "Word", icon: "fileText" },
  { key: "regex", label: "Regex", icon: "code" },
];

export function ProjectSearchScreen() {
  const { palette } = useTheme();
  const navigation = useNavigation<StackNavigation>();
  const route = useRoute<StackRoute<"ProjectSearch">>();
  const projectId: string = route.params?.projectId || "";
  const projectName: string = route.params?.projectName || "Project";

  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [extensions, setExtensions] = useState("");
  const [options, setOptions] = useState({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const [response, setResponse] = useState<ProjectSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const runSearch = useCallback(
    async (offset = 0) => {
      const trimmed = query.trim();
      if (!projectId || !trimmed) return;
      if (offset === 0) setLoading(true);
      else setLoadingMore(true);
      setError("");
      try {
        const next = await searchProjectFiles(projectId, trimmed, {
          ...options,
          extensions,
          limit: 50,
          offset,
        });
        setResponse((current) =>
          offset > 0 && current
            ? {
                ...next,
                results: [...current.results, ...next.results],
                offset: current.offset,
              }
            : next,
        );
      } catch (err) {
        setError((err as Error).message || "Search failed.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [projectId, query, options, extensions],
  );

  const sections = useMemo(() => {
    const byFile = new Map<string, ProjectSearchMatch[]>();
    for (const match of response?.results || []) {
      const list = byFile.get(match.path) || [];
      list.push(match);
      byFile.set(match.path, list);
    }
    return [...byFile.entries()].map(([path, data]) => ({ title: path, data }));
  }, [response]);

  const openMatch = (match: ProjectSearchMatch) => {
    navigation.navigate("CodeEditor", {
      projectId,
      projectName,
      fileId: match.fileId,
      fileName: match.path.split("/").pop() || match.path,
      filePath: match.path,
      initialLine: match.line,
    });
  };

  const replaceBase = {
    q: query.trim(),
    replacement,
    caseSensitive: options.caseSensitive,
    wholeWord: options.wholeWord,
    regex: options.regex,
    extensions,
  };

  const replaceOne = useCallback(
    async (match: ProjectSearchMatch) => {
      if (!projectId || replacing) return;
      setReplacing(true);
      setError("");
      setNotice("");
      try {
        const result = await replaceInProject(projectId, {
          ...replaceBase,
          mode: "one",
          fileId: match.fileId,
          line: match.line,
          column: match.column,
          matchText: match.match,
        });
        setNotice(`Replaced ${result.replaced} occurrence${result.replaced === 1 ? "" : "s"}.`);
        await runSearch(0);
      } catch (err) {
        setError((err as Error).message || "Replace failed.");
      } finally {
        setReplacing(false);
      }
    },
    [projectId, replacing, replaceBase, runSearch],
  );

  const replaceAll = useCallback(() => {
    if (!projectId || !response?.results.length || replacing) return;
    Alert.alert(
      "Replace all",
      `Replace ${response.total} occurrence${response.total === 1 ? "" : "s"} across the project? This modifies files.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Replace all",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setReplacing(true);
              setError("");
              setNotice("");
              try {
                const result = await replaceInProject(projectId, {
                  ...replaceBase,
                  mode: "all",
                });
                setNotice(
                  `Replaced ${result.replaced} occurrence${result.replaced === 1 ? "" : "s"} in ${result.files.length} file${result.files.length === 1 ? "" : "s"}.`,
                );
                await runSearch(0);
              } catch (err) {
                setError((err as Error).message || "Replace failed.");
              } finally {
                setReplacing(false);
              }
            })();
          },
        },
      ],
    );
  }, [projectId, response, replacing, replaceBase, runSearch]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader title="Search" subtitle={projectName} onBack={() => navigation.goBack()} />

      <View style={styles.controls}>
        <View style={[styles.searchBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void runSearch(0)}
            placeholder="Search in project..."
            placeholderTextColor={palette.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[TYPOGRAPHY.body, styles.flex, { color: palette.text }]}
          />
          {query ? (
            <Pressable onPress={() => { setQuery(""); setResponse(null); setError(""); }} hitSlop={8} accessibilityLabel="Clear search">
              <Icon name="closeCircle" size={ICON_SIZES.sm} color={palette.textSubtle} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.optionsRow}>
          {OPTIONS.map((option) => {
            const active = options[option.key];
            return (
              <Pressable
                key={option.key}
                onPress={() => setOptions((current) => ({ ...current, [option.key]: !current[option.key] }))}
                accessibilityRole="switch"
                accessibilityState={{ checked: active }}
                accessibilityLabel={`Toggle ${option.label}`}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? palette.accent : palette.border,
                    backgroundColor: active ? palette.accentMuted : palette.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.micro, { color: active ? palette.accent : palette.textMuted }]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
          <TextInput
            value={extensions}
            onChangeText={setExtensions}
            placeholder="ext: js,ts"
            placeholderTextColor={palette.textSubtle}
            autoCapitalize="none"
            style={[
              styles.extInput,
              TYPOGRAPHY.micro,
              { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface },
            ]}
          />
          <Pressable
            onPress={() => void runSearch(0)}
            disabled={!query.trim() || loading}
            accessibilityLabel="Run search"
            style={[styles.runBtn, { backgroundColor: query.trim() ? palette.accent : palette.surfaceSubtle }]}
          >
            {loading ? (
              <ActivityIndicator size="small" color={palette.onAccent} />
            ) : (
              <Icon name="search" size={ICON_SIZES.sm} color={query.trim() ? palette.onAccent : palette.textSubtle} />
            )}
          </Pressable>
        </View>

        <View style={styles.optionsRow}>
          <TextInput
            value={replacement}
            onChangeText={setReplacement}
            placeholder="Replace with..."
            placeholderTextColor={palette.textSubtle}
            autoCapitalize="none"
            style={[
              styles.extInput,
              styles.flex,
              TYPOGRAPHY.micro,
              { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface },
            ]}
          />
          <Pressable
            onPress={replaceAll}
            disabled={!response?.results.length || replacing}
            accessibilityLabel="Replace all matches"
            style={[
              styles.chip,
              {
                borderColor: palette.border,
                backgroundColor: palette.surface,
                opacity: response?.results.length ? 1 : 0.5,
              },
            ]}
          >
            {replacing ? (
              <ActivityIndicator size="small" color={palette.accent} />
            ) : (
              <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>Replace all</Text>
            )}
          </Pressable>
        </View>

        {notice ? (
          <Text style={[TYPOGRAPHY.micro, { color: palette.success }]}>{notice}</Text>
        ) : null}

        {response ? (
          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
            {response.total} match{response.total === 1 ? "" : "es"}
            {response.truncated ? " (more available)" : ""} · {response.scannedFiles} files scanned
          </Text>
        ) : null}
      </View>

      {error ? (
        <View style={[styles.errorBox, { borderColor: palette.danger, backgroundColor: palette.surface }]}>
          <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>{error}</Text>
        </View>
      ) : null}

      {!response && !loading && !error ? (
        <EmptyState
          icon="search"
          title="Search this project"
          description="Find text across every file. Results open at the matching line."
        />
      ) : null}

      {response && response.results.length === 0 && !loading ? (
        <EmptyState icon="search" title="No matches" description="Try different text or filters." />
      ) : null}

      <SectionList
        sections={sections}
        keyExtractor={(item, index) => `${item.fileId}-${item.line}-${item.column}-${index}`}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Icon name="fileText" size={ICON_SIZES.sm} color={palette.accent} />
            <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.text, flex: 1 }]}>
              {section.title}
            </Text>
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>{section.data.length}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => openMatch(item)}
            style={[styles.matchRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
          >
            <Text style={[TYPOGRAPHY.mono, styles.lineNumber, { color: palette.textSubtle }]}>{item.line}</Text>
            <Text numberOfLines={2} style={[TYPOGRAPHY.mono, styles.matchText, { color: palette.textMuted }]}>
              {item.text}
            </Text>
            <Pressable
              onPress={() => void replaceOne(item)}
              disabled={replacing}
              hitSlop={8}
              accessibilityLabel={`Replace ${item.match}`}
              style={styles.replaceOne}
            >
              <Icon name="pencil" size={12} color={palette.textSubtle} />
            </Pressable>
          </Pressable>
        )}
        ListFooterComponent={
          response?.truncated ? (
            <Pressable
              onPress={() => void runSearch(response.results.length)}
              disabled={loadingMore}
              style={[styles.loadMore, { borderColor: palette.border }]}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>Load more results</Text>
              )}
            </Pressable>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  controls: { padding: SPACING.lg, paddingBottom: SPACING.sm, gap: SPACING.sm },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 42,
  },
  optionsRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  chip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.sm, paddingHorizontal: 9, paddingVertical: 5 },
  extInput: {
    flex: 1,
    minHeight: 32,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    fontFamily: FONTS.sans.regular,
  },
  runBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBox: { marginHorizontal: SPACING.lg, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, padding: SPACING.sm },
  list: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xxxl, gap: 2 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingVertical: SPACING.xs,
    marginTop: SPACING.sm,
  },
  matchRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    marginBottom: 2,
  },
  lineNumber: { minWidth: 28, textAlign: "right", fontSize: 11, fontVariant: ["tabular-nums"] },
  matchText: { flex: 1, fontSize: 11 },
  replaceOne: { paddingHorizontal: 4 },
  loadMore: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.sm,
    alignItems: "center",
    marginTop: SPACING.md,
  },
});
