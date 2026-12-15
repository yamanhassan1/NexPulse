import { FIREBASE_WEB_API_KEY } from "../constants/config";
import type { User } from "../types/api";
import { apiRequest, setActiveSessionId } from "./apiClient";

const IDENTITY_TOOLKIT = "https://identitytoolkit.googleapis.com/v1";

interface FirebaseAuthResponse {
  idToken: string;
  email: string;
  localId: string;
  displayName?: string;
}

interface FirebaseLookupResponse {
  users?: Array<{
    localId: string;
    email?: string;
    emailVerified?: boolean;
    displayName?: string;
  }>;
}

export interface SignUpResult {
  /** The web app sends a verification link and only signs in afterwards. */
  verificationSent: boolean;
  email: string;
}

const mapFirebaseError = (code: string): string => {
  switch (code) {
    case "INVALID_LOGIN_CREDENTIALS":
    case "INVALID_PASSWORD":
    case "EMAIL_NOT_FOUND":
      return "Incorrect email or password.";
    case "EMAIL_EXISTS":
      return "An account with this email already exists.";
    case "WEAK_PASSWORD":
      return "Password must be at least 8 characters.";
    case "TOO_MANY_ATTEMPTS_TRY_LATER":
      return "Too many attempts. Please try again later.";
    case "USER_DISABLED":
      return "This account has been disabled.";
    case "EMAIL_NOT_VERIFIED":
      return "Verify your email address before signing in. Check your inbox for the verification link.";
    default:
      return code ? `Authentication failed (${code}).` : "Authentication failed.";
  }
};

const callFirebaseRest = async <T>(
  endpoint: string,
  payload: Record<string, unknown>,
): Promise<T> => {
  if (!FIREBASE_WEB_API_KEY) {
    throw new Error(
      "Missing EXPO_PUBLIC_FIREBASE_API_KEY in mobile/.env.",
    );
  }
  const response = await fetch(
    `${IDENTITY_TOOLKIT}/${endpoint}?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  const data = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const errObj = data?.error as { message?: string } | undefined;
    throw new Error(mapFirebaseError(errObj?.message || ""));
  }
  return data as T;
};

const sendVerificationEmail = async (idToken: string): Promise<void> => {
  await callFirebaseRest("accounts:sendOobCode", {
    requestType: "VERIFY_EMAIL",
    idToken,
  });
};

const isEmailVerified = async (idToken: string): Promise<boolean> => {
  const lookup = await callFirebaseRest<FirebaseLookupResponse>("accounts:lookup", {
    idToken,
  });
  return Boolean(lookup.users?.[0]?.emailVerified);
};

const establishSession = (idToken: string): Promise<User> =>
  apiRequest<User>("/api/auth/login", {
    method: "POST",
    body: { token: idToken },
    skipAuthRedirect: true,
  });

export const signInWithEmail = async (
  email: string,
  password: string,
): Promise<User> => {
  const fb = await callFirebaseRest<FirebaseAuthResponse>(
    "accounts:signInWithPassword",
    { email: email.trim(), password, returnSecureToken: true },
  );

  // Mirrors the web app: an unverified account cannot start a session, and the
  // verification link is re-sent so the user can continue immediately.
  if (!(await isEmailVerified(fb.idToken))) {
    await sendVerificationEmail(fb.idToken).catch(() => {});
    throw new Error(mapFirebaseError("EMAIL_NOT_VERIFIED"));
  }

  return establishSession(fb.idToken);
};

export const signUpWithEmail = async (
  name: string,
  email: string,
  password: string,
): Promise<SignUpResult> => {
  const fb = await callFirebaseRest<FirebaseAuthResponse>("accounts:signUp", {
    email: email.trim(),
    password,
    returnSecureToken: true,
  });

  if (name.trim()) {
    await callFirebaseRest("accounts:update", {
      idToken: fb.idToken,
      displayName: name.trim(),
      returnSecureToken: false,
    }).catch(() => {});
  }

  await sendVerificationEmail(fb.idToken);
  return { verificationSent: true, email: email.trim() };
};

export const resendVerificationEmail = async (
  email: string,
  password: string,
): Promise<void> => {
  const fb = await callFirebaseRest<FirebaseAuthResponse>(
    "accounts:signInWithPassword",
    { email: email.trim(), password, returnSecureToken: true },
  );
  await sendVerificationEmail(fb.idToken);
};

/**
 * Exchanges a Google ID token (obtained with expo-auth-session) for a Firebase
 * ID token, then for a gateway session. The backend remains the only place that
 * issues sessions, so mobile never bypasses server-side auth.
 */
export const signInWithGoogleIdToken = async (
  googleIdToken: string,
  requestUri: string,
): Promise<User> => {
  const fb = await callFirebaseRest<FirebaseAuthResponse>("accounts:signInWithIdp", {
    postBody: `id_token=${encodeURIComponent(googleIdToken)}&providerId=google.com`,
    requestUri,
    returnSecureToken: true,
  });
  return establishSession(fb.idToken);
};

export const sendPasswordReset = async (email: string): Promise<void> => {
  await callFirebaseRest("accounts:sendOobCode", {
    requestType: "PASSWORD_RESET",
    email: email.trim(),
  });
};

export const fetchCurrentUser = (): Promise<User> =>
  apiRequest<User>("/api/me", { skipAuthRedirect: true });

export const logoutSession = async (): Promise<void> => {
  try {
    await apiRequest("/api/auth/logout", {
      method: "POST",
      skipAuthRedirect: true,
    });
  } finally {
    await setActiveSessionId(null);
  }
};
