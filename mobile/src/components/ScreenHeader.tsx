import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { ICON_SIZES, SPACING, TYPOGRAPHY } from "../theme/tokens";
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
            <Icon name="chevronLeft" size={ICON_SIZES.lg} color={palette.text} />
          </Pressable>
        ) : (
          // Root screens carry the NexPulse mark, mirroring the web navbar.
          <NexPulseLogo size={22} />
        )}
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
  backBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  titles: { flex: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
});
