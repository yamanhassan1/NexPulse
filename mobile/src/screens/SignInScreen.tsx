import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../contexts/ThemeContext";
import { useAuth } from "../contexts/AuthContext";
import { GoogleAuthButton } from "../components/GoogleAuthButton";
import { NexPulseLogo } from "../components/NexPulseLogo";
import { PrimaryButton } from "../components/PrimaryButton";
import { Icon } from "../components/icons";
import {
  resendVerificationEmail,
  sendPasswordReset,
  signInWithEmail,
  signUpWithEmail,
} from "../services/authService";
import { getApiBaseUrl, setRuntimeApiBaseUrl } from "../constants/config";
import { setStoredGatewayUrl } from "../services/secureSession";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";

type AuthMode = "signin" | "signup" | "reset" | "verify";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignInScreen() {
  const { palette, isDark, toggleTheme } = useTheme();
  const { setAuthenticatedUser } = useAuth();

  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [gatewayUrl, setGatewayUrl] = useState(getApiBaseUrl);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError("");
    setNotice("");
  };

  const handleSaveServerUrl = async () => {
    const cleaned = gatewayUrl.trim().replace(/\/$/, "");
    if (!cleaned.startsWith("http://") && !cleaned.startsWith("https://")) {
      setError("Gateway URL must start with http:// or https://");
      return;
    }
    if (!setRuntimeApiBaseUrl(cleaned)) {
      setError("This build only accepts an https:// gateway URL.");
      return;
    }
    await setStoredGatewayUrl(cleaned);
    setShowServerConfig(false);
    setNotice(`Gateway set to ${cleaned}`);
  };

  const handleSubmit = async () => {
    setError("");
    setNotice("");
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    if (mode === "reset") {
      setLoading(true);
      try {
        await sendPasswordReset(trimmedEmail);
        setNotice("If an account exists for that email, a reset link has been sent.");
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < (mode === "signup" ? 8 : 1)) {
      setError(
        mode === "signup"
          ? "Password must be at least 8 characters."
          : "Enter your password.",
      );
      return;
    }

    if (mode === "signup" && !name.trim()) {
      setError("Enter your name.");
      return;
    }

    if (mode === "verify") {
      setLoading(true);
      try {
        await resendVerificationEmail(trimmedEmail, password);
        setNotice(`Verification email re-sent to ${trimmedEmail}.`);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        await signUpWithEmail(name, trimmedEmail, password);
        setPassword("");
        switchMode("signin");
        setNotice(
          `Account created. We sent a verification link to ${trimmedEmail}. Verify your email, then sign in.`,
        );
      } else {
        const user = await signInWithEmail(trimmedEmail, password);
        setAuthenticatedUser(user);
      }
    } catch (err) {
      const message = (err as Error).message || "Sign-in failed.";
      setError(message);
      if (mode === "signin" && message.startsWith("Verify your email")) {
        setMode("verify");
        setNotice("We re-sent the verification link. Verify, then continue.");
      }
    } finally {
      setLoading(false);
    }
  };

  const inputStyle = [
    styles.input,
    {
      backgroundColor: palette.surfaceSubtle,
      borderColor: palette.border,
      color: palette.text,
    },
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <Pressable
              onPress={() => void toggleTheme()}
              accessibilityRole="button"
              accessibilityLabel="Toggle theme"
              hitSlop={8}
              style={[
                styles.themeToggle,
                { borderColor: palette.border, backgroundColor: palette.surface },
              ]}
            >
              <Icon
                name={isDark ? "sun" : "moon"}
                size={ICON_SIZES.md}
                color={palette.textMuted}
              />
            </Pressable>
          </View>

          <View style={styles.brandRow}>
            <NexPulseLogo size={28} wordmark wordmarkColor={palette.text} />
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.bgElevated, borderColor: palette.border },
            ]}
          >
            <View style={styles.cardBody}>
              <Text
                style={[
                  TYPOGRAPHY.titleLg,
                  { color: palette.text, textAlign: "center" },
                ]}
              >
                {mode === "signup"
                  ? "Create NexPulse Account"
                  : mode === "reset"
                    ? "Reset Password"
                    : mode === "verify"
                      ? "Verify Your Email"
                      : "Sign in to NexPulse"}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.body,
                  {
                    color: palette.textMuted,
                    marginTop: SPACING.sm,
                    textAlign: "center",
                  },
                ]}
              >
                {mode === "signup"
                  ? "Access your cloud workspaces, AI assistant, and terminal."
                  : mode === "reset"
                    ? "Enter your account email to receive a reset link."
                    : mode === "verify"
                      ? "Open the verification link we emailed you, then continue."
                      : "Continue to your projects, editor, and AI workflows."}
              </Text>

              <View style={styles.form}>
            {mode === "signup" ? (
              <View style={styles.field}>
                <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>Name</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Your name"
                  placeholderTextColor={palette.textSubtle}
                  autoCapitalize="words"
                  style={inputStyle}
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="developer@example.com"
                placeholderTextColor={palette.textSubtle}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                style={inputStyle}
              />
            </View>

            {mode !== "reset" ? (
              <View style={styles.field}>
                <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
                  Password
                </Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Password"}
                    placeholderTextColor={palette.textSubtle}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    style={[inputStyle, { paddingRight: 48 }]}
                  />
                  <Pressable
                    onPress={() => setShowPassword((v) => !v)}
                    accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                    style={styles.eyeBtn}
                  >
                    <Icon
                      name={showPassword ? "eyeOff" : "eye"}
                      size={ICON_SIZES.md}
                      color={palette.textSubtle}
                    />
                  </Pressable>
                </View>
              </View>
            ) : null}

            {error ? (
              <Text style={[TYPOGRAPHY.body, { color: palette.danger }]}>{error}</Text>
            ) : null}
            {notice ? (
              <Text style={[TYPOGRAPHY.body, { color: palette.success }]}>{notice}</Text>
            ) : null}

            <PrimaryButton
              label={
                mode === "signup"
                  ? "Create Account"
                  : mode === "reset"
                    ? "Send Reset Link"
                    : mode === "verify"
                      ? "Resend Verification Email"
                      : "Sign In"
              }
              onPress={() => void handleSubmit()}
              loading={loading}
              style={{ marginTop: SPACING.xs }}
            />

            {mode === "signin" ? (
              <>
                <View style={styles.dividerRow}>
                  <View style={[styles.divider, { backgroundColor: palette.border }]} />
                  <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>OR</Text>
                  <View style={[styles.divider, { backgroundColor: palette.border }]} />
                </View>
                <GoogleAuthButton onAuthenticated={setAuthenticatedUser} onError={setError} />
              </>
            ) : null}

            <View style={styles.linksRow}>
              {mode === "signin" ? (
                <>
                  <Pressable onPress={() => switchMode("signup")} hitSlop={8}>
                    <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.accent }]}>
                      Create account
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => switchMode("reset")} hitSlop={8}>
                    <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.textMuted }]}>
                      Forgot password?
                    </Text>
                  </Pressable>
                </>
              ) : (
                <Pressable onPress={() => switchMode("signin")} hitSlop={8}>
                  <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.accent }]}>
                    Back to sign in
                  </Text>
                </Pressable>
              )}
            </View>
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => setShowServerConfig((v) => !v)}
            style={styles.serverToggle}
          >
            <Icon name="server" size={ICON_SIZES.sm} color={palette.textSubtle} />
            <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
              Gateway: {getApiBaseUrl() || "not configured"}
            </Text>
          </Pressable>

          {showServerConfig ? (
            <View
              style={[
                styles.serverBox,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
                API Gateway URL (LAN IP for physical devices)
              </Text>
              <TextInput
                value={gatewayUrl}
                onChangeText={setGatewayUrl}
                autoCapitalize="none"
                placeholder="http://192.168.1.50:8000"
                placeholderTextColor={palette.textSubtle}
                style={[inputStyle, { marginTop: SPACING.sm }]}
              />
              <PrimaryButton
                label="Apply Gateway URL"
                variant="secondary"
                onPress={() => void handleSaveServerUrl()}
                style={{ marginTop: SPACING.sm }}
              />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    padding: SPACING.xl,
  },
  brandRow: {
    alignItems: "center",
    marginBottom: SPACING.xxl,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginBottom: SPACING.sm,
  },
  themeToggle: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    overflow: "hidden",
  },
  cardBody: {
    padding: SPACING.xl,
  },
  form: {
    gap: SPACING.md,
    marginTop: SPACING.xl,
  },
  field: {
    gap: SPACING.xs,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    fontSize: 15,
    fontFamily: FONTS.sans.regular,
  },
  passwordWrap: {
    position: "relative",
    justifyContent: "center",
  },
  eyeBtn: {
    position: "absolute",
    right: 12,
    padding: 6,
  },
  linksRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: SPACING.sm,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    marginVertical: SPACING.xs,
  },
  divider: { flex: 1, height: StyleSheet.hairlineWidth },
  serverToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    marginTop: SPACING.xxxl,
  },
  serverBox: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
});
