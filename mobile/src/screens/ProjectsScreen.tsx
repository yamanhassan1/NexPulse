import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { TabNavigation, TabRoute } from "../navigation/types";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { createProject, deleteProject, toggleProjectStar } from "../services/projectService";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { Chip } from "../components/Chip";
import { Icon } from "../components/icons";
import { NexPulseLogo } from "../components/NexPulseLogo";
import { BottomSheet } from "../components/BottomSheet";
import { getProjectColor } from "../utils/folderColor";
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
  const navigation = useNavigation<TabNavigation<"ProjectsTab">>();
  const route = useRoute<TabRoute<"ProjectsTab">>();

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
      <View style={[styles.topBar, { borderBottomColor: palette.separator }]}>
        <View style={styles.topBarTitle}>
          <NexPulseLogo size={22} />
          <Text style={[TYPOGRAPHY.titleSm, { color: palette.text }]}>Projects</Text>
          {projects.length > 0 ? (
            <Text style={[TYPOGRAPHY.micro, styles.countBadge, { color: palette.textSubtle, backgroundColor: palette.surface }]}>
              {projects.length}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => setCreateOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Create project"
          style={({ pressed }) => [
            styles.addBtn,
            { backgroundColor: pressed ? palette.accentHover : palette.accent },
          ]}
        >
          <Icon name="plus" size={18} color={palette.onAccent} />
        </Pressable>
      </View>

      <View style={styles.controls}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.surface, borderColor: palette.borderSubtle },
          ]}
        >
          <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search projects..."
            placeholderTextColor={palette.textSubtle}
            style={[TYPOGRAPHY.body, { flex: 1, color: palette.text, paddingVertical: 8 }]}
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear search">
              <Icon name="closeCircle" size={ICON_SIZES.sm} color={palette.textSubtle} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.chipsRow}>
          {(["all", "starred"] as const).map((item) => (
            <Chip
              key={item}
              label={item === "all" ? "All" : "Starred"}
              active={filter === item}
              onPress={() => setFilter(item)}
            />
          ))}
          <View style={{ flex: 1 }} />
          <Chip
            label={sortBy === "recent" ? "Recent" : "A–Z"}
            onPress={() => setSortBy((s) => (s === "recent" ? "name" : "recent"))}
          />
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
          ItemSeparatorComponent={() => (
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: palette.separator, marginLeft: 56 }} />
          )}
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
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
              ]}
            >
              <View
                style={[
                  styles.projectIcon,
                  { backgroundColor: `${getProjectColor(item.name)}20` },
                ]}
              >
                <Icon name="folder" size={16} color={getProjectColor(item.name)} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                  {item.name}
                </Text>
                <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                  {item.description || "Cloud workspace"}
                </Text>
              </View>
              <View style={styles.cardActions}>
                <Pressable
                  onPress={() => void handleStar(item)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={item.isStarred ? "Unstar project" : "Star project"}
                  style={styles.iconBtn}
                >
                  <Icon
                    name="star"
                    size={16}
                    color={item.isStarred ? palette.warning : palette.textSubtle}
                    fill={item.isStarred ? palette.warning : "none"}
                  />
                </Pressable>
                <Pressable
                  onPress={() => handleDelete(item)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${item.name}`}
                  style={styles.iconBtn}
                >
                  <Icon name="trash" size={15} color={palette.textSubtle} />
                </Pressable>
              </View>
            </Pressable>
          )}
        />
      )}

      <BottomSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Project"
      >
        <TextInput
          value={newName}
          onChangeText={setNewName}
          placeholder="Project name"
          placeholderTextColor={palette.textSubtle}
          style={[
            styles.modalInput,
            { backgroundColor: palette.surface, borderColor: palette.borderSubtle, color: palette.text },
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
              borderColor: palette.borderSubtle,
              color: palette.text,
              textAlignVertical: "top",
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
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.lg,
    height: 50,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  topBarTitle: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  countBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADIUS.sm,
    overflow: "hidden",
    fontVariant: ["tabular-nums"],
  },
  controls: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  searchBox: {
    minHeight: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  chipsRow: { flexDirection: "row", gap: SPACING.sm },
  list: { paddingBottom: SPACING.xxxl },
  row: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  projectIcon: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  cardActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  modalInput: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 14,
    fontFamily: FONTS.sans.regular,
  },
  modalBtns: { flexDirection: "row", gap: SPACING.sm, marginTop: SPACING.xs },
});
