import React, { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../contexts/ThemeContext";
import { useAuth } from "../contexts/AuthContext";
import { NexPulseLogo } from "../components/NexPulseLogo";
import { PrimaryButton } from "../components/PrimaryButton";
import { SPACING, TYPOGRAPHY } from "../theme/tokens";

export function SplashScreen() {
  const { palette } = useTheme();
  const { connectionError, restoreSession } = useAuth();
  const pulse = useRef(new Animated.Value(0.88)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.88, duration: 900, useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  return (
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <Animated.View style={{ transform: [{ scale: pulse }], alignItems: "center" }}>
        <NexPulseLogo size={64} />
        <Text style={[TYPOGRAPHY.titleLg, { color: palette.text, marginTop: SPACING.lg }]}>
          NexPulse
        </Text>
        <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle, marginTop: SPACING.xxs }]}>
          Mobile AI Development Environment
        </Text>
      </Animated.View>

      {connectionError ? (
        <View style={styles.errorBox}>
          <Text style={[TYPOGRAPHY.body, { color: palette.danger, textAlign: "center" }]}>
            {connectionError}
          </Text>
          <PrimaryButton
            label="Retry Connection"
            onPress={() => void restoreSession()}
            style={{ marginTop: SPACING.md, width: "100%" }}
          />
        </View>
      ) : (
        <ActivityIndicator
          size="small"
          color={palette.accent}
          style={{ marginTop: SPACING.xxl }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.xxl,
  },
  errorBox: {
    marginTop: SPACING.xxl,
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
  },
});
