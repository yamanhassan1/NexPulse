import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { createProject, deleteProject, toggleProjectStar } from "../services/projectService";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { Icon } from "../components/icons";
import { NexPulseLogo } from "../components/NexPulseLogo";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { Project } from "../types/api";

export function ProjectsScreen() {
  const { palette } = useTheme();
  const {
    projects,
    projectsLoading,
    projectsError,
    refreshProjects,
    setActiveProject,
    recordActivity,
  } = useWorkspace();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "starred">("all");
  const [sortBy, setSortBy] = useState<"recent" | "name">("recent");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    if (route.params?.openCreate) {
      setCreateOpen(true);
    }
  }, [route.params?.openCreate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (filter === "starred" && !p.isStarred) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
      );
    });
    if (sortBy === "name") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [projects, query, filter, sortBy]);

  const handleCreate = async () => {
    if (!newName.trim()) {
      setCreateErr("Project name is required.");
      return;
    }
    setCreating(true);
    setCreateErr("");
    try {
      const created = await createProject({
        name: newName.trim(),
        description: newDesc.trim() || undefined,
      });
      recordActivity({
        kind: "project",
        title: "Created project",
        detail: created.name,
        projectId: created._id,
        projectName: created.name,
      });
      setNewName("");
      setNewDesc("");
      setCreateOpen(false);
      await refreshProjects();
      setActiveProject(created);
      navigation.navigate("ProjectWorkspace", { projectId: created._id });
    } catch (err) {
      setCreateErr((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = (project: Project) => {
    Alert.alert(
      "Delete Project",
      `Delete "${project.name}" and all of its files?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteProject(project._id);
              recordActivity({
                kind: "project",
                title: "Deleted project",
                detail: project.name,
              });
              await refreshProjects();
            } catch (err) {
              Alert.alert("Delete failed", (err as Error).message);
            }
          },
        },
      ],
    );
  };

  const handleStar = async (project: Project) => {
    try {
      await toggleProjectStar(project._id);
      await refreshProjects();
    } catch (err) {
      Alert.alert("Error", (err as Error).message);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: palette.bg }}>
      <View style={styles.topBar}>
        <View style={styles.topBarTitle}>
          <NexPulseLogo size={24} />
          <Text style={[TYPOGRAPHY.title, { color: palette.text }]}>Projects</Text>
        </View>
        <Pressable
          onPress={() => setCreateOpen(true)}
          accessibilityLabel="Create project"
          style={[styles.addBtn, { backgroundColor: palette.accent }]}
        >
          <Icon name="plus" size={ICON_SIZES.md} color={palette.onAccent} />
        </Pressable>
      </View>

      <View style={styles.controls}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search projects..."
            placeholderTextColor={palette.textSubtle}
            style={[TYPOGRAPHY.body, { flex: 1, color: palette.text }]}
          />
        </View>

        <View style={styles.chipsRow}>
          {(["all", "starred"] as const).map((item) => (
            <Pressable
              key={item}
              onPress={() => setFilter(item)}
              style={[
                styles.chip,
                {
                  backgroundColor: filter === item ? palette.accentMuted : palette.surface,
                  borderColor: filter === item ? palette.accent : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: filter === item ? palette.accent : palette.textMuted },
                ]}
              >
                {item === "all" ? "All" : "Starred"}
              </Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => setSortBy((s) => (s === "recent" ? "name" : "recent"))}
            style={[
              styles.chip,
              { backgroundColor: palette.surface, borderColor: palette.border, marginLeft: "auto" },
            ]}
          >
            <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
              Sort: {sortBy === "recent" ? "Recent" : "A–Z"}
            </Text>
          </Pressable>
        </View>
      </View>

      {projectsError ? (
        <EmptyState
          icon="cloudOff"
          title="Could not load projects"
          description={projectsError}
          actionLabel="Retry"
          onAction={() => void refreshProjects()}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={projectsLoading}
              onRefresh={() => void refreshProjects()}
              tintColor={palette.accent}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="folderOpen"
              title="No matching projects"
              description={query ? "Try a different search term." : "Create your first NexPulse workspace."}
              actionLabel={query ? undefined : "New Project"}
              onAction={query ? undefined : () => setCreateOpen(true)}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                setActiveProject(item);
                navigation.navigate("ProjectWorkspace", { projectId: item._id });
              }}
              style={[
                styles.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
                  {item.name}
                </Text>
                <Text numberOfLines={2} style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
                  {item.description || "No description"}
                </Text>
              </View>
              <View style={styles.cardActions}>
                <Pressable onPress={() => void handleStar(item)} hitSlop={8}>
                  <Icon
                    name="star"
                    size={ICON_SIZES.md}
                    color={item.isStarred ? palette.warning : palette.textSubtle}
                    fill={item.isStarred ? palette.warning : "none"}
                  />
                </Pressable>
                <Pressable onPress={() => handleDelete(item)} hitSlop={8}>
                  <Icon name="trash" size={ICON_SIZES.md} color={palette.danger} />
                </Pressable>
              </View>
            </Pressable>
          )}
        />
      )}

      <Modal visible={createOpen} transparent animationType="slide" onRequestClose={() => setCreateOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.bgElevated, borderColor: palette.border },
            ]}
          >
            <Text style={[TYPOGRAPHY.title, { color: palette.text }]}>New Project</Text>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="Project name"
              placeholderTextColor={palette.textSubtle}
              style={[
                styles.modalInput,
                { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
              ]}
            />
            <TextInput
              value={newDesc}
              onChangeText={setNewDesc}
              placeholder="Optional description"
              placeholderTextColor={palette.textSubtle}
              multiline
              style={[
                styles.modalInput,
                {
                  minHeight: 72,
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  color: palette.text,
                },
              ]}
            />
            {createErr ? (
              <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>{createErr}</Text>
            ) : null}
            <View style={styles.modalBtns}>
              <PrimaryButton
                label="Cancel"
                variant="secondary"
                onPress={() => setCreateOpen(false)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label="Create"
                onPress={() => void handleCreate()}
                loading={creating}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  addBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  topBarTitle: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  controls: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, marginBottom: SPACING.sm },
  searchBox: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  chipsRow: { flexDirection: "row", gap: SPACING.sm },
  chip: {
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
  list: { padding: SPACING.lg, gap: SPACING.sm },
  card: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  cardActions: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  modalCard: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  modalInput: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 15,
    fontFamily: FONTS.sans.regular,
  },
  modalBtns: { flexDirection: "row", gap: SPACING.sm, marginTop: SPACING.xs },
});
