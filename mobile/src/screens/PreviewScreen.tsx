import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { StackNavigation, StackRoute } from "../navigation/types";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { Icon } from "../components/icons";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { getFileContent, getFileTree } from "../services/fileService";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { FileNode } from "../types/api";
import {
  buildPreviewDocument,
  detectEntryFile,
  parsePreviewBridgeMessage,
  type PreviewFileEntry,
} from "../utils/previewBuilder";

interface RuntimeIssue {
  id: string;
  kind: string;
  message: string;
}

const flattenWebFiles = (
  nodes: FileNode[],
  prefix = "",
): Array<{ _id: string; name: string; path: string }> => {
  const out: Array<{ _id: string; name: string; path: string }> = [];
  for (const node of nodes) {
    const path = prefix ? `${prefix}/${node.name}` : node.name;
    if (node.type === "file" && /\.(html?|css|js|svg|json)$/i.test(node.name)) {
      out.push({ _id: node._id, name: node.name, path });
    }
    if (node.children?.length) {
      out.push(...flattenWebFiles(node.children, path));
    }
  }
  return out;
};

export function PreviewScreen() {
  const { palette } = useTheme();
  const { activeProject, fileDrafts } = useWorkspace();
  const navigation = useNavigation<StackNavigation>();
  const route = useRoute<StackRoute<"Preview">>();

  const projectId: string = route.params?.projectId || activeProject?._id || "";
  const projectName: string = route.params?.projectName || activeProject?.name || "Workspace";
  const preferredEntry: string | undefined = route.params?.entryFileName;

  const [serverFiles, setServerFiles] = useState<PreviewFileEntry[]>([]);
  const [selectedEntryPath, setSelectedEntryPath] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [webLoading, setWebLoading] = useState(false);
  const [viewportMode, setViewportMode] = useState<"mobile" | "tablet">("mobile");
  const [issues, setIssues] = useState<RuntimeIssue[]>([]);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [entryPickerOpen, setEntryPickerOpen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [debouncedHtml, setDebouncedHtml] = useState("");
  const [missingAssets, setMissingAssets] = useState<string[]>([]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadProjectPreviewFiles = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const tree = await getFileTree(projectId);
      const candidates = flattenWebFiles(tree).slice(0, 40);
      const loaded = await Promise.all(
        candidates.map(async (item) => {
          const detail = await getFileContent(item._id, projectId);
          return {
            _id: item._id,
            name: item.name,
            path: item.path,
            content: detail.content || "",
          };
        }),
      );
      setServerFiles(loaded);
      const detected = detectEntryFile(loaded, preferredEntry);
      if (detected) {
        setSelectedEntryPath((curr) => curr || detected.path);
      }
    } catch (err) {
      setIssues([
        {
          id: `load-${Date.now()}`,
          kind: "load-error",
          message: (err as Error).message || "Failed to load project files for preview.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }, [projectId, preferredEntry]);

  useEffect(() => {
    void loadProjectPreviewFiles();
  }, [loadProjectPreviewFiles]);

  // Overlay unsaved editor drafts so live preview reflects edits immediately
  const mergedFiles = useMemo(() => {
    return serverFiles.map((file) => {
      const draft = fileDrafts[`${projectId}:${file._id}`];
      return draft ? { ...file, content: draft.content } : file;
    });
  }, [serverFiles, fileDrafts, projectId]);

  const htmlEntries = useMemo(
    () => mergedFiles.filter((f) => /\.html?$/i.test(f.name)),
    [mergedFiles],
  );

  // Debounce preview HTML rebuilds to avoid thrashing the WebView
  useEffect(() => {
    if (!mergedFiles.length) {
      setDebouncedHtml("");
      return;
    }
    const entry = detectEntryFile(mergedFiles, selectedEntryPath);
    if (!entry) {
      setDebouncedHtml("");
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const built = buildPreviewDocument(mergedFiles, entry.path);
      setDebouncedHtml(built.html);
      setMissingAssets(built.missingAssets);
      setIssues([]);
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [mergedFiles, selectedEntryPath, reloadNonce]);

  const handleBridgeMessage = useCallback((event: WebViewMessageEvent) => {
    const parsed = parsePreviewBridgeMessage(event.nativeEvent.data);
    if (!parsed) return;
    if (parsed.type === "preview:ready") {
      setWebLoading(false);
      return;
    }
    const msg =
      parsed.type === "preview:resource-error"
        ? `Failed to load resource: ${parsed.resource}`
        : parsed.type === "preview:runtime-error" && parsed.line
        ? `Line ${parsed.line}: ${parsed.message}`
        : parsed.message;
    setIssues((prev) => [
      ...prev.slice(-29),
      { id: `${Date.now()}-${Math.random()}`, kind: parsed.type, message: msg },
    ]);
  }, []);

  if (!projectId) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
        <ScreenHeader title="Live Preview" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="globe"
          title="No project selected"
          description="Open a web project first to launch live HTML/CSS/JS preview."
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader
        title="Live Preview"
        subtitle={`${projectName} • ${selectedEntryPath || "No HTML entry"}`}
        onBack={() => navigation.goBack()}
        right={
          <>
            {issues.length > 0 || missingAssets.length > 0 ? (
              <Pressable
                onPress={() => setIssuesOpen(true)}
                style={[styles.issueBadge, { borderColor: palette.danger, backgroundColor: palette.surface }]}
              >
                <Icon name="bug" size={14} color={palette.danger} />
                <Text style={[TYPOGRAPHY.micro, { color: palette.danger }]}>
                  {issues.length + missingAssets.length}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setViewportMode((v) => (v === "mobile" ? "tablet" : "mobile"))}
              style={[styles.iconBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Toggle mobile or tablet viewport"
            >
              <Icon
                name={viewportMode === "mobile" ? "smartphone" : "tablet"}
                size={ICON_SIZES.sm}
                color={palette.text}
              />
            </Pressable>
            <Pressable
              onPress={() => {
                setReloadNonce((n) => n + 1);
                void loadProjectPreviewFiles();
              }}
              style={[styles.iconBtn, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Refresh preview"
            >
              <Icon name="refresh" size={ICON_SIZES.sm} color={palette.accent} />
            </Pressable>
          </>
        }
      />

      {htmlEntries.length > 1 ? (
        <View style={[styles.entryBar, { backgroundColor: palette.bgElevated, borderBottomColor: palette.border }]}>
          <Pressable onPress={() => setEntryPickerOpen(true)} style={styles.entryBtn}>
            <Icon name="file" size={14} color={palette.accent} />
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>
              Entry: {selectedEntryPath}
            </Text>
            <Icon name="chevronDown" size={14} color={palette.textSubtle} />
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : !debouncedHtml ? (
        <EmptyState
          icon="code"
          title="No HTML entry file found"
          description="Create an index.html (or another .html file) in this project to preview HTML, CSS, and JavaScript."
        />
      ) : (
        <View style={[styles.previewStage, { backgroundColor: palette.surfaceSubtle }]}>
          {webLoading ? (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator color={palette.accent} />
            </View>
          ) : null}
          <View
            style={[
              styles.webContainer,
              viewportMode === "tablet" && styles.tabletFrame,
              { borderColor: palette.border },
            ]}
          >
            <WebView
              key={`${selectedEntryPath}-${reloadNonce}`}
              originWhitelist={["about:blank"]}
              source={{ html: debouncedHtml, baseUrl: "about:blank" }}
              javaScriptEnabled
              domStorageEnabled={false}
              allowFileAccess={false}
              allowUniversalAccessFromFileURLs={false}
              mixedContentMode="never"
              onLoadStart={() => setWebLoading(true)}
              onLoadEnd={() => setWebLoading(false)}
              onMessage={handleBridgeMessage}
              onShouldStartLoadWithRequest={(req) => {
                if (req.url === "about:blank" || req.url.startsWith("data:")) {
                  return true;
                }
                if (/^https?:\/\//i.test(req.url)) {
                  void Linking.openURL(req.url);
                }
                return false;
              }}
              style={styles.flex}
            />
          </View>
        </View>
      )}

      <Modal visible={issuesOpen} transparent animationType="slide" onRequestClose={() => setIssuesOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setIssuesOpen(false)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginBottom: SPACING.sm }]}>
              Preview Console & Missing Assets
            </Text>
            <ScrollView style={{ maxHeight: 280 }}>
              {missingAssets.map((asset) => (
                <View key={asset} style={[styles.issueRow, { borderColor: palette.warning, backgroundColor: palette.surface }]}>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.warning }]}>
                    Missing local asset: {asset}
                  </Text>
                </View>
              ))}
              {issues.map((issue) => (
                <View key={issue.id} style={[styles.issueRow, { borderColor: palette.danger, backgroundColor: palette.surface }]}>
                  <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>{issue.kind}</Text>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>{issue.message}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={entryPickerOpen} transparent animationType="fade" onRequestClose={() => setEntryPickerOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setEntryPickerOpen(false)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginBottom: SPACING.sm }]}>
              Select Entry HTML File
            </Text>
            {htmlEntries.map((item) => (
              <Pressable
                key={item._id}
                onPress={() => {
                  setSelectedEntryPath(item.path);
                  setEntryPickerOpen(false);
                }}
                style={[
                  styles.issueRow,
                  {
                    borderColor: item.path === selectedEntryPath ? palette.accent : palette.border,
                    backgroundColor: palette.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>{item.path}</Text>
              </Pressable>
            ))}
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
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  issueBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    height: 30,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  entryBar: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  entryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 3,
  },
  previewStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 6,
  },
  webContainer: {
    flex: 1,
    width: "100%",
    borderRadius: RADIUS.sm,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: "#FFFFFF",
  },
  tabletFrame: {
    maxWidth: 768,
  },
  loadingOverlay: {
    position: "absolute",
    top: SPACING.md,
    right: SPACING.md,
    zIndex: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    padding: SPACING.lg,
  },
  modalSheet: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  issueRow: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    marginBottom: SPACING.xs,
  },
});
