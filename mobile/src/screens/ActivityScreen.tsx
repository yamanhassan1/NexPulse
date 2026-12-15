import React, { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { ActivityEvent } from "../types/api";

type FilterKind = "all" | ActivityEvent["kind"];

const KIND_ICON: Record<ActivityEvent["kind"], keyof typeof Ionicons.glyphMap> = {
  project: "folder-outline",
  file: "document-text-outline",
  ai: "sparkles-outline",
  terminal: "terminal-outline",
};

export function ActivityScreen() {
  const { palette } = useTheme();
  const { activity, projects, projectsLoading, refreshProjects } = useWorkspace();
  const navigation = useNavigation<any>();
  const [filter, setFilter] = useState<FilterKind>("all");

  const combined = useMemo(() => {
    const projectEvents: ActivityEvent[] = projects.slice(0, 10).map((p) => ({
      id: `proj-${p._id}`,
      kind: "project",
      title: `Project synced: ${p.name}`,
      detail: p.description || "Workspace ready",
      timestamp: p.updatedAt || p.createdAt || new Date().toISOString(),
      projectId: p._id,
      projectName: p.name,
    }));

    const seen = new Set(activity.map((a) => a.id));
    const merged = [...activity, ...projectEvents.filter((p) => !seen.has(p.id))];
    merged.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return filter === "all" ? merged : merged.filter((item) => item.kind === filter);
  }, [activity, projects, filter]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader title="Activity" subtitle="Workspace, AI, file & terminal events" />

      <View style={[styles.filterBar, { borderBottomColor: palette.border, backgroundColor: palette.bgElevated }]}>
        {(["all", "project", "file", "ai", "terminal"] as FilterKind[]).map((kind) => {
          const active = filter === kind;
          return (
            <Pressable
              key={kind}
              onPress={() => setFilter(kind)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? palette.accentMuted : palette.surface,
                  borderColor: active ? palette.accent : palette.border,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.textMuted }]}>
                {kind === "all" ? "All" : kind.charAt(0).toUpperCase() + kind.slice(1)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={combined}
        keyExtractor={(item) => item.id}
        contentContainerStyle={combined.length === 0 ? styles.emptyContainer : styles.list}
        refreshControl={
          <RefreshControl
            refreshing={projectsLoading}
            onRefresh={() => void refreshProjects()}
            tintColor={palette.accent}
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon="pulse-outline"
            title="No activity yet"
            description="Open a project, edit files, run terminal commands, or chat with AI to see live activity."
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              if (item.projectId) {
                navigation.navigate("ProjectWorkspace", { projectId: item.projectId });
              }
            }}
            style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <View style={[styles.iconWrap, { backgroundColor: palette.accentMuted }]}>
              <Ionicons name={KIND_ICON[item.kind]} size={ICON_SIZES.md} color={palette.accent} />
            </View>
            <View style={styles.content}>
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>{item.title}</Text>
              <Text numberOfLines={2} style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
                {item.detail}
              </Text>
              <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle, marginTop: 2 }]}>
                {item.projectName ? `${item.projectName} • ` : ""}
                {new Date(item.timestamp).toLocaleTimeString()}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  filterBar: {
    flexDirection: "row",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  list: { padding: SPACING.lg, gap: SPACING.sm },
  emptyContainer: { flex: 1 },
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { flex: 1, gap: 2 },
});
