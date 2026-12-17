import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// Note: apna existing firebaseConfig aur db import same rakhein
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "the-prepper-d292d.firebaseapp.com",
  projectId: "the-prepper-d292d",
  storageBucket: "the-prepper-d292d.appspot.com",
  messagingSenderId: "463498235080",
  appId: "YOUR_APP_ID"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let googleAuthInitialized = false;

async function ensureGoogleAuthInit() {
  const isNative = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
  if (!isNative) return null;

  const GoogleAuth = window.Capacitor.Plugins && window.Capacitor.Plugins.GoogleAuth;
  if (!GoogleAuth) throw new Error("GoogleAuth plugin missing in APK build.");

  if (!googleAuthInitialized) {
    await GoogleAuth.initialize({
      clientId: "463498235080-l1d6pl783b6fg5nd3c0m6rrq2paqel4d.apps.googleusercontent.com",
      scopes: ["profile", "email"],
      grantOfflineAccess: true
    });
    googleAuthInitialized = true;
  }
  return GoogleAuth;
}

export async function signInWithGoogle() {
  const GoogleAuth = await ensureGoogleAuthInit();
  if (GoogleAuth) {
    // Native Android Sign-In
    const googleUser = await GoogleAuth.signIn();
    const idToken = googleUser?.authentication?.idToken;
    if (!idToken) throw new Error("Google ID Token nahi mila (SHA-1 check karein).");
    const credential = GoogleAuthProvider.credential(idToken);
    return await signInWithCredential(auth, credential);
  } else {
    // Web fallback
    const provider = new GoogleAuthProvider();
    return await signInWithPopup(auth, provider);
  }
}

export async function signOutUser() {
  // 1. Pehle Native GoogleAuth session clear karo (taaki next time account picker aaye)
  try {
    const GoogleAuth = await ensureGoogleAuthInit();
    if (GoogleAuth && typeof GoogleAuth.signOut === "function") {
      await GoogleAuth.signOut();
    }
  } catch (err) {
    console.warn("Native GoogleAuth signOut warning:", err);
  }

  // 2. Fir Firebase Auth session clear karo
  await signOut(auth);
}

export { onAuthStateChanged };
