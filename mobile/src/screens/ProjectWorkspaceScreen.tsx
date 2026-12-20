import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { StackNavigation, StackRoute } from "../navigation/types";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { getProjectById, renameProject } from "../services/projectService";
import { ScreenHeader } from "../components/ScreenHeader";
import { PrimaryButton } from "../components/PrimaryButton";
import { Icon } from "../components/icons";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { Project } from "../types/api";

export function ProjectWorkspaceScreen() {
  const { palette } = useTheme();
  const { activeProject, setActiveProject, refreshProjects, recentFiles, recordActivity } = useWorkspace();
  const navigation = useNavigation<StackNavigation>();
  const route = useRoute<StackRoute<"ProjectWorkspace">>();
  const projectId: string = route.params?.projectId || activeProject?._id || "";

  const [project, setProject] = useState<Project | null>(activeProject);
  const [loading, setLoading] = useState(true);
  const [renameOpen, setRenameOpen] = useState(false);
  const [nextName, setNextName] = useState("");
  const [savingName, setSavingName] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoading(true);
    getProjectById(projectId)
      .then((data) => {
        if (!cancelled) {
          setProject(data);
          setActiveProject(data);
          setNextName(data.name);
        }
      })
      .catch((err) => {
        if (!cancelled) Alert.alert("Project unavailable", (err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, setActiveProject]);

  const handleRename = async () => {
    if (!project || !nextName.trim()) return;
    setSavingName(true);
    try {
      const updated = await renameProject(project._id, nextName.trim());
      setProject(updated);
      setActiveProject(updated);
      recordActivity({
        kind: "project",
        title: "Renamed project",
        detail: updated.name,
        projectId: updated._id,
        projectName: updated.name,
      });
      await refreshProjects();
      setRenameOpen(false);
    } catch (err) {
      Alert.alert("Rename failed", (err as Error).message);
    } finally {
      setSavingName(false);
    }
  };

  const projectRecent = recentFiles.filter((f) => f.projectId === projectId);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: palette.bg }}>
      <ScreenHeader
        title={project?.name || "Workspace"}
        subtitle={project?.description || "Cloud IDE Workspace"}
        onBack={() => navigation.goBack()}
        right={
          <Pressable onPress={() => setRenameOpen(true)} hitSlop={8}>
            <Icon name="settings" size={ICON_SIZES.md} color={palette.text} />
          </Pressable>
        }
      />

      {loading && !project ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle, marginBottom: SPACING.sm }]}>
            WORKSPACE TOOLS
          </Text>

          <View style={styles.grid}>
            {[
              {
                title: "Files",
                subtitle: "Browse, create & edit",
                icon: "folderOpen" as const,
                onPress: () =>
                  navigation.navigate("FileExplorer", {
                    projectId,
                    projectName: project?.name || "Project",
                  }),
              },
              {
                title: "AI Assistant",
                subtitle: "Ask, Build & Agent",
                icon: "ai" as const,
                onPress: () =>
                  navigation.navigate("MainTabs", {
                    screen: "AITab",
                    params: { projectId, projectName: project?.name || "Project" },
                  }),
              },
              {
                title: "Terminal",
                subtitle: "Docker sandbox shell",
                icon: "terminal" as const,
                onPress: () =>
                  navigation.navigate("Terminal", {
                    projectId,
                    projectName: project?.name || "Project",
                  }),
              },
              {
                title: "Live Preview",
                subtitle: "HTML, CSS & JS WebView",
                icon: "globe" as const,
                onPress: () =>
                  navigation.navigate("Preview", {
                    projectId,
                    projectName: project?.name || "Project",
                  }),
              },
              {
                title: "Source Control",
                subtitle: "Git status, commits & branches",
                icon: "gitCompare" as const,
                onPress: () =>
                  navigation.navigate("SourceControl", {
                    projectId,
                    projectName: project?.name || "Project",
                  }),
              },
              {
                title: "Search",
                subtitle: "Find text across the project",
                icon: "search" as const,
                onPress: () =>
                  navigation.navigate("ProjectSearch", {
                    projectId,
                    projectName: project?.name || "Project",
                  }),
              },
            ].map((tool) => (
              <Pressable
                key={tool.title}
                onPress={tool.onPress}
                style={[
                  styles.toolCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={[styles.toolIcon, { backgroundColor: palette.accentMuted }]}>
                  <Icon name={tool.icon} size={ICON_SIZES.lg} color={palette.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>{tool.title}</Text>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
                    {tool.subtitle}
                  </Text>
                </View>
                <Icon name="chevronRight" size={ICON_SIZES.md} color={palette.textSubtle} />
              </Pressable>
            ))}
          </View>

          {projectRecent.length > 0 ? (
            <>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: palette.textSubtle, marginTop: SPACING.xl, marginBottom: SPACING.sm },
                ]}
              >
                RECENT FILES IN THIS PROJECT
              </Text>
              <View style={{ gap: SPACING.sm }}>
                {projectRecent.map((file) => (
                  <Pressable
                    key={file.fileId}
                    onPress={() =>
                      navigation.navigate("CodeEditor", {
                        projectId,
                        projectName: project?.name || "Project",
                        fileId: file.fileId,
                        fileName: file.name,
                        filePath: file.path,
                      })
                    }
                    style={[
                      styles.recentRow,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Icon name="fileText" size={ICON_SIZES.md} color={palette.accent} />
                    <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                      {file.name}
                    </Text>
                    <Icon name="chevronRight" size={ICON_SIZES.sm} color={palette.textSubtle} />
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
        </ScrollView>
      )}

      <Modal visible={renameOpen} transparent animationType="fade" onRequestClose={() => setRenameOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.bgElevated, borderColor: palette.border },
            ]}
          >
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Project Settings</Text>
            <TextInput
              value={nextName}
              onChangeText={setNextName}
              placeholder="Project name"
              placeholderTextColor={palette.textSubtle}
              style={[
                styles.modalInput,
                { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text },
              ]}
            />
            <View style={{ flexDirection: "row", gap: SPACING.sm }}>
              <PrimaryButton
                label="Cancel"
                variant="secondary"
                onPress={() => setRenameOpen(false)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label="Save"
                onPress={() => void handleRename()}
                loading={savingName}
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
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: SPACING.lg },
  grid: { gap: SPACING.md },
  toolCard: {
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  toolIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  recentRow: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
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
  modalCard: {
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.xl,
    gap: SPACING.md,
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
