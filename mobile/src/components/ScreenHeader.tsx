import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../contexts/ThemeContext";
import { ICON_SIZES, SPACING, TYPOGRAPHY } from "../theme/tokens";

interface Props {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}

export function ScreenHeader({ title, subtitle, onBack, right }: Props) {
  const { palette } = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: palette.border, backgroundColor: palette.bgElevated }]}>
      <View style={styles.left}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={10}
            style={styles.backBtn}
          >
            <Ionicons name="chevron-back" size={ICON_SIZES.lg} color={palette.text} />
          </Pressable>
        ) : null}
        <View style={styles.titles}>
          <Text numberOfLines={1} style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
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
    minHeight: 54,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
  },
  left: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  backBtn: { padding: SPACING.xs, marginLeft: -SPACING.xs },
  titles: { flex: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
});
