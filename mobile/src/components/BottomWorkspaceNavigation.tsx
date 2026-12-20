import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../contexts/ThemeContext";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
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
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: palette.surfaceSubtle,
          borderTopColor: palette.separator,
          // Respect gesture navigation when the keyboard is hidden.
          paddingBottom: keyboardVisible ? SPACING.xs : Math.max(insets.bottom, SPACING.xs),
        },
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
            style={({ pressed }) => [
              styles.item,
              {
                backgroundColor: pressed ? palette.surfacePressed : "transparent",
              },
            ]}
          >
            {selected ? (
              <View
                style={[
                  styles.activeBar,
                  { backgroundColor: palette.accent },
                ]}
              />
            ) : null}
            <Icon
              name={item.icon}
              size={18}
              strokeWidth={selected ? 2.1 : 1.75}
              color={selected ? palette.accent : palette.textSubtle}
            />
            <Text
              style={[
                TYPOGRAPHY.micro,
                {
                  color: selected ? palette.accent : palette.textSubtle,
                  fontSize: 10.5,
                },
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
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minHeight: 48,
    paddingTop: 6,
    paddingBottom: 4,
    position: "relative",
  },
  activeBar: {
    position: "absolute",
    top: 0,
    width: 24,
    height: 2,
    borderRadius: RADIUS.full,
  },
});
