// Platform-independent orchestration for Google sign-in on Android.
//
// Credential Manager only obtains the Google ID token. The existing NexPulse
// architecture stays intact: the token is exchanged with Firebase Identity
// Toolkit for a Firebase ID token, and that token is exchanged with the
// NexPulse gateway for the session cookie persisted in SecureStore.
//
// Kept free of native imports so it runs under the Node test runner.

export type GoogleSignInStrategy = "credential-manager" | "auth-session";

/** Android uses Credential Manager; iOS and web keep the expo-auth-session flow. */
export const selectGoogleSignInStrategy = (
  platform: string,
): GoogleSignInStrategy =>
  platform === "android" ? "credential-manager" : "auth-session";

export type GoogleSignInErrorCode =
  | "cancelled"
  | "unavailable"
  | "no-id-token"
  | "firebase"
  | "gateway"
  | "unknown";

export class GoogleSignInError extends Error {
  code: GoogleSignInErrorCode;
  cause?: unknown;

  constructor(code: GoogleSignInErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "GoogleSignInError";
    this.code = code;
    this.cause = cause;
  }
}

export type GoogleCredentialResult =
  | { type: "success"; idToken?: string | null }
  | { type: "cancelled" };

export interface GoogleSignInDependencies<TUser = unknown> {
  /** Opens the native Credential Manager sheet and resolves the Google ID token. */
  getCredential: () => Promise<GoogleCredentialResult>;
  /** Firebase Identity Toolkit `signInWithIdp`; resolves a Firebase ID token. */
  exchangeWithFirebase: (googleIdToken: string) => Promise<string>;
  /** NexPulse gateway `/api/auth/login`; persists the session and resolves the user. */
  establishSession: (firebaseIdToken: string) => Promise<TUser>;
}

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

/**
 * Runs one Google sign-in attempt end to end. Each stage reports its own error
 * code so the UI can distinguish cancellation, configuration problems, Firebase
 * rejections and gateway failures. Tokens are never included in the messages.
 */
export const completeGoogleSignIn = async <TUser>(
  deps: GoogleSignInDependencies<TUser>,
): Promise<TUser> => {
  let credential: GoogleCredentialResult;
  try {
    credential = await deps.getCredential();
  } catch (error) {
    if (error instanceof GoogleSignInError) throw error;
    throw new GoogleSignInError(
      "unavailable",
      messageOf(error, "Google sign-in is unavailable on this device."),
      error,
    );
  }

  if (credential.type === "cancelled") {
    throw new GoogleSignInError("cancelled", "Google sign-in was cancelled.");
  }

  const googleIdToken = credential.idToken?.trim();
  if (!googleIdToken) {
    throw new GoogleSignInError(
      "no-id-token",
      "Google did not return an ID token. Try again.",
    );
  }

  let firebaseIdToken: string;
  try {
    firebaseIdToken = await deps.exchangeWithFirebase(googleIdToken);
  } catch (error) {
    throw new GoogleSignInError(
      "firebase",
      messageOf(error, "Firebase could not verify the Google account."),
      error,
    );
  }

  try {
    return await deps.establishSession(firebaseIdToken);
  } catch (error) {
    throw new GoogleSignInError(
      "gateway",
      messageOf(error, "Could not start a NexPulse session."),
      error,
    );
  }
};

/**
 * Clears the Credential Manager state on sign-out. Signing out of NexPulse must
 * never fail because the native credential store could not be cleared.
 */
export const attemptCredentialStateClear = async (
  clear: () => Promise<void>,
): Promise<boolean> => {
  try {
    await clear();
    return true;
  } catch {
    return false;
  }
};

/** User-facing copy for the sign-in screen; never includes tokens. */
export const googleSignInErrorMessage = (error: unknown): string => {
  if (error instanceof GoogleSignInError) {
    switch (error.code) {
      case "cancelled":
        return "Google sign-in was cancelled.";
      case "unavailable":
        return error.message || "Google sign-in is unavailable on this device.";
      case "no-id-token":
        return "Google did not return an ID token. Try again.";
      case "firebase":
        return error.message || "Firebase could not verify the Google account.";
      case "gateway":
        return error.message || "Could not start a NexPulse session.";
      default:
        return "Google sign-in failed. Try again.";
    }
  }
  return messageOf(error, "Google sign-in failed. Try again.");
};
