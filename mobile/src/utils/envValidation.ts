export interface EnvValidationResult {
  valid: boolean;
  warnings: string[];
  errors: string[];
  hasFirebaseKey: boolean;
  apiUrl: string;
}

export function validateMobileEnv(env: {
  apiUrl?: string;
  terminalUrl?: string;
  firebaseApiKey?: string;
}): EnvValidationResult {
  const warnings: string[] = [];
  const errors: string[] = [];

  const apiUrl = (env.apiUrl || "").trim();
  if (!apiUrl) {
    errors.push("API Gateway URL is missing.");
  } else if (!/^https?:\/\/.+/.test(apiUrl)) {
    errors.push("API Gateway URL must start with http:// or https://.");
  }

  const terminalUrl = (env.terminalUrl || "").trim();
  if (terminalUrl && !/^https?:\/\/.+/.test(terminalUrl)) {
    errors.push("Terminal URL override must start with http:// or https://.");
  }

  const firebaseKey = (env.firebaseApiKey || "").trim();
  const hasFirebaseKey = Boolean(firebaseKey && firebaseKey !== "your-firebase-web-api-key");
  if (!hasFirebaseKey) {
    warnings.push(
      "EXPO_PUBLIC_FIREBASE_API_KEY is not configured; email/password sign-in requires a valid Firebase Web API key.",
    );
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    hasFirebaseKey,
    apiUrl,
  };
}
