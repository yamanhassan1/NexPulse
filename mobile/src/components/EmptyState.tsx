import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon, type IconName } from "./icons";
import { PrimaryButton } from "./PrimaryButton";

interface Props {
  icon: IconName;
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
          { backgroundColor: palette.surfaceSubtle, borderColor: palette.borderSubtle },
        ]}
      >
        <Icon name={icon} size={24} strokeWidth={1.6} color={palette.textSubtle} />
      </View>
      <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, marginTop: SPACING.md, textAlign: "center" }]}>
        {title}
      </Text>
      <Text
        style={[
          TYPOGRAPHY.body,
          { color: palette.textMuted, textAlign: "center", marginTop: SPACING.xs, maxWidth: 290 },
        ]}
      >
        {description}
      </Text>
      {actionLabel && onAction ? (
        <PrimaryButton
          label={actionLabel}
          size="sm"
          onPress={onAction}
          style={{ marginTop: SPACING.lg, minWidth: 148, paddingHorizontal: SPACING.xl }}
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
    width: 48,
    height: 48,
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
