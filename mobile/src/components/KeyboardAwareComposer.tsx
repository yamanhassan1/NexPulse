import React from "react";
import {
  KeyboardAvoidingView,
  StyleSheet,
  type ViewStyle,
} from "react-native";

interface Props {
  children: React.ReactNode;
  style?: ViewStyle;
  /** iOS-only offset (e.g. for a stack header); Android relies on adjustResize. */
  keyboardVerticalOffset?: number;
}

/**
 * Shared keyboard-aware container for bottom-anchored composers.
 *
 * The app enables Android edge-to-edge, so the window is not resized for the
 * IME on modern Android; the composer must add the keyboard padding itself.
 * iOS also uses `padding`.
 */
export function KeyboardAwareComposer({
  children,
  style,
  keyboardVerticalOffset = 0,
}: Props) {
  return (
    <KeyboardAvoidingView
      style={[styles.container, style]}
      behavior="padding"
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
