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
import { Icon, type IconName } from "../components/icons";
import { getProjectColor } from "../utils/folderColor";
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
  const starredCount = projects.filter((p) => p.isStarred).length;

  const openProject = (project: Project) => {
    setActiveProject(project);
    navigation.navigate("ProjectWorkspace", { projectId: project._id });
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: palette.bg }}>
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
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <NexPulseLogo size={28} wordmark wordmarkColor={palette.text} />
          </View>
          <Text style={[TYPOGRAPHY.title, { color: palette.text, marginTop: SPACING.md }]}>
            Welcome back, {firstName}
          </Text>
          <Text style={[TYPOGRAPHY.body, { color: palette.textMuted, marginTop: 2 }]}>
            Ready to pick up where you left off?
          </Text>
        </View>

        <View style={styles.statsRow}>
          {([
            { label: "Projects", value: String(projects.length), icon: "folder" },
            { label: "Starred", value: String(starredCount), icon: "star" },
            { label: "Recent Files", value: String(recentFiles.length), icon: "fileText" },
          ] satisfies { label: string; value: string; icon: IconName }[]).map((stat) => (
            <View
              key={stat.label}
              style={[
                styles.statCard,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Icon name={stat.icon} size={ICON_SIZES.sm} color={palette.accent} />
              <Text style={[TYPOGRAPHY.title, { color: palette.text, marginTop: SPACING.xs }]}>
                {stat.value}
              </Text>
              <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                {stat.label}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => navigation.navigate("ProjectsTab", { openCreate: true })}
            style={[
              styles.actionBtn,
              { backgroundColor: palette.accent },
            ]}
          >
            <Icon name="plus" size={ICON_SIZES.md} color={palette.onAccent} />
            <Text style={[TYPOGRAPHY.bodySemibold, { color: palette.onAccent }]}>
              New Project
            </Text>
          </Pressable>

          <Pressable
            onPress={() => navigation.navigate("AITab")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderWidth: 1,
              },
            ]}
          >
            <Icon name="ai" size={ICON_SIZES.md} color={palette.accent} />
            <Text style={[TYPOGRAPHY.bodySemibold, { color: palette.text }]}>
              Ask AI
            </Text>
          </Pressable>
        </View>

        <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginTop: SPACING.xl, marginBottom: SPACING.sm }]}>
          Recent Projects
        </Text>

        {projects.length === 0 && !projectsLoading ? (
          <EmptyState
            icon="folderOpen"
            title="No projects yet"
            description="Create a project to browse files, code, run terminal sessions, and chat with AI."
            actionLabel="Create Project"
            onAction={() => navigation.navigate("ProjectsTab", { openCreate: true })}
          />
        ) : (
          <View style={styles.list}>
            {projects.slice(0, 5).map((project) => (
              <Pressable
                key={project._id}
                onPress={() => openProject(project)}
                style={[
                  styles.card,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={styles.cardLeft}>
                  <Icon name="folder" size={ICON_SIZES.md} color={getProjectColor(project.name)} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                      {project.name}
                    </Text>
                    <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
                      {project.description || "Cloud workspace"}
                    </Text>
                  </View>
                </View>
                <Icon name="chevronRight" size={ICON_SIZES.sm} color={palette.textSubtle} />
              </Pressable>
            ))}
          </View>
        )}

        {recentFiles.length > 0 ? (
          <>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginTop: SPACING.xl, marginBottom: SPACING.sm }]}>
              Recent Files
            </Text>
            <View style={styles.list}>
              {recentFiles.slice(0, 4).map((file) => (
                <Pressable
                  key={file.fileId}
                  onPress={() =>
                    navigation.navigate("CodeEditor", {
                      projectId: file.projectId,
                      fileId: file.fileId,
                      fileName: file.name,
                    })
                  }
                  style={[
                    styles.card,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.cardLeft}>
                    <Icon name="fileText" size={ICON_SIZES.md} color={palette.textMuted} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                        {file.name}
                      </Text>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
                        {file.projectName}
                      </Text>
                    </View>
                  </View>
                  <Icon name="chevronRight" size={ICON_SIZES.sm} color={palette.textSubtle} />
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {activity.length > 0 ? (
          <>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginTop: SPACING.xl, marginBottom: SPACING.sm }]}>
              Recent Activity
            </Text>
            <View style={styles.list}>
              {activity.slice(0, 3).map((evt) => (
                <View
                  key={evt.id}
                  style={[
                    styles.card,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.cardLeft}>
                    <Icon name="activity" size={ICON_SIZES.md} color={palette.success} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                        {evt.title}
                      </Text>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
                        {evt.detail}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACING.lg, paddingBottom: SPACING.xxxl },
  header: { marginBottom: SPACING.lg },
  brandRow: { flexDirection: "row", alignItems: "center", gap: SPACING.md },
  statsRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.md },
  statCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  actionsRow: { flexDirection: "row", gap: SPACING.sm },
  actionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: RADIUS.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
  },
  list: { gap: SPACING.sm },
  card: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  cardLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACING.md },
});
