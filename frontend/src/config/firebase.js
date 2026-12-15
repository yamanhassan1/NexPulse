import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "nexpulse-3a2c3.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "nexpulse-3a2c3",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "nexpulse-3a2c3.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "786531551124",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:786531551124:web:cfb23615e88551bd7ab181",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-WGS4FKFPC2",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
