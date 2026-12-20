import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useTheme } from "../contexts/ThemeContext";
import { tokenizeCode, type TokenKind } from "../utils/editorEngine";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon } from "./icons";

interface Props {
  code: string;
  language?: string;
  /** Present only when the user has an active editor file to receive it. */
  onInsert?: (code: string) => void;
}

const SYNTAX_MAX_CHARS = 12_000;

/**
 * AI code block: language identity, line count, syntax highlighting mapped
 * to the active theme, copy and (when an editor file is active) insert-into-editor.
 */
export function AiCodeBlock({ code, language, onInsert }: Props) {
  const { palette, theme } = useTheme();
  const [copied, setCopied] = useState(false);
  const lineCount = useMemo(() => String(code ?? "").split("\n").length, [code]);
  const shouldHighlight = (code?.length || 0) <= SYNTAX_MAX_CHARS;

  const tokenColor = (kind: TokenKind): string => {
    switch (kind) {
      case "keyword":
        return theme.syntax.keyword;
      case "string":
        return theme.syntax.string;
      case "number":
        return theme.syntax.number;
      case "comment":
        return theme.syntax.comment;
      case "tag":
        return theme.syntax.tag;
      case "attr":
        return theme.syntax.attr;
      case "function":
        return theme.syntax.fn;
      case "operator":
        return theme.syntax.operator;
      default:
        return palette.codeText;
    }
  };

  const tokenizedLines = useMemo(() => {
    if (!shouldHighlight) return null;
    const lang = (language || "plaintext").toLowerCase();
    return tokenizeCode(code, lang);
  }, [code, language, shouldHighlight]);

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
        { backgroundColor: palette.surfaceSubtle, borderColor: palette.borderSubtle },
      ]}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: palette.bgElevated, borderBottomColor: palette.separator },
        ]}
      >
        <Text style={[TYPOGRAPHY.micro, styles.language, { color: palette.textMuted }]}>
          {(language || "text").toLowerCase()}
        </Text>
        <Text style={[TYPOGRAPHY.micro, styles.lineCount, { color: palette.textSubtle }]}>
          {lineCount}L
        </Text>
        <View style={styles.spacer} />
        <Pressable
          onPress={() => void copy()}
          accessibilityRole="button"
          accessibilityLabel={copied ? "Code copied" : "Copy code"}
          hitSlop={8}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
          ]}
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
            style={({ pressed }) => [
              styles.action,
              { backgroundColor: pressed ? palette.accentMuted : "transparent" },
            ]}
          >
            <Icon name="enter" size={12} color={palette.accent} />
            <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>Insert</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {tokenizedLines ? (
          <View style={styles.code}>
            {tokenizedLines.map((tokens, lineIdx) => (
              <Text
                key={lineIdx}
                selectable
                style={[TYPOGRAPHY.monoSm, styles.codeLine, { color: palette.codeText }]}
              >
                {tokens.length === 0
                  ? " "
                  : tokens.map((tok, tokIdx) => (
                      <Text key={tokIdx} style={{ color: tokenColor(tok.kind) }}>
                        {tok.text}
                      </Text>
                    ))}
              </Text>
            ))}
          </View>
        ) : (
          <Text
            selectable
            style={[TYPOGRAPHY.monoSm, styles.code, { color: palette.codeText }]}
          >
            {code}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    marginTop: SPACING.xs,
    alignSelf: "stretch",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  language: { letterSpacing: 0.3 },
  lineCount: { fontVariant: ["tabular-nums"] },
  spacer: { flex: 1 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADIUS.xs,
  },
  code: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontSize: 12,
    lineHeight: 19,
  },
  codeLine: {
    fontSize: 12,
    lineHeight: 19,
  },
});
