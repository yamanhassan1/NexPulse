import { Platform } from "react-native";
import { getStoredGatewayUrl } from "../services/secureSession";

const DEFAULT_DEV_API_URL =
  Platform.OS === "android" ? "http://10.0.2.2:8000" : "http://localhost:8000";

let runtimeApiUrl =
  (process.env.EXPO_PUBLIC_API_URL || DEFAULT_DEV_API_URL).replace(/\/$/, "");

export const FIREBASE_WEB_API_KEY =
  process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "";

// Google OAuth client IDs. The web client ID is required for Google sign-in;
// native IDs are optional and only needed for standalone builds.
export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "";
export const GOOGLE_IOS_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || "";
export const GOOGLE_ANDROID_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || "";

/**
 * Google OAuth requires a client ID registered for the running platform.
 * A web client ID cannot be used by a standalone native build, so the value
 * used for the auth request must be platform-specific.
 */
export const getGoogleOAuthClientId = (): string => {
  if (Platform.OS === "android") return GOOGLE_ANDROID_CLIENT_ID;
  if (Platform.OS === "ios") return GOOGLE_IOS_CLIENT_ID;
  return GOOGLE_WEB_CLIENT_ID;
};

/**
 * Google's installed-app clients (Android/iOS) require the redirect URI to be
 * the reversed client ID scheme, e.g.
 * `com.googleusercontent.apps.123-abc:/oauthredirect`. The bundle-id scheme
 * used by expo-auth-session's default redirect is not registered by Google.
 */
export const googleNativeRedirectUri = (clientId: string): string | null => {
  const trimmed = clientId.trim();
  if (!trimmed) return null;
  const guid = trimmed.replace(/\.apps\.googleusercontent\.com$/i, "");
  return `com.googleusercontent.apps.${guid}:/oauthredirect`;
};

export const isGoogleAuthConfigured = (): boolean =>
  Boolean(getGoogleOAuthClientId());

export const hydrateApiBaseUrl = async (): Promise<string> => {
  const override = await getStoredGatewayUrl();
  if (override?.trim()) {
    runtimeApiUrl = override.trim().replace(/\/$/, "");
  }
  return runtimeApiUrl;
};

export const getApiBaseUrl = (): string => runtimeApiUrl;

export const setRuntimeApiBaseUrl = (url: string): void => {
  runtimeApiUrl = url.trim().replace(/\/$/, "") || DEFAULT_DEV_API_URL;
};

export const getTerminalBaseUrl = (): string => {
  const override = process.env.EXPO_PUBLIC_TERMINAL_URL?.trim();
  return (override || runtimeApiUrl).replace(/\/$/, "");
};
