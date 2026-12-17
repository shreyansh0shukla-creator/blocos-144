import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// TODO: Replace with your Firebase Web Config
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

const SYNC_PREFIX = "blocos_"; // Sirf BlocOS ke keys sync honge
const EXCLUDE_KEYS = ["blocos_device_only_theme", "blocos_last_notif_id"];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let unsubscribeSnapshot = null;
let syncTimer = null;
let isApplyingRemote = false;
let lastSyncedSnapshot = "";

function isSyncableKey(key) {
  return key && key.startsWith(SYNC_PREFIX) && !EXCLUDE_KEYS.includes(key);
}

function collectLocalState() {
  const state = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (isSyncableKey(key)) {
      state[key] = localStorage.getItem(key);
    }
  }
  return state;
}

function applyRemoteState(remoteState) {
  if (!remoteState || typeof remoteState !== "object") return;
  isApplyingRemote = true;
  try {
    Object.entries(remoteState).forEach(([key, value]) => {
      if (isSyncableKey(key) && typeof value === "string") {
        localStorage.setItem(key, value);
      }
    });
    lastSyncedSnapshot = JSON.stringify(collectLocalState());
    window.dispatchEvent(new CustomEvent("blocos:remote-synced"));
  } finally {
    isApplyingRemote = false;
  }
}

export async function signInWithGoogle() {
  const isNative = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
  if (isNative) {
    const GoogleAuth = window.Capacitor.Plugins.GoogleAuth;
    const googleUser = await GoogleAuth.signIn();
    const idToken = googleUser.authentication.idToken;
    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(auth, credential);
  } else {
    const provider = new GoogleAuthProvider();
    return signInWithPopup(auth, provider);
  }
}

export async function signOutUser() {
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  const isNative = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
  if (isNative && window.Capacitor.Plugins.GoogleAuth) {
    await window.Capacitor.Plugins.GoogleAuth.signOut().catch(() => {});
  }
  return signOut(auth);
}

export function scheduleCloudSync() {
  if (!currentUser || isApplyingRemote) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    const state = collectLocalState();
    const serialized = JSON.stringify(state);
    if (serialized === lastSyncedSnapshot) return;

    const ref = doc(db, "users", currentUser.uid, "appData", "state");
    await setDoc(ref, { payload: state, updatedAt: Date.now() }, { merge: true });
    lastSyncedSnapshot = serialized;
  }, 800);
}

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  if (!user) return;

  const ref = doc(db, "users", user.uid, "appData", "state");
  unsubscribeSnapshot = onSnapshot(ref, (docSnap) => {
    if (docSnap.metadata.hasPendingWrites) return;
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && data.payload) {
        const incoming = JSON.stringify(data.payload);
        if (incoming !== lastSyncedSnapshot) {
          applyRemoteState(data.payload);
        }
      }
    } else {
      scheduleCloudSync();
    }
  });
});

// Hook localStorage.setItem & removeItem cleanly
const origSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = function (key, value) {
  origSetItem(key, value);
  if (isSyncableKey(key) && !isApplyingRemote) scheduleCloudSync();
};

const origRemoveItem = localStorage.removeItem.bind(localStorage);
localStorage.removeItem = function (key) {
  origRemoveItem(key);
  if (isSyncableKey(key) && !isApplyingRemote) scheduleCloudSync();
};
