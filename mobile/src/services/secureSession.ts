import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const SESSION_KEY = "nexpulse.session.id";
const THEME_KEY = "nexpulse.theme.mode";
const GATEWAY_URL_KEY = "nexpulse.gateway.url";

// Fallback for web preview only; native iOS/Android always use Expo SecureStore.
const memoryFallback = new Map<string, string>();

const setItem = async (key: string, value: string): Promise<void> => {
  if (Platform.OS === "web") {
    memoryFallback.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
};

const getItem = async (key: string): Promise<string | null> => {
  if (Platform.OS === "web") {
    return memoryFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
};

const deleteItem = async (key: string): Promise<void> => {
  if (Platform.OS === "web") {
    memoryFallback.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
};

export const getStoredSessionId = () => getItem(SESSION_KEY);
export const setStoredSessionId = (id: string) => setItem(SESSION_KEY, id);
export const clearStoredSessionId = () => deleteItem(SESSION_KEY);

// Generic preference storage. Non-secret preferences (theme id, font size,
// favourites, recents) use the same hardened store so the app never falls back
// to an unencrypted store on native.
export const getStoredValue = (key: string) => getItem(key);
export const setStoredValue = (key: string, value: string) => setItem(key, value);
export const clearStoredValue = (key: string) => deleteItem(key);

export const getStoredThemeMode = () => getItem(THEME_KEY);
export const setStoredThemeMode = (mode: string) => setItem(THEME_KEY, mode);

export const getStoredGatewayUrl = () => getItem(GATEWAY_URL_KEY);
export const setStoredGatewayUrl = (url: string) => setItem(GATEWAY_URL_KEY, url);
export const clearStoredGatewayUrl = () => deleteItem(GATEWAY_URL_KEY);
