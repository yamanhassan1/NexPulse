import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { StackNavigation, StackRoute } from "../navigation/types";
import * as DocumentPicker from "expo-document-picker";
import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import {
  copyNode,
  createFileNode,
  createFolderNode,
  deleteFileNode,
  exportProject,
  getFileTree,
  importFiles,
  moveNode,
  restoreDeleted,
  updateFileNode,
} from "../services/fileService";
import { ScreenHeader } from "../components/ScreenHeader";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { TemplatePickerModal } from "../components/TemplatePickerModal";
import { BottomWorkspaceNavigation } from "../components/BottomWorkspaceNavigation";
import { Icon } from "../components/icons";
import { fileIconForName } from "../utils/fileIcon";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { FileNode } from "../types/api";

const flattenNodes = (nodes: FileNode[], prefix = ""): Array<FileNode & { relPath: string }> => {
  const out: Array<FileNode & { relPath: string }> = [];
  for (const node of nodes) {
    const relPath = prefix ? `${prefix}/${node.name}` : node.name;
    out.push({ ...node, relPath });
    if (node.children?.length) {
      out.push(...flattenNodes(node.children, relPath));
    }
  }
  return out;
};

const collectFolderIds = (node: FileNode): Set<string> => {
  const ids = new Set<string>([node._id]);
  const visit = (item: FileNode) => {
    for (const child of item.children || []) {
      if (child.type !== "folder") continue;
      ids.add(child._id);
      visit(child);
    }
  };
  visit(node);
  return ids;
};

export function FileExplorerScreen() {
  const { palette } = useTheme();
  const { recordActivity, recordRecentFile, fileDrafts, recentFiles, projectEventVersion } = useWorkspace();
  const navigation = useNavigation<StackNavigation>();
  const route = useRoute<StackRoute<"FileExplorer">>();
  const projectId: string = route.params?.projectId || "";
  const projectName: string = route.params?.projectName || "Project";

  const [tree, setTree] = useState<FileNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [folderStack, setFolderStack] = useState<FileNode[]>([]);
  const [search, setSearch] = useState("");

  const [dialog, setDialog] = useState<
    | { mode: "create"; kind: "file" | "folder" }
    | { mode: "rename"; node: FileNode }
    | null
  >(null);
  const [inputName, setInputName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [actionNode, setActionNode] = useState<FileNode | null>(null);
  const [transfer, setTransfer] = useState<{ mode: "move" | "copy"; node: FileNode } | null>(null);
  const [importing, setImporting] = useState(false);
  const [undoBatch, setUndoBatch] = useState<{ batchId: string; label: string } | null>(null);

  const loadTree = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getFileTree(projectId);
      setTree(Array.isArray(data) ? data : []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  // Another client (Web/Mobile) changed this project: refresh the tree.
  useEffect(() => {
    if (projectEventVersion > 0) void loadTree();
  }, [projectEventVersion, loadTree]);

  const rootFolder = useMemo(
    () => tree.find((n) => n.type === "folder") ?? tree[0] ?? null,
    [tree],
  );

  // Resolve current folder from refreshed tree so mutations stay in sync.
  const currentFolder = useMemo(() => {
    if (!rootFolder) return null;
    let node: FileNode = rootFolder;
    for (const step of folderStack) {
      const found = node.children?.find((c) => c._id === step._id && c.type === "folder");
      if (!found) break;
      node = found;
    }
    return node;
  }, [rootFolder, folderStack]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return flattenNodes(rootFolder ? [rootFolder] : []).filter(
        (n) => n._id !== rootFolder?._id && n.name.toLowerCase().includes(q),
      );
    }
    return (currentFolder?.children || []).map((n) => ({ ...n, relPath: n.name }));
  }, [search, rootFolder, currentFolder]);

  const folderOptions = useMemo(() => {
    if (!rootFolder) return [];
    const excluded = transfer ? collectFolderIds(transfer.node) : new Set<string>();
    return flattenNodes([rootFolder]).filter(
      (node) => node.type === "folder" && !excluded.has(node._id),
    );
  }, [rootFolder, transfer]);

  const unsavedFileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const draft of Object.values(fileDrafts)) {
      if (draft.content !== draft.savedContent) ids.add(draft.fileId);
    }
    return ids;
  }, [fileDrafts]);

  const currentFileId = recentFiles[0]?.fileId;

  const existingFolders = useMemo(
    () =>
      rootFolder
        ? flattenNodes([rootFolder])
            .filter((node) => node.type === "folder")
            .map((node) => ({
              id: node._id,
              name: node.name,
              parentId: node.parentId ?? null,
            }))
        : [],
    [rootFolder],
  );

  const handleSubmitDialog = async () => {
    if (!dialog || !inputName.trim() || !currentFolder) return;
    setSubmitting(true);
    try {
      if (dialog.mode === "create") {
        if (dialog.kind === "file") {
          await createFileNode({
            projectId,
            name: inputName.trim(),
            parentId: currentFolder._id,
          });
        } else {
          await createFolderNode({
            projectId,
            name: inputName.trim(),
            parentId: currentFolder._id,
          });
        }
        recordActivity({
          kind: "file",
          title: `Created ${dialog.kind}`,
          detail: inputName.trim(),
          projectId,
          projectName,
        });
      } else {
        await updateFileNode(dialog.node._id, {
          projectId,
          name: inputName.trim(),
        });
        recordActivity({
          kind: "file",
          title: "Renamed item",
          detail: `${dialog.node.name} -> ${inputName.trim()}`,
          projectId,
          projectName,
        });
      }
      setDialog(null);
      setInputName("");
      await loadTree();
    } catch (err) {
      Alert.alert("Operation failed", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (node: FileNode) => {
    setActionNode(null);
    Alert.alert("Delete", `Delete "${node.name}"? You can undo immediately afterwards.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const result = await deleteFileNode(node._id, projectId);
            recordActivity({
              kind: "file",
              title: "Deleted item",
              detail: node.name,
              projectId,
              projectName,
            });
            if (result.batchId) {
              setUndoBatch({ batchId: result.batchId, label: node.name });
            }
            await loadTree();
          } catch (err) {
            Alert.alert("Delete failed", (err as Error).message);
          }
        },
      },
    ]);
  };

  const handleUndoDelete = async () => {
    if (!undoBatch) return;
    const batch = undoBatch;
    setUndoBatch(null);
    try {
      await restoreDeleted(batch.batchId, projectId);
      recordActivity({
        kind: "file",
        title: "Restored item",
        detail: batch.label,
        projectId,
        projectName,
      });
      await loadTree();
    } catch (err) {
      Alert.alert(
        "Restore failed",
        (err as Error).message ||
          "A file or folder with the same name may already exist.",
      );
    }
  };

  const handleTransfer = async (destination: FileNode) => {
    if (!transfer) return;
    const current = transfer;
    setTransfer(null);
    try {
      if (current.mode === "move") {
        await moveNode({
          id: current.node._id,
          parentId: destination._id,
          projectId,
        });
        recordActivity({
          kind: "file",
          title: "Moved item",
          detail: `${current.node.name} -> ${destination.name}`,
          projectId,
          projectName,
        });
      } else {
        await copyNode({
          id: current.node._id,
          parentId: destination._id,
          projectId,
        });
        recordActivity({
          kind: "file",
          title: "Copied item",
          detail: `${current.node.name} -> ${destination.name}`,
          projectId,
          projectName,
        });
      }
      await loadTree();
    } catch (err) {
      Alert.alert(
        current.mode === "move" ? "Move failed" : "Copy failed",
        (err as Error).message,
      );
    }
  };

  const handleExport = async () => {
    setMenuOpen(false);
    try {
      const payload = await exportProject(projectId);
      const json = JSON.stringify(payload, null, 2);
      const target = `${FileSystem.cacheDirectory}${(projectName || "project")
        .replace(/[^a-z0-9._-]+/gi, "-")
        .slice(0, 60)}.nexpulse.json`;
      await FileSystem.writeAsStringAsync(target, json);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(target, {
          mimeType: "application/json",
          dialogTitle: `Export ${projectName}`,
        });
      } else {
        Alert.alert(
          "Export ready",
          `${payload.files.length} file(s) exported. Sharing is unavailable on this device.`,
        );
      }
    } catch (err) {
      Alert.alert("Export failed", (err as Error).message);
    }
  };

  const handleImport = async () => {
    setMenuOpen(false);
    if (!currentFolder) return;
    setImporting(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const files: { path: string; content: string }[] = [];
      const skipped: string[] = [];
      for (const asset of result.assets) {
        try {
          const content = await FileSystem.readAsStringAsync(asset.uri);
          files.push({ path: asset.name || "imported-file.txt", content });
        } catch {
          skipped.push(asset.name || "unnamed file");
        }
      }
      if (!files.length) {
        Alert.alert(
          "Nothing imported",
          skipped.length
            ? "Selected files could not be read as text. Binary files are not supported by the mobile importer."
            : "No files were selected.",
        );
        return;
      }
      const outcome = await importFiles({
        projectId,
        parentId: currentFolder._id,
        files,
      });
      recordActivity({
        kind: "file",
        title: "Imported files",
        detail: `${outcome.created ?? 0} created, ${outcome.updated ?? 0} updated`,
        projectId,
        projectName,
      });
      await loadTree();
      if (skipped.length) {
        Alert.alert(
          "Import partially completed",
          `${files.length} file(s) imported. Skipped: ${skipped.join(", ")}`,
        );
      }
    } catch (err) {
      Alert.alert("Import failed", (err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: palette.bg }}>
      <ScreenHeader
        title="Files"
        subtitle={
          folderStack.length
            ? `${projectName} / ${folderStack.map((f) => f.name).join(" / ")}`
            : projectName
        }
        onBack={() => {
          if (folderStack.length > 0 && !search.trim()) {
            setFolderStack((prev) => prev.slice(0, -1));
          } else {
            navigation.goBack();
          }
        }}
        right={
          <>
            <Pressable
              onPress={() => {
                setInputName("");
                setDialog({ mode: "create", kind: "file" });
              }}
              accessibilityLabel="New file"
              hitSlop={8}
            >
              <Icon name="filePlus" size={ICON_SIZES.md} color={palette.text} />
            </Pressable>
            <Pressable
              onPress={() => {
                setInputName("");
                setDialog({ mode: "create", kind: "folder" });
              }}
              accessibilityLabel="New folder"
              hitSlop={8}
            >
              <Icon name="folderPlus" size={ICON_SIZES.md} color={palette.text} />
            </Pressable>
            <Pressable
              onPress={() => setMenuOpen(true)}
              accessibilityLabel="More file actions"
              hitSlop={8}
            >
              <Icon name="more" size={ICON_SIZES.md} color={palette.text} />
            </Pressable>
          </>
        }
      />

      <View style={styles.searchWrap}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Filter files in project..."
            placeholderTextColor={palette.textSubtle}
            style={[TYPOGRAPHY.body, { flex: 1, color: palette.text }]}
          />
        </View>
      </View>

      {undoBatch ? (
        <View
          style={[
            styles.undoBar,
            { backgroundColor: palette.surface, borderColor: palette.warning },
          ]}
        >
          <Icon name="trash" size={ICON_SIZES.sm} color={palette.warning} />
          <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.text, flex: 1 }]}>
            Deleted {undoBatch.label}
          </Text>
          <Pressable onPress={() => void handleUndoDelete()} hitSlop={8}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>Undo</Text>
          </Pressable>
          <Pressable onPress={() => setUndoBatch(null)} hitSlop={8}>
            <Icon name="close" size={ICON_SIZES.sm} color={palette.textSubtle} />
          </Pressable>
        </View>
      ) : null}

      {error ? (
        <EmptyState
          icon="alert"
          title="Could not load files"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadTree()}
        />
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => (
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: palette.separator, marginLeft: 48 }} />
          )}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void loadTree()}
              tintColor={palette.accent}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="folderOpen"
              title="Folder is empty"
              description="Create a new file or folder using the header actions."
            />
          }
          renderItem={({ item }) => {
            const isFolder = item.type === "folder";
            return (
              <Pressable
                onPress={() => {
                  if (isFolder) {
                    setSearch("");
                    setFolderStack((prev) => [...prev, item]);
                  } else {
                    recordRecentFile({
                      fileId: item._id,
                      projectId,
                      projectName,
                      name: item.name,
                      path: item.relPath,
                    });
                    navigation.navigate("CodeEditor", {
                      projectId,
                      projectName,
                      fileId: item._id,
                      fileName: item.name,
                      filePath: item.relPath,
                    });
                  }
                }}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor:
                      item._id === currentFileId
                        ? palette.accentSoft
                        : pressed
                          ? palette.surfacePressed
                          : "transparent",
                    borderLeftColor:
                      item._id === currentFileId ? palette.accent : "transparent",
                  },
                ]}
              >
                <Icon
                  name={isFolder ? "folder" : fileIconForName(item.name)}
                  size={17}
                  color={isFolder ? palette.accent : palette.textMuted}
                />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={[
                      isFolder ? TYPOGRAPHY.bodyMedium : TYPOGRAPHY.monoSm,
                      { color: item._id === currentFileId ? palette.accent : palette.text },
                    ]}
                  >
                    {item.name}
                  </Text>
                  {search.trim() ? (
                    <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                      {item.relPath}
                    </Text>
                  ) : null}
                </View>
                {unsavedFileIds.has(item._id) ? (
                  <View
                    accessibilityLabel="Unsaved changes"
                    style={[styles.dirtyDot, { backgroundColor: palette.warning }]}
                  />
                ) : null}
                <Pressable
                  onPress={() => {
                    setInputName(item.name);
                    setDialog({ mode: "rename", node: item });
                  }}
                  hitSlop={8}
                  accessibilityLabel={`Rename ${item.name}`}
                >
                  <Icon name="pencil" size={ICON_SIZES.sm} color={palette.textSubtle} />
                </Pressable>
                <Pressable
                  onPress={() => setActionNode(item)}
                  hitSlop={8}
                  accessibilityLabel={`Actions for ${item.name}`}
                >
                  <Icon
                    name="moreVertical"
                    size={ICON_SIZES.sm}
                    color={palette.textSubtle}
                  />
                </Pressable>
              </Pressable>
            );
          }}
        />
      )}

      {/* Global file menu: import / export / refresh */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setMenuOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Project Files</Text>
            <Pressable
              onPress={() => {
                setMenuOpen(false);
                setTemplatesOpen(true);
              }}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="template" size={ICON_SIZES.md} color={palette.accent} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                New from template
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleImport()}
              disabled={importing}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="cloudUpload" size={ICON_SIZES.md} color={palette.accent} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                {importing ? "Importing..." : "Import files"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleExport()}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="cloudDownload" size={ICON_SIZES.md} color={palette.accent} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                Export project
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setMenuOpen(false);
                void loadTree();
              }}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="refresh" size={ICON_SIZES.md} color={palette.textMuted} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>Refresh</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Per-item actions */}
      <Modal visible={Boolean(actionNode)} transparent animationType="fade" onRequestClose={() => setActionNode(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setActionNode(null)}>
          <View style={[styles.modalCard, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text numberOfLines={1} style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
              {actionNode?.name}
            </Text>
            <Pressable
              onPress={() => {
                if (!actionNode) return;
                setTransfer({ mode: "move", node: actionNode });
                setActionNode(null);
              }}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="move" size={ICON_SIZES.md} color={palette.accent} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>Move to...</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (!actionNode) return;
                setTransfer({ mode: "copy", node: actionNode });
                setActionNode(null);
              }}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="copy" size={ICON_SIZES.md} color={palette.accent} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>Copy to...</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (!actionNode) return;
                setInputName(actionNode.name);
                setDialog({ mode: "rename", node: actionNode });
                setActionNode(null);
              }}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="pencil" size={ICON_SIZES.md} color={palette.textMuted} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>Rename</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (!actionNode) return;
                const relativePath =
                  (actionNode as FileNode & { relPath?: string }).relPath ||
                  actionNode.name;
                void Clipboard.setStringAsync(relativePath);
                setActionNode(null);
              }}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="copy" size={ICON_SIZES.md} color={palette.textMuted} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>Copy path</Text>
            </Pressable>
            <Pressable
              onPress={() => actionNode && handleDelete(actionNode)}
              style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Icon name="trash" size={ICON_SIZES.md} color={palette.danger} />
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.danger, flex: 1 }]}>Delete</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* Move / copy destination picker */}
      <Modal visible={Boolean(transfer)} transparent animationType="slide" onRequestClose={() => setTransfer(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setTransfer(null)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
              {transfer?.mode === "move" ? "Move" : "Copy"} {transfer?.node.name}
            </Text>
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              Choose a destination folder.
            </Text>
            <ScrollView style={{ maxHeight: 340 }}>
              {folderOptions.map((folder) => (
                <Pressable
                  key={folder._id}
                  onPress={() => void handleTransfer(folder)}
                  style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
                >
                  <Icon name="folder" size={ICON_SIZES.sm} color={palette.accent} />
                  <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                    {folder.relPath}
                  </Text>
                </Pressable>
              ))}
              {folderOptions.length === 0 ? (
                <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>
                  No other folders are available.
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={Boolean(dialog)} transparent animationType="fade" onRequestClose={() => setDialog(null)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.bgElevated, borderColor: palette.border },
            ]}
          >
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
              {dialog?.mode === "rename"
                ? `Rename ${dialog.node.name}`
                : dialog?.kind === "folder"
                  ? "New Folder"
                  : "New File"}
            </Text>
            <TextInput
              value={inputName}
              onChangeText={setInputName}
              placeholder="Name (e.g. index.ts)"
              placeholderTextColor={palette.textSubtle}
              autoCapitalize="none"
              style={[
                styles.modalInput,
                { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
              ]}
            />
            <View style={{ flexDirection: "row", gap: SPACING.sm }}>
              <PrimaryButton
                label="Cancel"
                variant="secondary"
                onPress={() => setDialog(null)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label={dialog?.mode === "rename" ? "Rename" : "Create"}
                onPress={() => void handleSubmitDialog()}
                loading={submitting}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>
      <TemplatePickerModal
        visible={templatesOpen}
        projectId={projectId}
        parentId={currentFolder?._id || rootFolder?._id || ""}
        existingFolders={existingFolders}
        onClose={() => setTemplatesOpen(false)}
        onCreated={(count) => {
          recordActivity({
            kind: "file",
            title: "Created from template",
            detail: `${count} file${count === 1 ? "" : "s"}`,
            projectId,
            projectName,
          });
          void loadTree();
        }}
      />

      <BottomWorkspaceNavigation
        active="files"
        onSelect={(panel) => {
          if (panel === "editor") {
            navigation.goBack();
          } else if (panel === "terminal") {
            navigation.navigate("Terminal", { projectId, projectName });
          } else if (panel === "ai") {
            navigation.navigate("MainTabs", {
              screen: "AITab",
              params: { projectId, projectName },
            });
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  searchWrap: { padding: SPACING.lg, paddingBottom: SPACING.sm },
  searchBox: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  undoBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  list: { paddingBottom: SPACING.xxxl },
  dirtyDot: { width: 7, height: 7, borderRadius: 4 },
  row: {
    borderLeftWidth: 2,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    padding: SPACING.xl,
  },
  modalSheet: {
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  modalCard: {
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  modalInput: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    fontSize: 15,
    fontFamily: FONTS.sans.regular,
  },
});
