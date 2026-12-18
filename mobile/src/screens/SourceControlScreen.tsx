import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { Icon, type IconName } from "../components/icons";
import { useTheme } from "../contexts/ThemeContext";
import {
  abortGitMerge,
  checkoutGitBranch,
  commitGitChanges,
  createGitBranch,
  deleteGitBranch,
  deleteGitRemote,
  fetchGitRemote,
  getGitBranches,
  getGitDiff,
  getGitHistory,
  getGitRemotes,
  getGitStatus,
  initGitRepo,
  mergeGitBranch,
  pullGitRemote,
  pushGitRemote,
  resolveGitConflict,
  setGitRemote,
  stageGitPaths,
  unstageGitPaths,
  type GitBranch,
  type GitCommit,
  type GitRemote,
  type GitStatus,
  type GitStatusEntry,
} from "../services/sourceControlService";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";

const STATUS_COLOR: Record<string, "success" | "warning" | "danger" | "accent" | "muted"> = {
  added: "success",
  modified: "warning",
  deleted: "danger",
  renamed: "accent",
  conflicted: "danger",
  untracked: "muted",
};

export function SourceControlScreen() {
  const { palette } = useTheme();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const projectId: string = route.params?.projectId || "";
  const projectName: string = route.params?.projectName || "Project";

  const [status, setStatus] = useState<GitStatus | null>(null);
  const [history, setHistory] = useState<GitCommit[]>([]);
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [remotes, setRemotes] = useState<GitRemote[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [message, setMessage] = useState("");
  const [branchName, setBranchName] = useState("");
  const [remoteName, setRemoteName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [resolveTarget, setResolveTarget] = useState<GitStatusEntry | null>(null);
  const [diff, setDiff] = useState<{ path: string; text: string; truncated: boolean } | null>(null);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError("");
    try {
      const nextStatus = await getGitStatus(projectId);
      setStatus(nextStatus);
      const [nextHistory, nextBranches, nextRemotes] = await Promise.all([
        getGitHistory(projectId).catch(() => ({ commits: [] })),
        getGitBranches(projectId).catch(() => ({ branches: [] })),
        getGitRemotes(projectId).catch(() => ({ remotes: [] })),
      ]);
      setHistory(nextHistory.commits);
      setBranches(nextBranches.branches);
      setRemotes(nextRemotes.remotes);
    } catch (err) {
      setError((err as Error).message || "Could not load source control.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runAction = useCallback(
    async (key: string, action: () => Promise<unknown>) => {
      if (busy) return;
      setBusy(key);
      setError("");
      try {
        await action();
        await refresh();
      } catch (err) {
        setError((err as Error).message || "Source control action failed.");
      } finally {
        setBusy(null);
      }
    },
    [busy, refresh],
  );

  const toneColor = (tone: string) =>
    tone === "success"
      ? palette.success
      : tone === "warning"
        ? palette.warning
        : tone === "danger"
          ? palette.danger
          : tone === "accent"
            ? palette.accent
            : palette.textMuted;

  const openDiff = (entry: GitStatusEntry, staged: boolean) => {
    if (!projectId) return;
    setDiff({ path: entry.path, text: "Loading diff…", truncated: false });
    void getGitDiff(projectId, entry.path, staged)
      .then((result) => setDiff({ path: entry.path, text: result.diff || "(no diff)", truncated: result.truncated }))
      .catch((err) => setDiff({ path: entry.path, text: (err as Error).message, truncated: false }));
  };

  const saveRemote = () => {
    if (!remoteName.trim() || !remoteUrl.trim()) return;
    void runAction("remote-save", async () => {
      await setGitRemote(projectId, remoteName.trim(), remoteUrl.trim());
      setRemoteName("");
      setRemoteUrl("");
      setNotice("Remote saved.");
    });
  };

  const removeRemote = (name: string) => {
    Alert.alert("Remove remote", `Remove remote "${name}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void runAction(`remote-remove-${name}`, async () => {
            await deleteGitRemote(projectId, name);
            setNotice("Remote removed.");
          }),
      },
    ]);
  };

  const runRemote = (kind: "fetch" | "pull" | "push", name: string) => {
    void runAction(`${kind}-${name}`, async () => {
      if (kind === "fetch") await fetchGitRemote(projectId, name);
      else if (kind === "pull") await pullGitRemote(projectId, name);
      else await pushGitRemote(projectId, name);
      setNotice(`${kind.charAt(0).toUpperCase()}${kind.slice(1)} completed for ${name}.`);
    });
  };

  const resolveStrategy = (strategy: "ours" | "theirs" | "both") => {
    const entry = resolveTarget;
    if (!entry) return;
    setResolveTarget(null);
    void runAction(`resolve-${entry.path}`, async () => {
      const result = await resolveGitConflict(projectId, entry.path, strategy);
      setNotice(`Resolved ${entry.path} (${strategy}). ${result.remainingConflicts} remaining.`);
    });
  };

  const markResolved = () => {
    const entry = resolveTarget;
    if (!entry) return;
    setResolveTarget(null);
    void runAction(`stage-${entry.path}`, async () => {
      await stageGitPaths(projectId, [entry.path]);
      setNotice(`Marked ${entry.path} resolved.`);
    });
  };

  const renderGroup = (
    title: string,
    entries: GitStatusEntry[],
    action: { icon: IconName; label: string; onPress: (entry: GitStatusEntry) => Promise<unknown> } | null,
    staged = false,
  ) => {
    if (entries.length === 0) return null;
    return (
      <View style={styles.group}>
        <View style={styles.groupHeader}>
          <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
            {title.toUpperCase()} ({entries.length})
          </Text>
          {action ? (
            <Pressable
              onPress={() => void runAction(`${title}-all`, () => Promise.all(entries.map((entry) => action.onPress(entry))))}
              accessibilityLabel={`${action.label} all`}
              hitSlop={8}
            >
              <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>{action.label} all</Text>
            </Pressable>
          ) : null}
        </View>
        {entries.map((entry) => (
          <Pressable
            key={`${title}-${entry.path}`}
            onPress={() => openDiff(entry, staged)}
            style={[styles.fileRow, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <View
              style={[
                styles.statusBadge,
                { borderColor: toneColor(STATUS_COLOR[entry.status] || "muted") },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: toneColor(STATUS_COLOR[entry.status] || "muted") },
                ]}
              >
                {(entry.status || "modified").charAt(0).toUpperCase()}
              </Text>
            </View>
            <Text numberOfLines={1} style={[TYPOGRAPHY.body, { color: palette.text, flex: 1 }]}>
              {entry.path}
            </Text>
            {action ? (
              <Pressable
                onPress={() => void runAction(`${title}-${entry.path}`, () => action.onPress(entry))}
                hitSlop={8}
                accessibilityLabel={`${action.label} ${entry.path}`}
              >
                <Icon name={action.icon} size={ICON_SIZES.sm} color={palette.textMuted} />
              </Pressable>
            ) : null}
          </Pressable>
        ))}
      </View>
    );
  };

  if (!projectId) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
        <ScreenHeader title="Source Control" onBack={() => navigation.goBack()} />
        <EmptyState icon="gitCompare" title="No project selected" description="Open a project first." />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader
        title="Source Control"
        subtitle={projectName}
        onBack={() => navigation.goBack()}
        right={
          <Pressable onPress={() => void refresh()} hitSlop={8} accessibilityLabel="Refresh source control">
            <Icon name="refresh" size={ICON_SIZES.md} color={palette.text} />
          </Pressable>
        }
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={palette.accent} />
        }
      >
        {error ? (
          <View style={[styles.errorBox, { borderColor: palette.danger, backgroundColor: palette.surface }]}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>{error}</Text>
          </View>
        ) : null}

        {notice ? (
          <Text style={[TYPOGRAPHY.micro, { color: palette.success }]}>{notice}</Text>
        ) : null}

        {loading && !status ? (
          <View style={styles.center}>
            <ActivityIndicator color={palette.accent} />
          </View>
        ) : !status?.initialized ? (
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>No repository yet</Text>
            <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>
              Initialize Git for this project to track changes, stage files and commit.
            </Text>
            <PrimaryButton
              label={busy === "init" ? "Initializing…" : "Initialize Repository"}
              loading={busy === "init"}
              onPress={() => void runAction("init", () => initGitRepo(projectId))}
            />
          </View>
        ) : (
          <>
            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <View style={styles.branchRow}>
                <Icon name="gitCompare" size={ICON_SIZES.md} color={palette.accent} />
                <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                  {status.branch || "main"}
                </Text>
                {status.ahead ? <Text style={[TYPOGRAPHY.micro, { color: palette.success }]}>↑{status.ahead}</Text> : null}
                {status.behind ? <Text style={[TYPOGRAPHY.micro, { color: palette.warning }]}>↓{status.behind}</Text> : null}
                <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                  {status.clean ? "clean" : `${status.staged.length + status.unstaged.length + status.untracked.length + status.conflicted.length} changes`}
                </Text>
              </View>
            </View>

            {status.clean ? (
              <EmptyState icon="checkCircle" title="Working tree clean" description="No pending changes in this project." />
            ) : null}

            {renderGroup("Conflicts", status.conflicted, {
              icon: "gitMerge",
              label: "Resolve",
              onPress: async (entry) => {
                setResolveTarget(entry);
              },
            })}
            {status.conflicted.length > 0 ? (
              <PrimaryButton
                label="Abort Merge"
                variant="secondary"
                loading={busy === "abort-merge"}
                onPress={() => void runAction("abort-merge", () => abortGitMerge(projectId))}
              />
            ) : null}
            {renderGroup("Staged", status.staged, {
              icon: "minus",
              label: "Unstage",
              onPress: (entry) => unstageGitPaths(projectId, [entry.path]),
            }, true)}
            {renderGroup("Changes", status.unstaged, {
              icon: "plus",
              label: "Stage",
              onPress: (entry) => stageGitPaths(projectId, [entry.path]),
            })}
            {renderGroup("Untracked", status.untracked, {
              icon: "plus",
              label: "Stage",
              onPress: (entry) => stageGitPaths(projectId, [entry.path]),
            })}

            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>COMMIT MESSAGE</Text>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="Describe your changes..."
                placeholderTextColor={palette.textSubtle}
                multiline
                style={[
                  styles.input,
                  { color: palette.text, backgroundColor: palette.bgElevated, borderColor: palette.border },
                ]}
              />
              <PrimaryButton
                label="Commit Staged Changes"
                loading={busy === "commit"}
                disabled={!message.trim() || status.staged.length === 0}
                onPress={() =>
                  void runAction("commit", async () => {
                    await commitGitChanges(projectId, message.trim());
                    setMessage("");
                  })
                }
              />
            </View>

            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>BRANCHES</Text>
              {branches.map((branch) => (
                <Pressable
                  key={branch.name}
                  onPress={() => {
                    if (branch.current) return;
                    Alert.alert(
                      "Switch branch",
                      `Check out "${branch.name}"? The working tree must be clean.`,
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Switch",
                          onPress: () =>
                            void runAction(`checkout-${branch.name}`, () =>
                              checkoutGitBranch(projectId, branch.name),
                            ),
                        },
                      ],
                    );
                  }}
                  style={styles.branchItem}
                >
                  <Icon
                    name={branch.current ? "checkCircle" : "gitCompare"}
                    size={ICON_SIZES.sm}
                    color={branch.current ? palette.accent : palette.textMuted}
                  />
                  <Text style={[TYPOGRAPHY.body, { color: palette.text, flex: 1 }]}>{branch.name}</Text>
                  {!branch.current ? (
                    <>
                      <Pressable
                        onPress={() =>
                          Alert.alert(
                            "Merge branch",
                            `Merge "${branch.name}" into the current branch?`,
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Merge",
                                onPress: () =>
                                  void runAction(`merge-${branch.name}`, () =>
                                    mergeGitBranch(projectId, branch.name),
                                  ),
                              },
                            ],
                          )
                        }
                        hitSlop={8}
                        accessibilityLabel={`Merge branch ${branch.name}`}
                      >
                        <Icon name="gitMerge" size={ICON_SIZES.sm} color={palette.textMuted} />
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          Alert.alert("Delete branch", `Delete "${branch.name}"?`, [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Delete",
                              style: "destructive",
                              onPress: () =>
                                void runAction(`delete-${branch.name}`, () => deleteGitBranch(projectId, branch.name)),
                            },
                          ])
                        }
                        hitSlop={8}
                        accessibilityLabel={`Delete branch ${branch.name}`}
                      >
                        <Icon name="trash" size={ICON_SIZES.sm} color={palette.danger} />
                      </Pressable>
                    </>
                  ) : null}
                </Pressable>
              ))}
              <View style={styles.branchCreate}>
                <TextInput
                  value={branchName}
                  onChangeText={setBranchName}
                  placeholder="new-branch-name"
                  placeholderTextColor={palette.textSubtle}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    styles.flex,
                    { color: palette.text, backgroundColor: palette.bgElevated, borderColor: palette.border },
                  ]}
                />
                <PrimaryButton
                  label="Create"
                  variant="secondary"
                  disabled={!branchName.trim()}
                  loading={busy === "create-branch"}
                  onPress={() =>
                    void runAction("create-branch", async () => {
                      await createGitBranch(projectId, branchName.trim());
                      setBranchName("");
                    })
                  }
                />
              </View>
            </View>

            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>REMOTES</Text>
              {remotes.length === 0 ? (
                <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>
                  No remote configured. Add an https:// repository URL.
                </Text>
              ) : (
                remotes.map((remote) => (
                  <View key={remote.name} style={{ gap: 4 }}>
                    <View style={styles.branchItem}>
                      <Icon name="cloudUpload" size={ICON_SIZES.sm} color={palette.accent} />
                      <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text, flex: 1 }]}>
                        {remote.name}
                      </Text>
                      <Pressable
                        onPress={() => {
                          setRemoteName(remote.name);
                          setRemoteUrl(remote.url);
                        }}
                        hitSlop={8}
                        accessibilityLabel={`Edit remote ${remote.name}`}
                      >
                        <Icon name="pencil" size={ICON_SIZES.sm} color={palette.textMuted} />
                      </Pressable>
                      <Pressable
                        onPress={() => removeRemote(remote.name)}
                        hitSlop={8}
                        accessibilityLabel={`Remove remote ${remote.name}`}
                      >
                        <Icon name="trash" size={ICON_SIZES.sm} color={palette.danger} />
                      </Pressable>
                    </View>
                    <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                      {remote.url}
                    </Text>
                    <View style={styles.branchCreate}>
                      {([
                        { kind: "fetch", label: "Fetch" },
                        { kind: "pull", label: "Pull" },
                        { kind: "push", label: "Push" },
                      ] as { kind: "fetch" | "pull" | "push"; label: string }[]).map((item) => (
                        <Pressable
                          key={item.kind}
                          onPress={() => runRemote(item.kind, remote.name)}
                          disabled={Boolean(busy)}
                          accessibilityLabel={`${item.label} ${remote.name}`}
                          style={[
                            styles.chip,
                            { borderColor: palette.border, opacity: busy ? 0.5 : 1 },
                          ]}
                        >
                          {busy === `${item.kind}-${remote.name}` ? (
                            <ActivityIndicator size="small" color={palette.accent} />
                          ) : (
                            <Text style={[TYPOGRAPHY.micro, { color: palette.text }]}>
                              {item.label}
                            </Text>
                          )}
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))
              )}
              <TextInput
                value={remoteName}
                onChangeText={setRemoteName}
                placeholder="remote name (e.g. origin)"
                placeholderTextColor={palette.textSubtle}
                autoCapitalize="none"
                style={[
                  styles.input,
                  { color: palette.text, backgroundColor: palette.bgElevated, borderColor: palette.border },
                ]}
              />
              <TextInput
                value={remoteUrl}
                onChangeText={setRemoteUrl}
                placeholder="https://host/owner/repo.git"
                placeholderTextColor={palette.textSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  { color: palette.text, backgroundColor: palette.bgElevated, borderColor: palette.border },
                ]}
              />
              <PrimaryButton
                label="Save Remote"
                variant="secondary"
                disabled={!remoteName.trim() || !remoteUrl.trim()}
                loading={busy === "remote-save"}
                onPress={saveRemote}
              />
            </View>

            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>HISTORY</Text>
              {history.length === 0 ? (
                <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>No commits yet.</Text>
              ) : (
                history.map((commit) => (
                  <View key={commit.hash} style={styles.commitRow}>
                    <Text style={[TYPOGRAPHY.mono, { color: palette.accent, fontSize: 11 }]}>{commit.shortHash}</Text>
                    <View style={styles.flex}>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.text }]}>
                        {commit.subject}
                      </Text>
                      <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {commit.author} · {new Date(commit.timestamp * 1000).toLocaleString()}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>

      <Modal
        visible={Boolean(resolveTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setResolveTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Resolve conflict</Text>
            <Text numberOfLines={2} style={[TYPOGRAPHY.mono, { color: palette.textMuted }]}>
              {resolveTarget?.path}
            </Text>
            {([
              { label: "Keep current branch", onPress: () => resolveStrategy("ours") },
              { label: "Keep incoming branch", onPress: () => resolveStrategy("theirs") },
              { label: "Keep both", onPress: () => resolveStrategy("both") },
              { label: "Mark resolved (after manual edit)", onPress: markResolved },
            ]).map((option) => (
              <Pressable
                key={option.label}
                onPress={option.onPress}
                style={[styles.menuRow, { borderColor: palette.border, backgroundColor: palette.surface }]}
              >
                <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>{option.label}</Text>
              </Pressable>
            ))}
            <PrimaryButton
              label="Cancel"
              variant="secondary"
              onPress={() => setResolveTarget(null)}
            />
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(diff)} transparent animationType="slide" onRequestClose={() => setDiff(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setDiff(null)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text numberOfLines={1} style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
              {diff?.path}
            </Text>
            <ScrollView horizontal>
              <ScrollView style={styles.diffScroll}>
                <Text style={[TYPOGRAPHY.mono, { color: palette.text, fontSize: 11 }]}>
                  {diff?.text}
                </Text>
              </ScrollView>
            </ScrollView>
            {diff?.truncated ? (
              <Text style={[TYPOGRAPHY.micro, { color: palette.warning }]}>Diff truncated.</Text>
            ) : null}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xxxl },
  center: { padding: SPACING.xxxl, alignItems: "center" },
  card: { borderRadius: RADIUS.lg, borderWidth: 1, padding: SPACING.lg, gap: SPACING.sm },
  errorBox: { borderRadius: RADIUS.md, borderWidth: 1, padding: SPACING.md },
  branchRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  group: { gap: SPACING.xs },
  groupHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: SPACING.xs },
  fileRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.sm },
  statusBadge: { width: 22, height: 22, borderRadius: RADIUS.sm, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  input: { borderWidth: 1, borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, minHeight: 44, fontFamily: FONTS.sans.regular },
  branchItem: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, paddingVertical: 4 },
  branchCreate: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  chip: {
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    minWidth: 56,
    alignItems: "center",
  },
  modalCard: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: SPACING.lg,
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
  commitRow: { flexDirection: "row", gap: SPACING.sm, alignItems: "flex-start", paddingVertical: 4 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  modalSheet: { borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, borderTopWidth: 1, padding: SPACING.lg, gap: SPACING.sm, maxHeight: "85%" },
  diffScroll: { maxHeight: 420 },
});
