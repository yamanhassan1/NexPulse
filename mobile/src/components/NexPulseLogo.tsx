import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../contexts/ThemeContext";
import { RADIUS } from "../theme/tokens";

export function NexPulseLogo({ size = 44 }: { size?: number }) {
  const { palette } = useTheme();
  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: RADIUS.lg,
          backgroundColor: palette.accentMuted,
          borderColor: palette.accent,
        },
      ]}
    >
      <Ionicons name="code-slash" size={Math.round(size * 0.54)} color={palette.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
});
