import React from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../contexts/ThemeContext";
import { RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { Icon } from "./icons";

interface Props {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Caps the sheet height; content scrolls inside. */
  maxHeight?: number | `${number}%`;
}

/**
 * The single bottom-sheet presentation used by the mobile IDE.
 *
 * The backdrop is a separate layer behind the sheet (not a wrapping
 * Pressable), so taps inside the sheet can never dismiss it; the sheet also
 * respects the Android gesture-navigation inset.
 */
export function BottomSheet({ visible, onClose, title, children, maxHeight = "88%" }: Props) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
        />
        <View
          onStartShouldSetResponder={() => true}
          style={[
            styles.sheet,
            {
              backgroundColor: palette.bgElevated,
              borderColor: palette.border,
              paddingBottom: Math.max(insets.bottom, SPACING.lg),
              maxHeight,
            },
          ]}
        >
          <View style={[styles.grabber, { backgroundColor: palette.border }]} />
          {title ? (
            <View style={styles.titleRow}>
              <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, flex: 1 }]}>
                {title}
              </Text>
              <Pressable
                onPress={onClose}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Icon name="close" size={18} color={palette.textMuted} />
              </Pressable>
            </View>
          ) : null}
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderTopWidth: 1,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    gap: SPACING.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: RADIUS.full,
    marginBottom: SPACING.xs,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
  },
});
