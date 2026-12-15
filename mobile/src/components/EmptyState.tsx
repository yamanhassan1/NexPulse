import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../contexts/ThemeContext";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { PrimaryButton } from "./PrimaryButton";

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, description, actionLabel, onAction }: Props) {
  const { palette } = useTheme();
  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.iconBox,
          { backgroundColor: palette.surfaceSubtle, borderColor: palette.border },
        ]}
      >
        <Ionicons name={icon} size={ICON_SIZES.xl} color={palette.textSubtle} />
      </View>
      <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginTop: SPACING.md }]}>
        {title}
      </Text>
      <Text
        style={[
          TYPOGRAPHY.body,
          { color: palette.textMuted, textAlign: "center", marginTop: SPACING.xs },
        ]}
      >
        {description}
      </Text>
      {actionLabel && onAction ? (
        <PrimaryButton
          label={actionLabel}
          onPress={onAction}
          style={{ marginTop: SPACING.lg, minWidth: 160 }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.xxl,
    paddingVertical: SPACING.xxxl,
  },
  iconBox: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
