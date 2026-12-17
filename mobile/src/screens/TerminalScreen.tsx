import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute } from "@react-navigation/native";
import { io, Socket } from "socket.io-client";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { Icon, type IconName } from "../components/icons";
import { getTerminalBaseUrl } from "../constants/config";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { getActiveSessionId } from "../services/apiClient";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { stripAnsi } from "../utils/codeUtils";

type ConnectionState = "connecting" | "ready" | "exited" | "disconnected" | "error";

const MAX_OUTPUT_CHARS = 32_000;

interface Props {
  projectId?: string;
  projectName?: string;
  onBack?: () => void;
}

export function TerminalScreen({ projectId, projectName, onBack }: Props) {
  const { palette } = useTheme();
  const { activeProject, recordActivity } = useWorkspace();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const targetProjectId = projectId || route.params?.projectId || activeProject?._id || "";
  const targetProjectName = projectName || route.params?.projectName || activeProject?.name || "Workspace";
  const handleGoBack = onBack || (navigation.canGoBack() ? () => navigation.goBack() : undefined);

  const [status, setStatus] = useState<ConnectionState>("connecting");
  const [output, setOutput] = useState("");
  const [command, setCommand] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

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
    const socket = io(baseUrl, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
      withCredentials: true,
      extraHeaders: cookieId ? { Cookie: `session=${cookieId}` } : undefined,
      reconnectionAttempts: 3,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("terminal:init", { projectId: targetProjectId, cols: 80, rows: 24 });
    });

    socket.on("terminal:ready", (payload: { sessionId?: string }) => {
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
      appendOutput(data);
    });

    socket.on("terminal:error", (payload: { message?: string }) => {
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
      setStatus("error");
      setErrorMsg(err.message || "Could not connect to terminal service.");
    });

    socket.on("disconnect", () => {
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
    if (!socketRef.current || status !== "ready") return;
    socketRef.current.emit("terminal:write", { data });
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
        subtitle={`${targetProjectName} • ${status}`}
        onBack={handleGoBack}
        right={
          <>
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

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={[styles.outputBox, { backgroundColor: palette.codeBg }]}
          contentContainerStyle={styles.outputContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          <Text selectable style={[TYPOGRAPHY.mono, { color: palette.codeText }]}>
            {output || (status === "connecting" ? "Starting isolated workspace container...\n" : "Ready.\n")}
          </Text>
        </ScrollView>

        <View style={[styles.quickBar, { backgroundColor: palette.bgElevated, borderTopColor: palette.border }]}>
          {([
            { label: "Ctrl+C", onPress: () => writeRaw("\x03") },
            { label: "Tab", onPress: () => writeRaw("\t") },
            { icon: "arrowUp", onPress: handleHistoryUp },
            { icon: "arrowDown", onPress: handleHistoryDown },
            { label: "Clear", onPress: () => setOutput("") },
          ] as { label?: string; icon?: IconName; onPress: () => void }[]).map((k) => (
            <Pressable
              key={k.label ?? k.icon}
              onPress={k.onPress}
              style={[styles.quickKey, { backgroundColor: palette.surface, borderColor: palette.border }]}
            >
              {k.icon ? (
                <Icon name={k.icon} size={ICON_SIZES.sm} color={palette.text} />
              ) : (
                <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>{k.label}</Text>
              )}
            </Pressable>
          ))}
        </View>

        <View style={[styles.inputRow, { backgroundColor: palette.bgElevated, borderTopColor: palette.border }]}>
          <Text style={[TYPOGRAPHY.mono, { color: palette.accent }]}>$</Text>
          <TextInput
            value={command}
            onChangeText={setCommand}
            onSubmitEditing={handleSendCommand}
            placeholder={status === "ready" ? "Enter command..." : "Terminal disconnected"}
            placeholderTextColor={palette.textSubtle}
            editable={status === "ready"}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="send"
            style={[TYPOGRAPHY.mono, styles.cmdInput, { color: palette.text }]}
          />
          <Pressable
            onPress={handleSendCommand}
            disabled={status !== "ready"}
            accessibilityLabel="Run command"
            style={[
              styles.runBtn,
              { backgroundColor: status === "ready" ? palette.accent : palette.surfaceSubtle },
            ]}
          >
            <Icon
              name="enter"
              size={ICON_SIZES.sm}
              color={status === "ready" ? palette.onAccent : palette.textSubtle}
            />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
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
  outputContent: { padding: SPACING.md },
  quickBar: {
    flexDirection: "row",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  quickKey: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cmdInput: {
    flex: 1,
    minHeight: 38,
  },
  runBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
