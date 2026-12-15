import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Google from "expo-auth-session/providers/google";
import { makeRedirectUri } from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import {
  GOOGLE_ANDROID_CLIENT_ID,
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_WEB_CLIENT_ID,
  getGoogleOAuthClientId,
  googleNativeRedirectUri,
  isGoogleAuthConfigured,
} from "../constants/config";
import { useTheme } from "../contexts/ThemeContext";
import { signInWithGoogleIdToken } from "../services/authService";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { User } from "../types/api";

WebBrowser.maybeCompleteAuthSession();

const CONFIG_ERROR = Platform.select({
  android:
    "Google sign-in needs an Android OAuth client. In Firebase, add your signing SHA-1 to the Android app for package com.nexpulse.app, then set EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID.",
  ios: "Google sign-in needs an iOS OAuth client for bundle id com.nexpulse.app, then set EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID.",
  default: "Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID for Google sign-in.",
});

interface Props {
  onAuthenticated: (user: User) => void;
  onError: (message: string) => void;
}

function GoogleAuthButtonInner({ onAuthenticated, onError }: Props) {
  const { palette } = useTheme();
  const [busy, setBusy] = useState(false);
  const clientId = getGoogleOAuthClientId();
  const nativeRedirectUri = Platform.select({
    ios: googleNativeRedirectUri(GOOGLE_IOS_CLIENT_ID) || undefined,
    android: googleNativeRedirectUri(GOOGLE_ANDROID_CLIENT_ID) || undefined,
    default: undefined,
  });
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest(
    {
      clientId,
      webClientId: GOOGLE_WEB_CLIENT_ID || undefined,
      iosClientId: GOOGLE_IOS_CLIENT_ID || undefined,
      androidClientId: GOOGLE_ANDROID_CLIENT_ID || undefined,
    },
    nativeRedirectUri ? { native: nativeRedirectUri } : {},
  );

  // The redirect URI must match the one the auth request actually used, so the
  // Firebase IDP exchange validates the request URI it receives.
  const requestUri =
    request?.redirectUri ||
    makeRedirectUri(nativeRedirectUri ? { native: nativeRedirectUri } : {});

  useEffect(() => {
    if (!response) return;
    if (response.type === "error") {
      onError(
        response.error?.message ||
          "Google sign-in failed. Check your connection and try again.",
      );
      setBusy(false);
      return;
    }
    if (response.type !== "success") {
      if (response.type === "dismiss" || response.type === "cancel") setBusy(false);
      return;
    }

    const googleIdToken =
      response.params?.id_token || response.authentication?.idToken;
    if (!googleIdToken) {
      onError("Google did not return an ID token. Try again.");
      setBusy(false);
      return;
    }

    void (async () => {
      try {
        const user = await signInWithGoogleIdToken(googleIdToken, requestUri);
        onAuthenticated(user);
      } catch (err) {
        onError((err as Error).message || "Google sign-in failed.");
      } finally {
        setBusy(false);
      }
    })();
  }, [response, requestUri, onAuthenticated, onError]);

  const start = async () => {
    onError("");
    setBusy(true);
    try {
      await promptAsync();
    } catch (err) {
      setBusy(false);
      onError((err as Error).message || "Google sign-in could not start.");
    }
  };

  return (
    <Pressable
      onPress={() => void start()}
      disabled={busy || !request}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      style={[
        styles.button,
        {
          borderColor: palette.border,
          backgroundColor: palette.surface,
          opacity: busy ? 0.6 : 1,
        },
      ]}
    >
      <Ionicons name="logo-google" size={ICON_SIZES.md} color={palette.text} />
      <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
        {busy ? "Connecting to Google..." : "Continue with Google"}
      </Text>
    </Pressable>
  );
}

/**
 * Renders Google sign-in only when an OAuth client ID exists for the running
 * platform. Without one the native Google provider throws, so a press reports
 * the missing configuration instead of crashing the sign-in screen.
 */
export function GoogleAuthButton({ onAuthenticated, onError }: Props) {
  const { palette } = useTheme();

  if (!isGoogleAuthConfigured()) {
    return (
      <Pressable
        onPress={() => onError(CONFIG_ERROR)}
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        style={[
          styles.button,
          { borderColor: palette.border, backgroundColor: palette.surface },
        ]}
      >
        <Ionicons name="logo-google" size={ICON_SIZES.md} color={palette.textMuted} />
        <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.textMuted }]}>
          Continue with Google
        </Text>
      </Pressable>
    );
  }

  return (
    <GoogleAuthButtonInner onAuthenticated={onAuthenticated} onError={onError} />
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    minHeight: 48,
  },
});
