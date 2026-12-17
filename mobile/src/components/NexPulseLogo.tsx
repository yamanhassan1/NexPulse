// NexPulse brand marks - an exact native port of the web logo assets:
//
//   frontend/src/assets/logo.svg        the gradient "N" pulse mark
//   frontend/src/assets/logo-white.svg  the monochrome mark for dark surfaces
//   frontend/src/assets/favicon.svg     the app tile used for launcher icons
//
// Geometry, gradient stops, stroke width and cap/join style are copied from
// those SVGs so the mobile app shows the same identity as the web app.
import React from "react";
import { StyleSheet, Text, View, type TextStyle } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from "react-native-svg";
import { TYPOGRAPHY } from "../theme/tokens";

const MARK_PATH = "M15 34V14L24 25.5V14L33 34V21.5";

export type LogoVariant = "color" | "white";

interface MarkProps {
  size?: number;
  variant?: LogoVariant;
}

/** The NexPulse "N" pulse symbol, on a transparent background. */
export function NexPulseMark({ size = 48, variant = "color" }: MarkProps) {
  const paint = variant === "white" ? "#ffffff" : "url(#nexpulse-mark)";
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {variant === "color" ? (
        <Defs>
          <LinearGradient
            id="nexpulse-mark"
            x1="14"
            y1="12"
            x2="34"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <Stop stopColor="#22d3ee" />
            <Stop offset="0.5" stopColor="#06b6d4" />
            <Stop offset="1" stopColor="#0891b2" />
          </LinearGradient>
        </Defs>
      ) : null}
      <Path
        d={MARK_PATH}
        stroke={paint}
        strokeWidth={3.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="33" cy="21.5" r="2.2" fill={paint} />
    </Svg>
  );
}

/** The rounded app tile from the web favicon, used for launcher/splash art. */
export function NexPulseTile({ size = 48 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Defs>
        <LinearGradient
          id="nexpulse-tile"
          x1="6"
          y1="2"
          x2="42"
          y2="46"
          gradientUnits="userSpaceOnUse"
        >
          <Stop stopColor="#67e8f9" />
          <Stop offset="0.5" stopColor="#06b6d4" />
          <Stop offset="1" stopColor="#0e7490" />
        </LinearGradient>
        <LinearGradient
          id="nexpulse-shine"
          x1="24"
          y1="0"
          x2="24"
          y2="48"
          gradientUnits="userSpaceOnUse"
        >
          <Stop stopColor="#fff" stopOpacity="0.28" />
          <Stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect width="48" height="48" rx="12" fill="url(#nexpulse-tile)" />
      <Rect width="48" height="48" rx="12" fill="url(#nexpulse-shine)" />
      <Rect
        x="0.5"
        y="0.5"
        width="47"
        height="47"
        rx="11.5"
        stroke="#fff"
        strokeOpacity="0.2"
      />
      <Path
        d={MARK_PATH}
        stroke="#fff"
        strokeWidth={3.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="33" cy="21.5" r="2.2" fill="#fff" />
    </Svg>
  );
}

interface LogoProps extends MarkProps {
  /** Show the "NexPulse" wordmark beside the mark, as the web navbar does. */
  wordmark?: boolean;
  wordmarkColor?: string;
  wordmarkStyle?: TextStyle;
}

/**
 * Header/auth lockup. Defaults to the mark alone so existing call sites keep
 * their layout; pass `wordmark` for the full navbar identity.
 */
export function NexPulseLogo({
  size = 44,
  variant = "color",
  wordmark = false,
  wordmarkColor,
  wordmarkStyle,
}: LogoProps) {
  const mark = <NexPulseMark size={size} variant={variant} />;
  if (!wordmark) return mark;
  return (
    <View style={styles.lockup}>
      {mark}
      <Text
        style={[
          TYPOGRAPHY.brand,
          { color: wordmarkColor ?? "#ffffff" },
          wordmarkStyle,
        ]}
      >
        NexPulse
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  lockup: { flexDirection: "row", alignItems: "center", gap: 10 },
});
