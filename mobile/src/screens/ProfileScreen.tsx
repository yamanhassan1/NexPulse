import React, { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { ThemePickerModal } from "../components/ThemePickerModal";
import { Icon } from "../components/icons";
import { getApiBaseUrl, setRuntimeApiBaseUrl } from "../constants/config";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import {
  clearPreference,
  clampEditorFontSize,
  MAX_EDITOR_FONT_SIZE,
  MIN_EDITOR_FONT_SIZE,
  PREF_KEYS,
  readAiDefaultMode,
  readEditorFontSize,
  writeJsonPreference,
  writeStringPreference,
} from "../services/preferences";
import { setStoredGatewayUrl } from "../services/secureSession";
import { normalizeGatewayUrl } from "../utils/codeUtils";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY, type ThemeMode } from "../theme/tokens";
import type { AiMode } from "../types/api";

type DefaultMode = "auto" | AiMode;

const DEFAULT_MODES: { id: DefaultMode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "ask", label: "Ask" },
  { id: "build", label: "Build" },
  { id: "agent", label: "Agent" },
];

export function ProfileScreen() {
  const { user, logout } = useAuth();
  const { mode, palette, setMode, theme } = useTheme();
  const [gatewayUrl, setGatewayUrl] = useState(() => getApiBaseUrl());
  const [savingUrl, setSavingUrl] = useState(false);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const [defaultMode, setDefaultMode] = useState<DefaultMode>("auto");

  useEffect(() => {
    let active = true;
    void (async () => {
      const storedFont = await readEditorFontSize();
      if (!active) return;
      setFontSize(storedFont);
      const storedMode = await readAiDefaultMode();
      if (!active) return;
      setDefaultMode(storedMode ?? "auto");
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveGatewayUrl = async () => {
    const normalized = normalizeGatewayUrl(gatewayUrl);
    if (!normalized) {
      Alert.alert("Invalid URL", "Enter a valid http:// or https:// gateway URL.");
      return;
    }
    setSavingUrl(true);
    try {
      if (!setRuntimeApiBaseUrl(normalized)) {
        Alert.alert(
          "Not allowed",
          "This build only accepts an https:// gateway URL.",
        );
        return;
      }
      await setStoredGatewayUrl(normalized);
      Alert.alert("Saved", `Gateway URL set to ${normalized}`);
    } finally {
      setSavingUrl(false);
    }
  };

  const changeFontSize = async (delta: number) => {
    const next = clampEditorFontSize(fontSize + delta);
    setFontSize(next);
    await writeJsonPreference(PREF_KEYS.editorFontSize, next);
  };

  const changeDefaultMode = async (next: DefaultMode) => {
    setDefaultMode(next);
    if (next === "auto") {
      await clearPreference(PREF_KEYS.aiDefaultMode);
    } else {
      await writeStringPreference(PREF_KEYS.aiDefaultMode, next);
    }
  };

  const handleLogout = () => {
    Alert.alert("Sign Out", "End your current NexPulse session on this device?", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign Out", style: "destructive", onPress: () => void logout() },
    ]);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader title="Profile & Settings" />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.profileHeader}>
          <View style={[styles.avatar, { backgroundColor: palette.accentMuted, borderColor: palette.accent }]}>
            <Text style={[TYPOGRAPHY.titleSm, { color: palette.accent }]}>
              {(user?.name || user?.email || "N").charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={styles.flex}>
            <Text numberOfLines={1} style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
              {user?.name || "NexPulse Developer"}
            </Text>
            <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
              {user?.email || "Authenticated session"}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[TYPOGRAPHY.section, styles.sectionLabel, { color: palette.textSubtle }]}>
            APPEARANCE
          </Text>
          <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.borderSubtle }]}>
            <Pressable
              onPress={() => setThemePickerOpen(true)}
              style={({ pressed }) => [
                styles.themeEntry,
                {
                  borderBottomColor: palette.separator,
                  backgroundColor: pressed ? palette.surfacePressed : "transparent",
                },
              ]}
              accessibilityLabel="Choose theme"
            >
              <View
                style={[
                  styles.swatch,
                  { backgroundColor: theme.palette.bg, borderColor: theme.palette.border },
                ]}
              >
                <View style={[styles.swatchSide, { backgroundColor: theme.palette.surfaceSubtle }]} />
                <View style={[styles.swatchDot, { backgroundColor: theme.palette.accent }]} />
              </View>
              <View style={styles.flex}>
                <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>{theme.name}</Text>
                <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                  {theme.description}
                </Text>
              </View>
              <Icon name="chevronRight" size={ICON_SIZES.sm} color={palette.textSubtle} />
            </Pressable>
            <View style={styles.groupPad}>
              <View style={styles.themeRow}>
                {(["dark", "light", "system"] as ThemeMode[]).map((opt) => {
                  const active = mode === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => void setMode(opt)}
                      style={({ pressed }) => [
                        styles.themeChip,
                        {
                          backgroundColor: active
                            ? palette.accentMuted
                            : pressed
                              ? palette.surfacePressed
                              : palette.bgElevated,
                          borderColor: active ? palette.accent : palette.borderSubtle,
                        },
                      ]}
                    >
                      <Icon
                        name={opt === "dark" ? "moon" : opt === "light" ? "sun" : "smartphone"}
                        size={13}
                        color={active ? palette.accent : palette.textMuted}
                      />
                      <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.text }]}>
                        {opt.charAt(0).toUpperCase() + opt.slice(1)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[TYPOGRAPHY.section, styles.sectionLabel, { color: palette.textSubtle }]}>
            EDITOR
          </Text>
          <View style={[styles.group, styles.groupPad, { backgroundColor: palette.surface, borderColor: palette.borderSubtle }]}>
            <View style={styles.settingRow}>
              <View style={styles.flex}>
                <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>Font size</Text>
                <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                  JetBrains Mono editor scale on this device
                </Text>
              </View>
              <View style={[styles.stepper, { borderColor: palette.borderSubtle, backgroundColor: palette.bgElevated }]}>
                <Pressable
                  onPress={() => void changeFontSize(-1)}
                  disabled={fontSize <= MIN_EDITOR_FONT_SIZE}
                  style={styles.stepBtn}
                  accessibilityLabel="Decrease editor font size"
                >
                  <Icon
                    name="minus"
                    size={ICON_SIZES.sm}
                    color={fontSize <= MIN_EDITOR_FONT_SIZE ? palette.textDisabled : palette.text}
                  />
                </Pressable>
                <Text style={[TYPOGRAPHY.monoSm, { color: palette.text, minWidth: 26, textAlign: "center", fontVariant: ["tabular-nums"] }]}>
                  {fontSize}
                </Text>
                <Pressable
                  onPress={() => void changeFontSize(1)}
                  disabled={fontSize >= MAX_EDITOR_FONT_SIZE}
                  style={styles.stepBtn}
                  accessibilityLabel="Increase editor font size"
                >
                  <Icon
                    name="plus"
                    size={ICON_SIZES.sm}
                    color={fontSize >= MAX_EDITOR_FONT_SIZE ? palette.textDisabled : palette.text}
                  />
                </Pressable>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[TYPOGRAPHY.section, styles.sectionLabel, { color: palette.textSubtle }]}>
            AI ASSISTANT
          </Text>
          <View style={[styles.group, styles.groupPad, { backgroundColor: palette.surface, borderColor: palette.borderSubtle }]}>
            <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>Default mode</Text>
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              Auto detects intent from your prompt. Pick a mode to override until you switch back.
            </Text>
            <View style={styles.themeRow}>
              {DEFAULT_MODES.map((item) => {
                const active = defaultMode === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => void changeDefaultMode(item.id)}
                    style={({ pressed }) => [
                      styles.themeChip,
                      {
                        backgroundColor: active
                          ? palette.accentMuted
                          : pressed
                            ? palette.surfacePressed
                            : palette.bgElevated,
                        borderColor: active ? palette.accent : palette.borderSubtle,
                      },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.text }]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[TYPOGRAPHY.section, styles.sectionLabel, { color: palette.textSubtle }]}>
            GATEWAY & SECURITY
          </Text>
          <View style={[styles.group, styles.groupPad, { backgroundColor: palette.surface, borderColor: palette.borderSubtle }]}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.textMuted }]}>
              Session tokens are stored in device SecureStore. Configure the API Gateway URL for emulator or LAN testing.
            </Text>
            <TextInput
              value={gatewayUrl}
              onChangeText={setGatewayUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="http://10.0.2.2:8000"
              placeholderTextColor={palette.textSubtle}
              style={[
                styles.urlInput,
                TYPOGRAPHY.monoSm,
                { color: palette.text, backgroundColor: palette.bgElevated, borderColor: palette.borderSubtle },
              ]}
            />
            <PrimaryButton
              label="Update Gateway URL"
              variant="secondary"
              size="sm"
              loading={savingUrl}
              onPress={() => void handleSaveGatewayUrl()}
            />
          </View>
        </View>

        <View style={styles.aboutRow}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
            NexPulse Mobile 1.0.0 · Cloud IDE Companion
          </Text>
        </View>

        <PrimaryButton label="Sign Out" variant="danger" onPress={handleLogout} />
      </ScrollView>

      <ThemePickerModal visible={themePickerOpen} onClose={() => setThemePickerOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  container: { padding: SPACING.lg, paddingBottom: SPACING.xxxl, gap: SPACING.lg },
  profileHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: 2,
    paddingVertical: SPACING.xs,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  section: { gap: SPACING.xs },
  sectionLabel: { paddingHorizontal: 2 },
  group: {
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  groupPad: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  themeEntry: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  swatch: {
    width: 38,
    height: 28,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  swatchSide: { position: "absolute", left: 0, top: 0, bottom: 0, width: 12 },
  swatchDot: { position: "absolute", right: 6, top: 6, width: 7, height: 7, borderRadius: 4 },
  themeRow: {
    flexDirection: "row",
    gap: 6,
  },
  themeChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    overflow: "hidden",
  },
  stepBtn: { paddingHorizontal: SPACING.sm, paddingVertical: 6 },
  urlInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
  },
  aboutRow: { alignItems: "center", paddingTop: SPACING.xs },
});
