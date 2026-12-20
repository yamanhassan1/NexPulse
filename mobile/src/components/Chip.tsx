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
          borderColor: active ? palette.accent : palette.borderSubtle,
          backgroundColor: active
            ? palette.accentMuted
            : pressed
              ? palette.surfacePressed
              : palette.surface,
        },
      ]}
    >
      {icon ? (
        <Icon name={icon} size={12} color={active ? palette.accent : palette.textMuted} />
      ) : null}
      <Text
        style={[
          TYPOGRAPHY.caption,
          { color: active ? palette.accent : palette.textMuted },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    minHeight: 30,
  },
});
