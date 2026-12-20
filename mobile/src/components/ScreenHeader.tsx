import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon } from "./icons";
import { NexPulseLogo } from "./NexPulseLogo";

interface Props {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}

export function ScreenHeader({ title, subtitle, onBack, right }: Props) {
  const { palette } = useTheme();
  return (
    <View
      style={[
        styles.row,
        {
          borderBottomColor: palette.separator,
          backgroundColor: palette.surfaceSubtle,
        },
      ]}
    >
      <View style={styles.left}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            style={({ pressed }) => [
              styles.backBtn,
              {
                backgroundColor: pressed ? palette.surfacePressed : "transparent",
              },
            ]}
          >
            <Icon name="chevronLeft" size={20} color={palette.text} strokeWidth={2} />
          </Pressable>
        ) : (
          // Root screens carry the NexPulse mark, mirroring the web navbar.
          <View style={styles.logoWrap}>
            <NexPulseLogo size={22} />
          </View>
        )}
        <View style={styles.titles}>
          <Text numberOfLines={1} style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 50,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.sm,
  },
  left: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  logoWrap: {
    paddingLeft: SPACING.xs,
    paddingRight: SPACING.xs,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  titles: { flex: 1, gap: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: 6 },
});
