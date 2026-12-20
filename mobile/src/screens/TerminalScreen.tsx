import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { StackNavigation, StackRoute } from "../navigation/types";
import { io, Socket } from "socket.io-client";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { Icon, type IconName } from "../components/icons";
import { KeyboardAwareComposer } from "../components/KeyboardAwareComposer";
import { BottomWorkspaceNavigation } from "../components/BottomWorkspaceNavigation";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import { getTerminalBaseUrl } from "../constants/config";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { getActiveSessionId } from "../services/apiClient";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { stripAnsi } from "../utils/codeUtils";

type ConnectionState = "connecting" | "ready" | "exited" | "disconnected" | "error";

const MAX_OUTPUT_CHARS = 32_000;

/** Development-only connection diagnostics; never logs cookies or tokens. */
const diag = (...args: unknown[]) => {
  if (__DEV__) console.log("[terminal]", ...args);
};

interface Props {
  projectId?: string;
  projectName?: string;
  onBack?: () => void;
}

export function TerminalScreen({ projectId, projectName, onBack }: Props) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const { activeProject, recordActivity } = useWorkspace();
  const navigation = useNavigation<StackNavigation>();
  const route = useRoute<StackRoute<"Terminal">>();
  const targetProjectId = projectId || route.params?.projectId || activeProject?._id || "";
  const targetProjectName = projectName || route.params?.projectName || activeProject?.name || "Workspace";
  const sessionIndex = Math.max(1, Number(route.params?.sessionIndex) || 1);
  const handleGoBack = onBack || (navigation.canGoBack() ? () => navigation.goBack() : undefined);

  const [status, setStatus] = useState<ConnectionState>("connecting");
  const [output, setOutput] = useState("");
  const [command, setCommand] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);

  const socketRef = useRef<Socket | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const appendOutput = useCallback((chunk: string) => {
    const clean = stripAnsi(chunk);
    if (!clean) return;
    setOutput((prev) => {
      const combined = prev + clean;
      return combined.length > MAX_OUTPUT_CHARS
        ? combined.slice(combined.length - MAX_OUTPUT_CHARS)
        : combined;
    });
  }, []);

  const connectTerminal = useCallback(async () => {
    if (!targetProjectId) return;
    socketRef.current?.disconnect();
    socketRef.current = null;
    setStatus("connecting");
    setErrorMsg(null);
    setOutput("");

    const cookieId = await getActiveSessionId();
    const baseUrl = getTerminalBaseUrl();
    diag("connecting", baseUrl || "<no-url>", "session", cookieId ? "present" : "missing");
    const socket = io(baseUrl, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      withCredentials: true,
      extraHeaders: cookieId ? { Cookie: `session=${cookieId}` } : undefined,
      reconnectionAttempts: 3,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      diag("connected", socket.id);
      socket.emit("terminal:init", { projectId: targetProjectId, cols: 80, rows: 24 });
    });

    socket.on("terminal:ready", (payload: { sessionId?: string }) => {
      diag("terminal ready", payload?.sessionId ? "session" : "no-session-id");
      setSessionId(payload?.sessionId || null);
      setStatus("ready");
      recordActivity({
        kind: "terminal",
        title: "Terminal session started",
        detail: targetProjectName,
        projectId: targetProjectId,
        projectName: targetProjectName,
      });
    });

    socket.on("terminal:data", (payload: { data?: string } | string) => {
      const data = typeof payload === "string" ? payload : payload?.data || "";
      diag("data", data.length);
      appendOutput(data);
    });

    socket.on("terminal:error", (payload: { message?: string }) => {
      diag("terminal error", payload?.message || "unknown");
      setStatus("error");
      setErrorMsg(payload?.message || "Terminal error.");
    });

    socket.on("terminal:exit", (payload: { exitCode?: number }) => {
      setStatus("exited");
      appendOutput(`\n[Process exited with code ${payload?.exitCode ?? 0}]\n`);
    });

    socket.on("terminal:access-revoked", (payload: { message?: string }) => {
      setStatus("error");
      setErrorMsg(payload?.message || "Project access revoked.");
      socket.disconnect();
    });

    socket.on("connect_error", (err) => {
      diag("connect_error", err.message || "unknown");
      setStatus("error");
      setErrorMsg(err.message || "Could not connect to terminal service.");
    });

    socket.on("disconnect", (reason) => {
      diag("disconnected", reason);
      setStatus((curr) => (curr === "error" || curr === "exited" ? curr : "disconnected"));
    });
  }, [targetProjectId, targetProjectName, appendOutput, recordActivity]);

  useEffect(() => {
    void connectTerminal();
    return () => {
      if (socketRef.current) {
        socketRef.current.emit("terminal:close", { sessionId });
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [connectTerminal]);

  const writeRaw = useCallback((data: string) => {
    diag("write", status, data.length);
    if (!socketRef.current || status !== "ready") return;
    socketRef.current.emit("terminal:write", data);
  }, [status]);

  const handleSendCommand = useCallback(() => {
    const cmd = command;
    writeRaw(`${cmd}\r`);
    if (cmd.trim()) {
      setHistory((prev) => [cmd, ...prev.slice(0, 39)]);
    }
    setHistoryIndex(-1);
    setCommand("");
  }, [command, writeRaw]);

  const handleTerminate = useCallback(() => {
    socketRef.current?.emit("terminal:close", { sessionId });
    socketRef.current?.disconnect();
    setStatus("exited");
  }, [sessionId]);

  const handleHistoryUp = useCallback(() => {
    if (history.length === 0) return;
    const nextIdx = Math.min(historyIndex + 1, history.length - 1);
    setHistoryIndex(nextIdx);
    setCommand(history[nextIdx]);
  }, [history, historyIndex]);

  const handleHistoryDown = useCallback(() => {
    if (historyIndex <= 0) {
      setHistoryIndex(-1);
      setCommand("");
      return;
    }
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    setCommand(history[nextIdx]);
  }, [history, historyIndex]);

  if (!targetProjectId) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
        <ScreenHeader title="Terminal" onBack={handleGoBack} />
        <EmptyState
          icon="terminal"
          title="No active project"
          description="Open a project workspace to launch an isolated Docker terminal session."
        />
      </SafeAreaView>
    );
  }

  const badgeColor =
    status === "ready"
      ? palette.success
      : status === "error"
      ? palette.danger
      : palette.warning;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader
        title="Terminal"
        subtitle={`${targetProjectName} • ${status}${sessionIndex > 1 ? ` • T${sessionIndex}` : ""}`}
        onBack={handleGoBack}
        right={
          <>
            <Pressable
              onPress={() =>
                navigation.push("Terminal", {
                  projectId: targetProjectId,
                  projectName: targetProjectName,
                  sessionIndex: sessionIndex + 1,
                })
              }
              accessibilityLabel="New terminal session"
              hitSlop={8}
            >
              <Icon name="plus" size={ICON_SIZES.md} color={palette.text} />
            </Pressable>
            <View style={[styles.statusDot, { backgroundColor: badgeColor }]} />
            {status === "ready" ? (
              <Pressable
                onPress={handleTerminate}
                style={[styles.pillBtn, { borderColor: palette.danger }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>Stop</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void connectTerminal()}
                style={[styles.pillBtn, { borderColor: palette.accent }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>Reconnect</Text>
              </Pressable>
            )}
          </>
        }
      />

      {errorMsg ? (
        <View style={[styles.errorBanner, { backgroundColor: palette.surface, borderColor: palette.danger }]}>
          <Text style={[TYPOGRAPHY.caption, { color: palette.danger, flex: 1 }]}>{errorMsg}</Text>
          <Pressable onPress={() => void connectTerminal()}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      <KeyboardAwareComposer>
        <ScrollView
          ref={scrollRef}
          style={[styles.outputBox, { backgroundColor: palette.terminalBg }]}
          contentContainerStyle={styles.outputContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          onScroll={(event) => {
            const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
            setAtBottom(
              contentOffset.y + layoutMeasurement.height >= contentSize.height - 24,
            );
          }}
          scrollEventThrottle={16}
        >
          <Text selectable style={[TYPOGRAPHY.monoSm, styles.outputText, { color: palette.terminalText }]}>
            {output || (status === "connecting" ? "Starting isolated workspace container...\n" : "Ready.\n")}
          </Text>
        </ScrollView>

        {!atBottom ? (
          <Pressable
            onPress={() => scrollRef.current?.scrollToEnd({ animated: true })}
            accessibilityLabel="Scroll to bottom"
            style={({ pressed }) => [
              styles.scrollBottom,
              {
                backgroundColor: pressed ? palette.terminalBorder : palette.terminalSurface,
                borderColor: palette.terminalBorder,
              },
            ]}
          >
            <Icon name="arrowDown" size={ICON_SIZES.sm} color={palette.terminalText} />
          </Pressable>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          style={[
            styles.quickBarScroll,
            { backgroundColor: palette.terminalSurface, borderTopColor: palette.terminalBorder },
          ]}
          contentContainerStyle={styles.quickBar}
        >
          {([
            { label: "Ctrl+C", onPress: () => writeRaw("\x03") },
            { label: "Ctrl+D", onPress: () => writeRaw("\x04") },
            { label: "Esc", onPress: () => writeRaw("\x1b") },
            { label: "Tab", onPress: () => writeRaw("\t") },
            { icon: "arrowUp", label: "Previous command", onPress: handleHistoryUp },
            { icon: "arrowDown", label: "Next command", onPress: handleHistoryDown },
            { label: "Clear", onPress: () => setOutput("") },
          ] as { label?: string; icon?: IconName; onPress: () => void }[]).map((k) => (
            <Pressable
              key={k.label ?? k.icon}
              onPress={k.onPress}
              accessibilityLabel={k.label}
              style={({ pressed }) => [
                styles.quickKey,
                {
                  backgroundColor: pressed ? palette.terminalBorder : "rgba(255,255,255,0.06)",
                  borderColor: "rgba(255,255,255,0.10)",
                },
              ]}
            >
              {k.icon ? (
                <Icon name={k.icon} size={13} color={palette.terminalText} />
              ) : (
                <Text style={[TYPOGRAPHY.monoSm, styles.quickKeyText, { color: palette.terminalText }]}>
                  {k.label}
                </Text>
              )}
            </Pressable>
          ))}
        </ScrollView>

        <View
          style={[
            styles.inputRow,
            {
              backgroundColor: palette.terminalSurface,
              borderTopColor: palette.terminalBorder,
              paddingBottom: keyboardVisible ? SPACING.sm : Math.max(insets.bottom, SPACING.sm),
            },
          ]}
        >
          <Text style={[TYPOGRAPHY.mono, { color: palette.accent }]}>$</Text>
          <TextInput
            value={command}
            onChangeText={setCommand}
            onSubmitEditing={handleSendCommand}
            placeholder={status === "ready" ? "Enter command..." : "Terminal disconnected"}
            placeholderTextColor={palette.terminalMuted}
            editable={status === "ready"}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="send"
            style={[TYPOGRAPHY.monoSm, styles.cmdInput, { color: palette.terminalText }]}
          />
          <Pressable
            onPress={handleSendCommand}
            disabled={status !== "ready"}
            accessibilityLabel="Run command"
            style={({ pressed }) => [
              styles.runBtn,
              {
                backgroundColor:
                  status === "ready"
                    ? pressed
                      ? palette.accentHover
                      : palette.accent
                    : "rgba(255,255,255,0.08)",
              },
            ]}
          >
            <Icon
              name="enter"
              size={ICON_SIZES.sm}
              color={status === "ready" ? palette.onAccent : palette.terminalMuted}
            />
          </Pressable>
        </View>
      </KeyboardAwareComposer>

      <BottomWorkspaceNavigation
        active="terminal"
        onSelect={(panel) => {
          if (panel === "files") {
            navigation.navigate("FileExplorer", {
              projectId: targetProjectId,
              projectName: targetProjectName,
            });
          } else if (panel === "editor") {
            handleGoBack?.();
          } else if (panel === "ai") {
            navigation.navigate("MainTabs", {
              screen: "AITab",
              params: { projectId: targetProjectId, projectName: targetProjectName },
            });
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pillBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    padding: SPACING.sm,
    margin: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  outputBox: { flex: 1 },
  outputContent: { padding: SPACING.md, paddingBottom: SPACING.xl },
  outputText: { lineHeight: 19 },
  quickBarScroll: {
    maxHeight: 42,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  quickBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
  quickKey: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    minHeight: 28,
    minWidth: 32,
    borderRadius: RADIUS.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  quickKeyText: { fontSize: 11, lineHeight: 14 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cmdInput: {
    flex: 1,
    minHeight: 38,
    paddingVertical: 6,
  },
  runBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollBottom: {
    position: "absolute",
    right: SPACING.lg,
    bottom: 104,
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
