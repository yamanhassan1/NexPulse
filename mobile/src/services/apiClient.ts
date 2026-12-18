import { getApiBaseUrl } from "../constants/config";
import {
  clearStoredSessionId,
  getStoredSessionId,
  setStoredSessionId,
} from "./secureSession";

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

let sessionCache: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export const setUnauthorizedHandler = (fn: (() => void) | null): void => {
  onUnauthorizedCallback = fn;
};

export const getActiveSessionId = async (): Promise<string | null> => {
  if (sessionCache) return sessionCache;
  sessionCache = await getStoredSessionId();
  return sessionCache;
};

export const setActiveSessionId = async (id: string | null): Promise<void> => {
  sessionCache = id;
  if (id) {
    await setStoredSessionId(id);
  } else {
    await clearStoredSessionId();
  }
};

export const extractSessionCookie = (setCookieHeader: string | null): string | null => {
  if (!setCookieHeader) return null;
  const match = /(?:^|,\s*|\s)session=([0-9a-f-]{36})/i.exec(setCookieHeader);
  return match ? match[1] : null;
};

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  skipAuthRedirect?: boolean;
  /** "text" returns the raw response body instead of parsed JSON. */
  responseType?: "json" | "text";
}

export const apiRequest = async <T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> => {
  const {
    method = "GET",
    body,
    headers = {},
    timeoutMs = 15000,
    signal,
    skipAuthRedirect = false,
    responseType = "json",
  } = options;

  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new ApiError(
      "NexPulse API URL is not configured for this build. Set EXPO_PUBLIC_API_URL to an https:// gateway URL.",
      0,
      "CONFIG_ERROR",
    );
  }
  const sessionId = await getActiveSessionId();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort);

  try {
    const requestHeaders: Record<string, string> = {
      Accept: "application/json",
      ...headers,
    };

    if (body !== undefined && !requestHeaders["Content-Type"]) {
      requestHeaders["Content-Type"] = "application/json";
    }
    if (sessionId) {
      requestHeaders.Cookie = `session=${sessionId}`;
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "include",
      signal: controller.signal,
    });

    const newCookie = extractSessionCookie(response.headers.get("set-cookie"));
    if (newCookie) {
      await setActiveSessionId(newCookie);
    }

    const text = await response.text();
    if (response.ok && responseType === "text") {
      return text as unknown as T;
    }
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      if (response.status === 401 && !skipAuthRedirect) {
        await setActiveSessionId(null);
        onUnauthorizedCallback?.();
      }
      const message =
        (typeof parsed?.message === "string" && parsed.message) ||
        `Request failed (${response.status})`;
      const code = typeof parsed?.code === "string" ? parsed.code : undefined;
      throw new ApiError(message, response.status, code, parsed);
    }

    return (parsed as T) ?? ({} as T);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if ((error as Error)?.name === "AbortError") {
      throw new ApiError("Request timed out or was cancelled.", 0, "ABORTED");
    }
    throw new ApiError(
      (error as Error)?.message || "Unable to reach NexPulse server.",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onExternalAbort);
  }
};
