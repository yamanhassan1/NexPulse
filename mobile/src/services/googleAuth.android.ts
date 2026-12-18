// Android Google sign-in through Credential Manager (Google Identity
// Services). This module only replaces how the Google ID token is obtained:
// the Firebase Identity Toolkit exchange and the NexPulse gateway session
// exchange below are the same ones the browser flow uses.
import {
  GoogleOneTapSignIn,
  isErrorWithCode,
  statusCodes,
} from "react-native-nitro-google-signin";
import { GOOGLE_WEB_CLIENT_ID } from "../constants/config";
import type { User } from "../types/api";
import {
  establishGatewaySession,
  exchangeGoogleIdTokenForFirebase,
} from "./authService";
import {
  completeGoogleSignIn,
  GoogleSignInError,
  type GoogleCredentialResult,
} from "./googleAuthCore";

let configured = false;
let inFlight: Promise<User> | null = null;

const configure = (): void => {
  if (configured) return;
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new GoogleSignInError(
      "unavailable",
      "Google sign-in is not configured. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.",
    );
  }
  // Credential Manager's server client ID must be the Web OAuth client ID,
  // never the Android OAuth client ID.
  GoogleOneTapSignIn.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    offlineAccess: false,
    autoSelectOnSignIn: false,
  });
  configured = true;
};

const mapNativeError = (error: unknown): GoogleSignInError => {
  if (error instanceof GoogleSignInError) return error;
  if (isErrorWithCode(error)) {
    switch (error.code) {
      case statusCodes.SIGN_IN_CANCELLED:
        return new GoogleSignInError("cancelled", "Google sign-in was cancelled.", error);
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        return new GoogleSignInError(
          "unavailable",
          "Google Play Services is missing or out of date on this device.",
          error,
        );
      case statusCodes.DEVELOPER_ERROR:
        return new GoogleSignInError(
          "unavailable",
          "Google sign-in is misconfigured for this app build.",
          error,
        );
      default:
        break;
    }
  }
  return new GoogleSignInError(
    "unavailable",
    error instanceof Error && error.message
      ? error.message
      : "Google sign-in is unavailable on this device.",
    error,
  );
};

/** Opens the Credential Manager sheet and returns the Google ID token. */
const getCredential = async (): Promise<GoogleCredentialResult> => {
  try {
    await GoogleOneTapSignIn.checkPlayServices();
    let response = await GoogleOneTapSignIn.signIn();
    if (response.type === "noSavedCredentialFound") {
      // No previously authorized account: show the full account picker.
      response = await GoogleOneTapSignIn.presentExplicitSignIn();
    }
    if (response.type === "success") {
      return { type: "success", idToken: response.data?.idToken };
    }
    return { type: "cancelled" };
  } catch (error) {
    throw mapNativeError(error);
  }
};

export const signInWithGoogleCredential = (): Promise<User> => {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    configure();
    return completeGoogleSignIn<User>({
      getCredential,
      exchangeWithFirebase: exchangeGoogleIdTokenForFirebase,
      establishSession: establishGatewaySession,
    });
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
};

/** Clears Credential Manager state during sign-out (best effort). */
export const clearGoogleCredentialState = async (): Promise<void> => {
  try {
    await GoogleOneTapSignIn.signOut();
  } catch {
    // Signing out of NexPulse must not fail because Google state could not be cleared.
  }
};
