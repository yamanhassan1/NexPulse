import React, { useEffect } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import type { TabNavigation } from "../navigation/types";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { NexPulseLogo } from "../components/NexPulseLogo";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/icons";
import { getProjectColor } from "../utils/folderColor";
import { fileIconForName } from "../utils/fileIcon";
import { relativeTime } from "../utils/relativeTime";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { Project } from "../types/api";

export function HomeScreen() {
  const { user } = useAuth();
  const { palette } = useTheme();
  const {
    projects,
    projectsLoading,
    recentFiles,
    activity,
    refreshProjects,
    setActiveProject,
  } = useWorkspace();
  const navigation = useNavigation<TabNavigation<"HomeTab">>();

  useEffect(() => {
    if (!projects.length) {
      void refreshProjects();
    }
  }, [projects.length, refreshProjects]);

  const firstName = (user?.name || "Developer").split(" ")[0];

  const openProject = (project: Project) => {
    setActiveProject(project);
    navigation.navigate("ProjectWorkspace", { projectId: project._id });
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: palette.bg }}>
      <View
        style={[
          styles.topBar,
          { borderBottomColor: palette.separator, backgroundColor: palette.bg },
        ]}
      >
        <NexPulseLogo size={22} wordmark wordmarkColor={palette.text} />
        <View style={styles.topActions}>
          <Pressable
            onPress={() => navigation.navigate("ProjectsTab", { openCreate: true })}
            accessibilityRole="button"
            accessibilityLabel="New project"
            hitSlop={8}
            style={({ pressed }) => [
              styles.iconAction,
              { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
            ]}
          >
            <Icon name="plus" size={18} color={palette.text} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={projectsLoading}
            onRefresh={() => void refreshProjects()}
            tintColor={palette.accent}
          />
        }
      >
        <View style={styles.hero}>
          <Text style={[TYPOGRAPHY.titleLg, { color: palette.text }]}>
            {firstName}&apos;s Workspace
          </Text>
          <Text style={[TYPOGRAPHY.body, { color: palette.textMuted, marginTop: 3 }]}>
            Jump back into a project, file, or AI session.
          </Text>
        </View>

        <View style={styles.quickActions}>
          <Pressable
            onPress={() => navigation.navigate("ProjectsTab", { openCreate: true })}
            accessibilityRole="button"
            accessibilityLabel="Create new project"
            style={({ pressed }) => [
              styles.primaryAction,
              {
                backgroundColor: pressed ? palette.accentHover : palette.accent,
              },
            ]}
          >
            <Icon name="plus" size={16} color={palette.onAccent} />
            <Text style={[TYPOGRAPHY.bodySemibold, { color: palette.onAccent }]}>
              New Project
            </Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate("AITab")}
            accessibilityRole="button"
            accessibilityLabel="Open AI assistant"
            style={({ pressed }) => [
              styles.secondaryAction,
              {
                backgroundColor: pressed ? palette.surfacePressed : palette.surface,
                borderColor: palette.borderSubtle,
              },
            ]}
          >
            <Icon name="ai" size={16} color={palette.accent} />
            <Text style={[TYPOGRAPHY.bodySemibold, { color: palette.text }]}>
              Ask AI
            </Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[TYPOGRAPHY.section, { color: palette.textSubtle }]}>
              RECENT PROJECTS
            </Text>
            {projects.length > 0 ? (
              <Pressable
                onPress={() => navigation.navigate("ProjectsTab")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="View all projects"
              >
                <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>
                  View all ({projects.length})
                </Text>
              </Pressable>
            ) : null}
          </View>

          {projects.length === 0 && !projectsLoading ? (
            <EmptyState
              icon="folderOpen"
              title="No projects yet"
              description="Create a workspace to browse files, edit code, run terminal sessions, and build with AI."
              actionLabel="Create Project"
              onAction={() => navigation.navigate("ProjectsTab", { openCreate: true })}
            />
          ) : (
            <View
              style={[
                styles.listSurface,
                { backgroundColor: palette.surface, borderColor: palette.borderSubtle },
              ]}
            >
              {projects.slice(0, 6).map((project, index) => {
                const isLast = index === Math.min(projects.length, 6) - 1;
                return (
                  <Pressable
                    key={project._id}
                    onPress={() => openProject(project)}
                    style={({ pressed }) => [
                      styles.row,
                      !isLast && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: palette.separator,
                      },
                      { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
                    ]}
                  >
                    <View
                      style={[
                        styles.projectMark,
                        { backgroundColor: `${getProjectColor(project.name)}20` },
                      ]}
                    >
                      <Icon name="folder" size={16} color={getProjectColor(project.name)} />
                    </View>
                    <View style={styles.rowText}>
                      <View style={styles.nameRow}>
                        <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flexShrink: 1 }]}>
                          {project.name}
                        </Text>
                        {project.isStarred ? (
                          <Icon name="star" size={12} color={palette.warning} fill={palette.warning} />
                        ) : null}
                      </View>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {project.description || "Cloud workspace"}
                      </Text>
                    </View>
                    <Icon name="chevronRight" size={15} color={palette.textSubtle} />
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {recentFiles.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[TYPOGRAPHY.section, { color: palette.textSubtle }]}>
                RECENT FILES
              </Text>
            </View>
            <View
              style={[
                styles.listSurface,
                { backgroundColor: palette.surface, borderColor: palette.borderSubtle },
              ]}
            >
              {recentFiles.slice(0, 5).map((file, index) => {
                const isLast = index === Math.min(recentFiles.length, 5) - 1;
                return (
                  <Pressable
                    key={file.fileId}
                    onPress={() =>
                      navigation.navigate("CodeEditor", {
                        projectId: file.projectId,
                        fileId: file.fileId,
                        fileName: file.name,
                        filePath: file.path,
                      })
                    }
                    style={({ pressed }) => [
                      styles.row,
                      !isLast && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: palette.separator,
                      },
                      { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
                    ]}
                  >
                    <Icon name={fileIconForName(file.name)} size={16} color={palette.textMuted} />
                    <View style={styles.rowText}>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.monoSm, { color: palette.text }]}>
                        {file.name}
                      </Text>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {file.projectName}
                        {file.path ? ` · ${file.path}` : ""}
                      </Text>
                    </View>
                    <Icon name="chevronRight" size={15} color={palette.textSubtle} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {activity.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[TYPOGRAPHY.section, { color: palette.textSubtle }]}>
                RECENT ACTIVITY
              </Text>
              <Pressable onPress={() => navigation.navigate("ActivityTab")} hitSlop={8}>
                <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>See all</Text>
              </Pressable>
            </View>
            <View style={styles.activityList}>
              {activity.slice(0, 4).map((evt, index) => {
                const isLast = index === Math.min(activity.length, 4) - 1;
                return (
                  <View
                    key={evt.id}
                    style={[
                      styles.activityRow,
                      !isLast && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: palette.separator,
                      },
                    ]}
                  >
                    <Icon
                      name={
                        evt.kind === "ai"
                          ? "ai"
                          : evt.kind === "terminal"
                            ? "terminal"
                            : evt.kind === "file"
                              ? "fileText"
                              : "folder"
                      }
                      size={ICON_SIZES.sm}
                      color={palette.textMuted}
                    />
                    <View style={styles.rowText}>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.label, { color: palette.text }]}>
                        {evt.title}
                      </Text>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {evt.detail}
                      </Text>
                    </View>
                    <Text style={[TYPOGRAPHY.micro, styles.tabular, { color: palette.textSubtle }]}>
                      {relativeTime(evt.timestamp)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
      </ScrollView>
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
  topActions: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  iconAction: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xl,
  },
  hero: { gap: 2 },
  quickActions: { flexDirection: "row", gap: SPACING.sm },
  primaryAction: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  secondaryAction: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  section: { gap: SPACING.sm },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  listSurface: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    minHeight: 54,
  },
  projectMark: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, gap: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  activityList: { paddingHorizontal: 2 },
  activityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingVertical: 10,
  },
  tabular: { fontVariant: ["tabular-nums"] },
});
