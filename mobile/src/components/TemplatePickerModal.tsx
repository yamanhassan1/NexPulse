import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { Icon } from "./icons";
import {
  TEMPLATES,
  TEMPLATE_CATEGORIES,
  buildTemplateFiles,
  findTemplate,
  normaliseTemplateName,
} from "../utils/templates";
import { createFileNode, createFolderNode } from "../services/fileService";
import { detectLanguage } from "../utils/codeUtils";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";

interface ExistingFolder {
  id: string;
  name: string;
  parentId: string | null;
}

interface Props {
  visible: boolean;
  projectId: string;
  parentId: string;
  existingFolders: ExistingFolder[];
  onClose: () => void;
  onCreated: (count: number) => void;
}

interface TemplateFile {
  path: string;
  content: string;
}

/**
 * Native "New from template" dialog. Reuses the exact template catalogue and
 * name/file builders from the web app (mobile/src/utils/templates.js is a
 * verbatim copy) and creates the result through the shared file API.
 */
export function TemplatePickerModal({
  visible,
  projectId,
  parentId,
  existingFolders,
  onClose,
  onCreated,
}: Props) {
  const { palette } = useTheme();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [selectedId, setSelectedId] = useState(TEMPLATES[0]?.id ?? "");
  const [name, setName] = useState(TEMPLATES[0]?.suggestedName ?? "");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const templates = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return TEMPLATES.filter((template: { label: string; description: string; category: string }) => {
      if (category !== "All" && template.category !== category) return false;
      if (!needle) return true;
      return `${template.label} ${template.description} ${template.category}`
        .toLowerCase()
        .includes(needle);
    });
  }, [search, category]);

  const selected =
    findTemplate(selectedId) ?? templates[0] ?? TEMPLATES[0] ?? null;

  const finalName = selected ? normaliseTemplateName(selected, name) : "";
  const previewFiles: TemplateFile[] = useMemo(() => {
    if (!selected || !finalName) return [];
    return buildTemplateFiles(selected, finalName) as TemplateFile[];
  }, [selected, finalName]);

  const choose = (template: { id: string; suggestedName: string }) => {
    setSelectedId(template.id);
    setName(template.suggestedName);
    setError("");
  };

  const handleCreate = async () => {
    if (!selected || creating) return;
    if (!finalName) {
      setError("Enter a name for what you are creating.");
      return;
    }
    if (!parentId) {
      setError("This project has no folder to create files in.");
      return;
    }

    setCreating(true);
    setError("");
    const folderIndex = new Map<string, string>();
    for (const folder of existingFolders) {
      folderIndex.set(`${folder.parentId ?? "root"}:${folder.name}`, folder.id);
    }

    const ensureFolder = async (currentParent: string, segment: string) => {
      const key = `${currentParent}:${segment}`;
      const known = folderIndex.get(key);
      if (known) return known;
      const folder = await createFolderNode({
        projectId,
        name: segment,
        parentId: currentParent,
      });
      folderIndex.set(key, folder._id);
      return folder._id;
    };

    try {
      const files = buildTemplateFiles(selected, finalName) as TemplateFile[];
      let created = 0;
      for (const file of files) {
        const segments = file.path.split("/").filter(Boolean);
        const fileName = segments.pop();
        if (!fileName) continue;
        let target = parentId;
        for (const segment of segments) {
          target = await ensureFolder(target, segment);
        }
        await createFileNode({
          projectId,
          name: fileName,
          parentId: target,
          content: file.content,
          language: detectLanguage(fileName),
        });
        created += 1;
      }
      onCreated(created);
      onClose();
    } catch (err) {
      setError((err as Error).message || "Could not create the template.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropFill} onPress={onClose} accessibilityLabel="Close templates" />
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.bgElevated, borderColor: palette.border },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.flex}>
              <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>New from template</Text>
              <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                Same catalogue as the web app; files are created through the file service.
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close">
              <Icon name="close" size={ICON_SIZES.md} color={palette.textMuted} />
            </Pressable>
          </View>

          <View style={[styles.searchRow, { borderColor: palette.border, backgroundColor: palette.surface }]}>
            <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search templates..."
              placeholderTextColor={palette.textSubtle}
              style={[TYPOGRAPHY.body, styles.flex, { color: palette.text }]}
            />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {TEMPLATE_CATEGORIES.map((item: string) => {
              const active = category === item;
              return (
                <Pressable
                  key={item}
                  onPress={() => setCategory(item)}
                  style={[
                    styles.filterChip,
                    {
                      borderColor: active ? palette.accent : palette.border,
                      backgroundColor: active ? palette.accentMuted : palette.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.micro, { color: active ? palette.accent : palette.textMuted }]}>
                    {item}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView style={styles.list}>
            {templates.length === 0 ? (
              <Text style={[TYPOGRAPHY.body, { color: palette.textMuted, padding: SPACING.md }]}>
                No templates match this filter.
              </Text>
            ) : (
              templates.map((template: { id: string; label: string; description: string; category: string; mode: string; suggestedName: string }) => {
                const active = selected?.id === template.id;
                return (
                  <Pressable
                    key={template.id}
                    onPress={() => choose(template)}
                    style={[
                      styles.templateRow,
                      {
                        borderColor: active ? palette.accent : palette.border,
                        backgroundColor: active ? palette.accentMuted : palette.surface,
                      },
                    ]}
                  >
                    <View style={styles.flex}>
                      <View style={styles.nameRow}>
                        <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                          {template.label}
                        </Text>
                        <View style={[styles.badge, { borderColor: palette.border }]}>
                          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                            {template.mode === "starter" ? "Starter" : "File"}
                          </Text>
                        </View>
                      </View>
                      <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {template.category} · {template.description}
                      </Text>
                    </View>
                    {active ? (
                      <Icon name="checkCircle" size={ICON_SIZES.md} color={palette.accent} />
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>Name</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={selected?.suggestedName ?? "Name"}
            placeholderTextColor={palette.textSubtle}
            autoCapitalize="none"
            style={[
              styles.input,
              { color: palette.text, backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          />

          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
            {previewFiles.length
              ? `${previewFiles.length} file${previewFiles.length === 1 ? "" : "s"}: ${previewFiles
                  .slice(0, 4)
                  .map((file) => file.path)
                  .join(", ")}${previewFiles.length > 4 ? "…" : ""}`
              : "Choose a template to preview its files."}
          </Text>

          {error ? (
            <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>{error}</Text>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              onPress={onClose}
              style={[styles.btn, { borderColor: palette.border, backgroundColor: palette.bg }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleCreate()}
              disabled={creating || !selected}
              style={[
                styles.btn,
                { backgroundColor: palette.accent, opacity: creating || !selected ? 0.6 : 1 },
              ]}
            >
              {creating ? (
                <ActivityIndicator size="small" color={palette.onAccent} />
              ) : (
                <Text style={[TYPOGRAPHY.caption, { color: palette.onAccent }]}>Create</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  backdropFill: { flex: 1 },
  sheet: {
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: SPACING.lg,
    gap: SPACING.sm,
    maxHeight: "92%",
  },
  flex: { flex: 1 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
  },
  filterRow: { flexDirection: "row", gap: 6, paddingVertical: SPACING.xs },
  filterChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  list: { maxHeight: 220 },
  templateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
  },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: SPACING.sm },
  btn: {
    minWidth: 84,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: "transparent",
  },
});
