import { useEffect, useState } from "react";
import { Keyboard } from "react-native";

/**
 * Tracks IME visibility so bottom-anchored UI can drop its navigation-bar
 * inset while the keyboard is open (the IME already covers that area).
 */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return visible;
}
