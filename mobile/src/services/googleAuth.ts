// Fallback for platforms without a native Credential Manager implementation.
// Android resolves to googleAuth.android.ts via Metro's platform extensions.
// iOS and web keep using the expo-auth-session flow in GoogleAuthButton.
import type { User } from "../types/api";
import { GoogleSignInError } from "./googleAuthCore";

export const signInWithGoogleCredential = async (): Promise<User> => {
  throw new GoogleSignInError(
    "unavailable",
    "Google Credential Manager is only available on Android.",
  );
};

export const clearGoogleCredentialState = async (): Promise<void> => {};
