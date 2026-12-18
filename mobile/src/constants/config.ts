import { Platform } from "react-native";
import { getStoredGatewayUrl } from "../services/secureSession";
import {
  isCleartextUrl,
  normalizeApiUrl,
  resolveApiUrl,
} from "../utils/apiUrl";

const CONFIGURED_API_URL = process.env.EXPO_PUBLIC_API_URL || "";
const IS_DEV_BUILD = __DEV__;

const resolveRuntimeUrl = (stored?: string | null): string =>
  resolveApiUrl({
    configured: CONFIGURED_API_URL,
    stored,
    platform: Platform.OS,
    isDev: IS_DEV_BUILD,
  }).url || "";

let runtimeApiUrl = resolveRuntimeUrl();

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

/**
 * Google sign-in readiness. Android Credential Manager only needs the Web
 * OAuth client ID (the server client ID); iOS/web still need their own
 * platform client for the expo-auth-session flow.
 */
export const isGoogleAuthConfigured = (): boolean =>
  Platform.OS === "android"
    ? Boolean(GOOGLE_WEB_CLIENT_ID)
    : Boolean(getGoogleOAuthClientId());

/** Restores a saved gateway override (SecureStore) for this build. */
export const hydrateApiBaseUrl = async (): Promise<string> => {
  const override = await getStoredGatewayUrl();
  runtimeApiUrl = resolveRuntimeUrl(override);
  return runtimeApiUrl;
};

export const getApiBaseUrl = (): string => runtimeApiUrl;

export const isApiBaseUrlConfigured = (): boolean => Boolean(runtimeApiUrl);

/**
 * Applies a gateway URL at runtime. Returns false when the value is invalid or
 * is cleartext in a production build, in which case nothing is changed.
 */
export const setRuntimeApiBaseUrl = (url: string): boolean => {
  const cleaned = normalizeApiUrl(url);
  if (!cleaned) return false;
  if (!IS_DEV_BUILD && isCleartextUrl(cleaned)) return false;
  runtimeApiUrl = cleaned;
  return true;
};

export const getTerminalBaseUrl = (): string => {
  const override = normalizeApiUrl(process.env.EXPO_PUBLIC_TERMINAL_URL);
  if (override && (IS_DEV_BUILD || !isCleartextUrl(override))) return override;
  return runtimeApiUrl;
};
