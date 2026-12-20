import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, ViewStyle } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon, type IconName } from "./icons";

interface Props {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "danger";
  size?: "md" | "sm";
  icon?: IconName;
  style?: ViewStyle;
}

export function PrimaryButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  variant = "primary",
  size = "md",
  icon,
  style,
}: Props) {
  const { palette } = useTheme();

  const bg =
    variant === "danger"
      ? palette.danger
      : variant === "secondary"
        ? palette.surfaceSubtle
        : palette.accent;
  const fg = variant === "secondary" ? palette.text : palette.onAccent;
  const borderColor = variant === "secondary" ? palette.borderStrong : "transparent";
  const inactive = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.btn,
        size === "sm" && styles.btnSmall,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === "secondary" ? 1 : 0,
          opacity: inactive ? 0.55 : pressed ? 0.84 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === "sm" ? 13 : 16} color={fg} /> : null}
          <Text style={[TYPOGRAPHY.bodySemibold, { color: fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 48,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
  },
  btnSmall: {
    minHeight: 38,
    paddingHorizontal: SPACING.md,
  },
});
