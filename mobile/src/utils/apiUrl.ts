// Environment-aware NexPulse API URL resolution.
//
// Three supported setups:
//   - Android emulator:  http://10.0.2.2:8000  (host loopback)
//   - Physical device:   http://127.0.0.1:8000 (adb reverse tcp:8000 tcp:8000)
//                        or a LAN address configured in the app / env
//   - Staging/production: an https:// gateway URL only
//
// Development builds (__DEV__) accept HTTP. Production builds refuse cleartext
// so a development URL can never be used by a release build by accident.
// Kept free of React Native imports so it runs under the Node test runner.

export type ApiUrlSource = "stored" | "configured" | "dev-default" | "none";

export interface ResolveApiUrlInput {
  /** EXPO_PUBLIC_API_URL baked into the build. */
  configured?: string | null;
  /** Runtime override saved in SecureStore (Profile / sign-in gateway field). */
  stored?: string | null;
  platform: string;
  /** True for development builds (React Native __DEV__). */
  isDev: boolean;
}

export interface ResolveApiUrlResult {
  url: string | null;
  source: ApiUrlSource;
  /** Cleartext candidates refused because this is a production build. */
  rejectedCleartext: string[];
}

/** Emulator host loopback; localhost for iOS/web simulators. */
export const devApiUrlForPlatform = (platform: string): string =>
  platform === "android" ? "http://10.0.2.2:8000" : "http://localhost:8000";

/** Trims whitespace and trailing slashes; rejects non-http(s) values. */
export const normalizeApiUrl = (value?: string | null): string | null => {
  const trimmed = (value ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  if (!/^https?:\/\/[^\s/]+/i.test(trimmed)) return null;
  return trimmed;
};

export const isCleartextUrl = (url: string): boolean => /^http:\/\//i.test(url);

export const resolveApiUrl = ({
  configured,
  stored,
  platform,
  isDev,
}: ResolveApiUrlInput): ResolveApiUrlResult => {
  const rejectedCleartext: string[] = [];
  const accepted = (value: string | null): value is string => {
    if (!value) return false;
    if (!isDev && isCleartextUrl(value)) {
      rejectedCleartext.push(value);
      return false;
    }
    return true;
  };

  const storedUrl = normalizeApiUrl(stored);
  if (storedUrl && accepted(storedUrl)) {
    return { url: storedUrl, source: "stored", rejectedCleartext };
  }

  const configuredUrl = normalizeApiUrl(configured);
  if (configuredUrl && accepted(configuredUrl)) {
    return { url: configuredUrl, source: "configured", rejectedCleartext };
  }

  if (isDev) {
    return {
      url: devApiUrlForPlatform(platform),
      source: "dev-default",
      rejectedCleartext,
    };
  }

  return { url: null, source: "none", rejectedCleartext };
};
