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
        ? palette.surface
        : palette.accent;
  const pressedBg =
    variant === "danger"
      ? palette.danger
      : variant === "secondary"
        ? palette.surfacePressed
        : palette.accentHover;
  const fg = variant === "secondary" ? palette.text : palette.onAccent;
  const borderColor = variant === "secondary" ? palette.border : "transparent";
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
          backgroundColor: pressed && !inactive ? pressedBg : bg,
          borderColor,
          borderWidth: variant === "secondary" ? StyleSheet.hairlineWidth : 0,
          opacity: inactive ? 0.48 : pressed && variant === "danger" ? 0.88 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === "sm" ? 13 : 16} color={fg} /> : null}
          <Text style={[size === "sm" ? TYPOGRAPHY.caption : TYPOGRAPHY.bodySemibold, { color: fg }]}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 46,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  btnSmall: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.sm,
  },
});
