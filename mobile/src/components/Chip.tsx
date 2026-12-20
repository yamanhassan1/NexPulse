import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon, type IconName } from "./icons";

interface Props {
  label: string;
  active?: boolean;
  onPress: () => void;
  icon?: IconName;
}

/** Compact filter/option pill shared by the mobile IDE screens. */
export function Chip({ label, active = false, onPress, icon }: Props) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: active ? palette.accent : palette.border,
          backgroundColor: active ? palette.accentMuted : palette.surface,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      {icon ? (
        <Icon name={icon} size={12} color={active ? palette.accent : palette.textMuted} />
      ) : null}
      <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.textMuted }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    minHeight: 32,
  },
});
