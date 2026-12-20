import React, { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import type { TabNavigation } from "../navigation/types";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { Chip } from "../components/Chip";
import { Icon, type IconName } from "../components/icons";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { ActivityEvent } from "../types/api";

type FilterKind = "all" | ActivityEvent["kind"];

const KIND_ICON: Record<ActivityEvent["kind"], IconName> = {
  project: "folder",
  file: "fileText",
  ai: "ai",
  terminal: "terminal",
};

export function ActivityScreen() {
  const { palette } = useTheme();
  const { activity, projects, projectsLoading, refreshProjects } = useWorkspace();
  const navigation = useNavigation<TabNavigation<"ActivityTab">>();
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

      <View style={[styles.filterBar, { borderBottomColor: palette.separator, backgroundColor: palette.surfaceSubtle }]}>
        {(["all", "project", "file", "ai", "terminal"] as FilterKind[]).map((kind) => {
          const active = filter === kind;
          return (
            <Chip
              key={kind}
              label={kind === "all" ? "All" : kind === "ai" ? "AI" : kind.charAt(0).toUpperCase() + kind.slice(1)}
              active={active}
              onPress={() => setFilter(kind)}
            />
          );
        })}
      </View>

      <FlatList
        data={combined}
        keyExtractor={(item) => item.id}
        contentContainerStyle={combined.length === 0 ? styles.emptyContainer : styles.list}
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
            icon="activity"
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
            style={({ pressed }) => [
              styles.row,
              { backgroundColor: pressed && item.projectId ? palette.surfacePressed : "transparent" },
            ]}
          >
            <View style={[styles.iconWrap, { backgroundColor: palette.accentSoft }]}>
              <Icon name={KIND_ICON[item.kind]} size={15} color={palette.accent} />
            </View>
            <View style={styles.content}>
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>{item.title}</Text>
              <Text numberOfLines={2} style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
                {item.detail}
              </Text>
              <Text style={[TYPOGRAPHY.micro, styles.meta, { color: palette.textSubtle, marginTop: 2 }]}>
                {item.projectName ? `${item.projectName} · ` : ""}
                {new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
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
  list: { paddingBottom: SPACING.xxxl },
  emptyContainer: { flex: 1 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  content: { flex: 1, gap: 2 },
  meta: { fontVariant: ["tabular-nums"] },
});
