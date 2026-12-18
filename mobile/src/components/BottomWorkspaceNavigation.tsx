import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { ICON_SIZES, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon, type IconName } from "./icons";

export type WorkspacePanel = "files" | "editor" | "terminal" | "ai";

const ITEMS: { key: WorkspacePanel; label: string; icon: IconName }[] = [
  { key: "files", label: "Files", icon: "files" },
  { key: "editor", label: "Editor", icon: "code" },
  { key: "terminal", label: "Terminal", icon: "terminal" },
  { key: "ai", label: "AI", icon: "ai" },
];

interface Props {
  active: WorkspacePanel;
  onSelect: (panel: WorkspacePanel) => void;
}

/**
 * One-panel-at-a-time workspace switcher shared by the mobile IDE screens.
 * The web IDE shows every panel at once; mobile shows exactly one.
 */
export function BottomWorkspaceNavigation({ active, onSelect }: Props) {
  const { palette } = useTheme();
  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: palette.bgElevated, borderTopColor: palette.border },
      ]}
    >
      {ITEMS.map((item) => {
        const selected = item.key === active;
        return (
          <Pressable
            key={item.key}
            onPress={() => onSelect(item.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={item.label}
            style={styles.item}
          >
            <Icon
              name={item.icon}
              size={ICON_SIZES.md}
              color={selected ? palette.accent : palette.textSubtle}
            />
            <Text
              style={[
                TYPOGRAPHY.micro,
                { color: selected ? palette.accent : palette.textSubtle },
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: SPACING.xs,
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minHeight: 48,
    paddingVertical: 4,
  },
});
