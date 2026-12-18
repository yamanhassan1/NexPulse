import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import { hydrateApiBaseUrl } from "../constants/config";
import { ApiError, setActiveSessionId, setUnauthorizedHandler } from "../services/apiClient";
import { fetchCurrentUser, logoutSession } from "../services/authService";
import type { User } from "../types/api";

interface AuthContextValue {
  user: User | null;
  bootstrapped: boolean;
  connectionError: string | null;
  setAuthenticatedUser: (user: User | null) => void;
  restoreSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  bootstrapped: false,
  connectionError: null,
  setAuthenticatedUser: () => {},
  restoreSession: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const restoreSession = useCallback(async () => {
    setConnectionError(null);
    await hydrateApiBaseUrl();
    try {
      const me = await fetchCurrentUser();
      setUser(me?._id ? me : null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await setActiveSessionId(null);
        setUser(null);
      } else {
        setConnectionError(
          (error as Error)?.message || "Could not reach NexPulse server.",
        );
      }
    } finally {
      setBootstrapped(true);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });
    void restoreSession();
    return () => setUnauthorizedHandler(null);
  }, [restoreSession]);

  const logout = useCallback(async () => {
    await logoutSession();
    if (Platform.OS === "android") {
      // Clear Credential Manager state so the next sign-in starts fresh.
      const { clearGoogleCredentialState } = await import("../services/googleAuth");
      await clearGoogleCredentialState();
    }
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      bootstrapped,
      connectionError,
      setAuthenticatedUser: setUser,
      restoreSession,
      logout,
    }),
    [user, bootstrapped, connectionError, restoreSession, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
