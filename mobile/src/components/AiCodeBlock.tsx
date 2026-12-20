import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useTheme } from "../contexts/ThemeContext";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon } from "./icons";

interface Props {
  code: string;
  language?: string;
  /** Present only when the user has an active editor file to receive it. */
  onInsert?: (code: string) => void;
}

/**
 * AI code block: language identity, line count, copy and (when an editor file
 * is active) insert-into-editor, with horizontally scrollable monospace code.
 */
export function AiCodeBlock({ code, language, onInsert }: Props) {
  const { palette } = useTheme();
  const [copied, setCopied] = useState(false);
  const lineCount = useMemo(() => String(code ?? "").split("\n").length, [code]);

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable; text remains selectable */
    }
  };

  return (
    <View
      style={[
        styles.block,
        { backgroundColor: palette.codeBg, borderColor: palette.border },
      ]}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: palette.surface, borderBottomColor: palette.border },
        ]}
      >
        <Text style={[TYPOGRAPHY.micro, styles.language, { color: palette.textSubtle }]}>
          {(language || "code").toUpperCase()}
        </Text>
        <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
          {lineCount} {lineCount === 1 ? "line" : "lines"}
        </Text>
        <View style={styles.spacer} />
        <Pressable
          onPress={() => void copy()}
          accessibilityRole="button"
          accessibilityLabel={copied ? "Code copied" : "Copy code"}
          hitSlop={8}
          style={styles.action}
        >
          <Icon
            name={copied ? "check" : "copy"}
            size={12}
            color={copied ? palette.success : palette.textMuted}
          />
          <Text
            style={[
              TYPOGRAPHY.micro,
              { color: copied ? palette.success : palette.textMuted },
            ]}
          >
            {copied ? "Copied" : "Copy"}
          </Text>
        </Pressable>
        {onInsert ? (
          <Pressable
            onPress={() => onInsert(code)}
            accessibilityRole="button"
            accessibilityLabel="Insert code into editor"
            hitSlop={8}
            style={styles.action}
          >
            <Icon name="enter" size={12} color={palette.accent} />
            <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>Insert</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Text
          selectable
          style={[TYPOGRAPHY.mono, styles.code, { color: palette.codeText }]}
        >
          {code}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: "hidden",
    marginTop: SPACING.xs,
    alignSelf: "stretch",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  language: { letterSpacing: 0.6 },
  spacer: { flex: 1 },
  action: { flexDirection: "row", alignItems: "center", gap: 4 },
  code: {
    padding: SPACING.md,
    fontSize: 12,
    lineHeight: 18,
  },
});
