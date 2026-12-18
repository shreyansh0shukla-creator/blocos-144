import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBvFPDU5Za_LJls9i0Z5-g1nEypz5GhicQ",
  authDomain: "blocos-144.firebaseapp.com",
  projectId: "blocos-144",
  storageBucket: "blocos-144.firebasestorage.app",
  messagingSenderId: "332691847364",
  appId: "1:332691847364:android:766bc8bccfec369a8cb191"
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
      clientId: "332691847364-ckknntffltbvtcr39s9rr5ghfh35onfs.apps.googleusercontent.com",
      scopes: ["profile", "email"],
      grantOfflineAccess: false
    });
    googleAuthInitialized = true;
  }
  return GoogleAuth;
}

export async function signInWithGoogle() {
  const GoogleAuth = await ensureGoogleAuthInit();
  if (GoogleAuth) {
    const googleUser = await GoogleAuth.signIn();
    const idToken = googleUser?.authentication?.idToken;
    if (!idToken) throw new Error("Google ID Token nahi mila (SHA-1 check karein).");
    const credential = GoogleAuthProvider.credential(idToken);
    return await signInWithCredential(auth, credential);
  } else {
    const provider = new GoogleAuthProvider();
    return await signInWithPopup(auth, provider);
  }
}

export async function signOutUser() {
  try {
    const GoogleAuth = await ensureGoogleAuthInit();
    if (GoogleAuth && typeof GoogleAuth.signOut === "function") {
      await GoogleAuth.signOut();
    }
  } catch (err) {
    console.warn("Native GoogleAuth signOut warning:", err);
  }
  await signOut(auth);
}

export { onAuthStateChanged };
