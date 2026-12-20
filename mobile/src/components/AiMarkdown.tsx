import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";

interface Props {
  content: string;
}

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "bullet"; indent: number; text: string }
  | { type: "ordered"; index: string; text: string }
  | { type: "quote"; text: string }
  | { type: "hr" }
  | { type: "paragraph"; text: string };

const parseBlocks = (raw: string): Block[] => {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];

  const flushPara = () => {
    const joined = para.join("\n").trim();
    if (joined) blocks.push({ type: "paragraph", text: joined });
    para = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      continue;
    }

    if (/^(?:---|\*\*\*|___)$/.test(trimmed)) {
      flushPara();
      blocks.push({ type: "hr" });
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushPara();
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].trim() });
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      flushPara();
      blocks.push({ type: "quote", text: quote[1] });
      continue;
    }

    const bullet = /^(\s*)[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      flushPara();
      blocks.push({
        type: "bullet",
        indent: Math.min(2, Math.floor(bullet[1].length / 2)),
        text: bullet[2],
      });
      continue;
    }

    const ordered = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
    if (ordered) {
      flushPara();
      blocks.push({ type: "ordered", index: ordered[2], text: ordered[3] });
      continue;
    }

    para.push(line);
  }

  flushPara();
  return blocks;
};

interface InlineSpan {
  kind: "text" | "bold" | "italic" | "code";
  value: string;
}

const parseInline = (text: string): InlineSpan[] => {
  const spans: InlineSpan[] = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      spans.push({ kind: "text", value: text.slice(last, match.index) });
    }
    const token = match[0];
    if (token.startsWith("`")) {
      spans.push({ kind: "code", value: token.slice(1, -1) });
    } else if (token.startsWith("**")) {
      spans.push({ kind: "bold", value: token.slice(2, -2) });
    } else if (token.startsWith("*")) {
      spans.push({ kind: "italic", value: token.slice(1, -1) });
    }
    last = pattern.lastIndex;
  }

  if (last < text.length) {
    spans.push({ kind: "text", value: text.slice(last) });
  }
  return spans;
};

function InlineText({ text, color, baseStyle }: { text: string; color: string; baseStyle?: object }) {
  const { palette } = useTheme();
  const spans = useMemo(() => parseInline(text), [text]);

  return (
    <Text selectable style={[TYPOGRAPHY.body, styles.bodyLine, { color }, baseStyle]}>
      {spans.map((span, idx) => {
        if (span.kind === "bold") {
          return (
            <Text key={idx} style={styles.bold}>
              {span.value}
            </Text>
          );
        }
        if (span.kind === "italic") {
          return (
            <Text key={idx} style={styles.italic}>
              {span.value}
            </Text>
          );
        }
        if (span.kind === "code") {
          return (
            <Text
              key={idx}
              style={[
                styles.inlineCode,
                {
                  color: palette.accent,
                  backgroundColor: palette.accentSoft,
                },
              ]}
            >
              {span.value}
            </Text>
          );
        }
        return <React.Fragment key={idx}>{span.value}</React.Fragment>;
      })}
    </Text>
  );
}

/**
 * Lightweight native Markdown renderer for AI assistant responses.
 * Renders headings, lists, blockquotes, rules, bold, italic, and inline code
 * without adding any external dependency.
 */
export function AiMarkdown({ content }: Props) {
  const { palette } = useTheme();
  const blocks = useMemo(() => parseBlocks(content), [content]);

  if (!blocks.length) return null;

  return (
    <View style={styles.wrap}>
      {blocks.map((block, index) => {
        if (block.type === "hr") {
          return (
            <View
              key={index}
              style={[styles.hr, { backgroundColor: palette.separator }]}
            />
          );
        }

        if (block.type === "heading") {
          const style =
            block.level === 1
              ? styles.h1
              : block.level === 2
                ? styles.h2
                : styles.h3;
          return (
            <InlineText
              key={index}
              text={block.text}
              color={palette.text}
              baseStyle={style}
            />
          );
        }

        if (block.type === "quote") {
          return (
            <View
              key={index}
              style={[
                styles.quote,
                {
                  borderLeftColor: palette.accent,
                  backgroundColor: palette.accentSoft,
                },
              ]}
            >
              <InlineText text={block.text} color={palette.textMuted} />
            </View>
          );
        }

        if (block.type === "bullet") {
          return (
            <View
              key={index}
              style={[styles.listRow, { paddingLeft: block.indent * 14 }]}
            >
              <Text style={[styles.bulletDot, { color: palette.accent }]}>•</Text>
              <View style={styles.listBody}>
                <InlineText text={block.text} color={palette.text} />
              </View>
            </View>
          );
        }

        if (block.type === "ordered") {
          return (
            <View key={index} style={styles.listRow}>
              <Text style={[styles.orderedNum, { color: palette.textSubtle }]}>
                {block.index}.
              </Text>
              <View style={styles.listBody}>
                <InlineText text={block.text} color={palette.text} />
              </View>
            </View>
          );
        }

        return <InlineText key={index} text={block.text} color={palette.text} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  bodyLine: { lineHeight: 21.5 },
  bold: { fontFamily: FONTS.sans.semibold },
  italic: { fontStyle: "italic" },
  inlineCode: {
    fontFamily: FONTS.mono.regular,
    fontSize: 12.5,
    borderRadius: RADIUS.xs,
  },
  h1: {
    fontFamily: FONTS.sans.semibold,
    fontSize: 17,
    lineHeight: 23,
    letterSpacing: -0.3,
    marginTop: 4,
  },
  h2: {
    fontFamily: FONTS.sans.semibold,
    fontSize: 15.5,
    lineHeight: 21,
    letterSpacing: -0.2,
    marginTop: 4,
  },
  h3: {
    fontFamily: FONTS.sans.semibold,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  quote: {
    borderLeftWidth: 2,
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  listBody: { flex: 1 },
  bulletDot: {
    fontSize: 15,
    lineHeight: 21.5,
    width: 10,
    textAlign: "center",
  },
  orderedNum: {
    fontFamily: FONTS.mono.regular,
    fontSize: 12,
    lineHeight: 21.5,
    minWidth: 18,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  hr: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
});
