// =========================================================================
// BlocOS 144 — Email-Only Firebase Sync & Native Android Notifications
// No Google Auth, No Password, Zero code:10 errors
// =========================================================================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyA-REPLACE_IF_NEEDED",
  authDomain: "blocos-144.firebaseapp.com",
  projectId: "blocos-144",
  storageBucket: "blocos-144.firebasestorage.app",
  messagingSenderId: "332691847364",
  appId: "1:332691847364:android:0000000000000000"
};

let db = null;
try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
} catch (e) {
  console.warn('Firebase init skipped (offline/invalid config):', e);
}

const EMAIL_STORAGE_KEY = 'blocos144_sync_email';

export function sanitizeEmailKey(email) {
  return String(email || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_');
}

export function getSavedSyncEmail() {
  try {
    return window.localStorage.getItem(EMAIL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedSyncEmail(email) {
  try {
    window.localStorage.setItem(EMAIL_STORAGE_KEY, String(email || '').trim().toLowerCase());
  } catch {}
}

export async function pullStateFromCloud(email) {
  if (!db) throw new Error('Firebase unavailable');
  const key = sanitizeEmailKey(email);
  if (!key) throw new Error('Valid email required');
  const ref = doc(db, 'users', key, 'appData', 'state');
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return snap.data();
  }
  return null;
}

export async function pushStateToCloud(email, stateObj) {
  if (!db) throw new Error('Firebase unavailable');
  const key = sanitizeEmailKey(email);
  if (!key) throw new Error('Valid email required');
  const ref = doc(db, 'users', key, 'appData', 'state');
  await setDoc(ref, {
    ...stateObj,
    updatedAt: new Date().toISOString()
  }, { merge: true });
}

// =========================================================================
// Native Capacitor Local Notifications Helper (Android Background Alerts)
// =========================================================================
function getLocalNotifPlugin() {
  try {
    return window.Capacitor &&
      window.Capacitor.Plugins &&
      window.Capacitor.Plugins.LocalNotifications
      ? window.Capacitor.Plugins.LocalNotifications
      : null;
  } catch {
    return null;
  }
}

export async function requestNativeNotificationPermission() {
  const LN = getLocalNotifPlugin();
  if (!LN) return false;
  try {
    const res = await LN.requestPermissions();
    return res && res.display === 'granted';
  } catch {
    return false;
  }
}

export async function fireNativeNotificationNow(title, body, id = null) {
  const LN = getLocalNotifPlugin();
  if (!LN) return false;
  try {
    await LN.schedule({
      notifications: [{
        id: id || Math.floor(Math.random() * 1000000),
        title,
        body,
        schedule: { at: new Date(Date.now() + 500) },
        smallIcon: 'ic_stat_icon_config_sample'
      }]
    });
    return true;
  } catch {
    return false;
  }
}

export async function syncNativeCustomNotifications(customList = []) {
  const LN = getLocalNotifPlugin();
  if (!LN) return;
  try {
    const pending = await LN.getPending();
    if (pending && pending.notifications && pending.notifications.length) {
      await LN.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
    }
    const toSchedule = [];
    customList.forEach((item, idx) => {
      if (!item.enabled || !item.time) return;
      const [hh, mm] = item.time.split(':').map(Number);
      if (isNaN(hh) || isNaN(mm)) return;
      const notifId = 5000 + idx;
      if (item.repeat === 'daily') {
        toSchedule.push({
          id: notifId,
          title: `⏰ ${item.title}`,
          body: item.message || `Scheduled reminder for ${item.time}`,
          schedule: { on: { hour: hh, minute: mm }, repeats: true, allowWhileIdle: true }
        });
      } else {
        const at = new Date();
        at.setHours(hh, mm, 0, 0);
        if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
        toSchedule.push({
          id: notifId,
          title: `⏰ ${item.title}`,
          body: item.message || `Scheduled reminder for ${item.time}`,
          schedule: { at, allowWhileIdle: true }
        });
      }
    });
    if (toSchedule.length > 0) {
      await LN.schedule({ notifications: toSchedule });
    }
  } catch (e) {
    console.warn('Native schedule error:', e);
  }
}
