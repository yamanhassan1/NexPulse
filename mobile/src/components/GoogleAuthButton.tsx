import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text } from "react-native";
import Svg, { Path } from "react-native-svg";
import * as Google from "expo-auth-session/providers/google";
import { makeRedirectUri } from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import {
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_WEB_CLIENT_ID,
  getGoogleOAuthClientId,
  googleNativeRedirectUri,
  isGoogleAuthConfigured,
} from "../constants/config";
import { useTheme } from "../contexts/ThemeContext";
import { signInWithGoogleCredential } from "../services/googleAuth";
import {
  GoogleSignInError,
  googleSignInErrorMessage,
} from "../services/googleAuthCore";
import { signInWithGoogleIdToken } from "../services/authService";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { User } from "../types/api";

WebBrowser.maybeCompleteAuthSession();

// The same inline Google "G" used by the web sign-in button
// (frontend/src/components/auth/SignInButton.jsx), with the official brand
// colours and no extra icon dependency.
function GoogleIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <Path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <Path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <Path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </Svg>
  );
}

const CONFIG_ERROR = Platform.select({
  android:
    "Google sign-in needs the Web OAuth client ID. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and rebuild the app.",
  ios: "Google sign-in needs an iOS OAuth client for bundle id com.nexpulse.app, then set EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID.",
  default: "Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID for Google sign-in.",
});

interface Props {
  onAuthenticated: (user: User) => void;
  onError: (message: string) => void;
}

interface ButtonProps {
  busy: boolean;
  muted?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

function GoogleButton({ busy, muted = false, disabled = false, onPress }: ButtonProps) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: palette.border,
          backgroundColor: pressed ? palette.surfacePressed : palette.surface,
          opacity: busy ? 0.6 : 1,
        },
      ]}
    >
      <GoogleIcon size={ICON_SIZES.md} />
      <Text style={[TYPOGRAPHY.bodyMedium, { color: muted ? palette.textMuted : palette.text }]}>
        {busy ? "Connecting to Google..." : "Continue with Google"}
      </Text>
    </Pressable>
  );
}

/**
 * Android: Credential Manager (Google Identity Services) returns a Google ID
 * token, which the existing Firebase + gateway exchange turns into a session.
 */
function GoogleAuthButtonCredentialManager({ onAuthenticated, onError }: Props) {
  const [busy, setBusy] = useState(false);

  const handlePress = async () => {
    if (busy) return;
    onError("");
    setBusy(true);
    try {
      const user = await signInWithGoogleCredential();
      onAuthenticated(user);
    } catch (error) {
      // Cancelling the account sheet is not an error the user needs to see.
      if (!(error instanceof GoogleSignInError && error.code === "cancelled")) {
        onError(googleSignInErrorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  return <GoogleButton busy={busy} disabled={busy} onPress={() => void handlePress()} />;
}

/**
 * iOS and web: the existing expo-auth-session flow, unchanged.
 */
function GoogleAuthButtonAuthSession({ onAuthenticated, onError }: Props) {
  const [busy, setBusy] = useState(false);
  const clientId = getGoogleOAuthClientId();
  const nativeRedirectUri = Platform.select({
    ios: googleNativeRedirectUri(GOOGLE_IOS_CLIENT_ID) || undefined,
    default: undefined,
  });
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest(
    {
      clientId,
      webClientId: GOOGLE_WEB_CLIENT_ID || undefined,
      iosClientId: GOOGLE_IOS_CLIENT_ID || undefined,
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
    <GoogleButton
      busy={busy}
      disabled={busy || !request}
      onPress={() => void start()}
    />
  );
}

/**
 * Renders Google sign-in only when the running platform has a client ID.
 * Android uses Credential Manager; iOS and web keep expo-auth-session.
 */
export function GoogleAuthButton(props: Props) {
  if (!isGoogleAuthConfigured()) {
    return (
      <GoogleButton muted busy={false} onPress={() => props.onError(CONFIG_ERROR)} />
    );
  }

  return Platform.OS === "android" ? (
    <GoogleAuthButtonCredentialManager {...props} />
  ) : (
    <GoogleAuthButtonAuthSession {...props} />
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
