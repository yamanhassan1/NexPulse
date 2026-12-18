// Firebase Identity Toolkit error messages, shared by email/password and
// Google sign-in. Kept free of React Native imports so it is unit-testable.

export const mapFirebaseError = (code: string): string => {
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
