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
          style={[styles.backdrop, { backgroundColor: palette.overlay }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
        />
        <View
          onStartShouldSetResponder={() => true}
          style={[
            styles.sheet,
            {
              backgroundColor: palette.bgFloating,
              borderColor: palette.borderSubtle,
              paddingBottom: Math.max(insets.bottom, SPACING.lg),
              maxHeight,
            },
          ]}
        >
          <View style={[styles.grabber, { backgroundColor: palette.borderStrong }]} />
          {title ? (
            <View style={[styles.titleRow, { borderBottomColor: palette.separator }]}>
              <Text style={[TYPOGRAPHY.subtitle, { color: palette.text, flex: 1 }]}>
                {title}
              </Text>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={({ pressed }) => [
                  styles.closeBtn,
                  { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
                ]}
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
  },
  sheet: {
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    gap: SPACING.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 34,
    height: 3.5,
    borderRadius: RADIUS.full,
    marginBottom: SPACING.xxs,
    opacity: 0.7,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingBottom: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
