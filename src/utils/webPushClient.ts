import { auth } from '../lib/firebase';
import { OperatorTaskRecord } from '../types/school';

const SW_DB_NAME = 'lentera_sw_bg_v1';
const SW_STORE_NAME = 'kv';
const EXTERNAL_NOTIF_PREF_KEY = 'lentera_external_notif_enabled';

export interface SwSessionPayload {
  loggedIn: boolean;
  uid?: string;
  role?: string;
  displayName?: string;
  classIds?: string[];
  linkedStudentIds?: string[];
  externalNotifEnabled?: boolean;
  updatedAt?: number;
}

export interface BackgroundPushDispatchInput {
  title: string;
  message: string;
  url?: string;
  tag?: string;
  kind?: string;
  targetUids?: string[];
  targetRoles?: string[];
  targetClassId?: string;
  includeAdmin?: boolean;
  excludeSelf?: boolean;
  requireInteraction?: boolean;
  vibrate?: number[];
}

function readExternalNotifPref(): boolean {
  try {
    const raw = window.localStorage.getItem(EXTERNAL_NOTIF_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function openClientSwDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SW_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SW_STORE_NAME)) {
        db.createObjectStore(SW_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

async function clientIdbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await openClientSwDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(SW_STORE_NAME, 'readwrite');
      tx.objectStore(SW_STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB failures
  }
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function getActiveSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
    if (existing) return existing;

    if (!import.meta.env.PROD) {
      return await navigator.serviceWorker.register('/sw-notifications.js', { scope: '/' });
    }

    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
    ]);
    return readyReg;
  } catch {
    return null;
  }
}

async function postToSw(message: Record<string, unknown>): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage(message);
      return;
    }
    const reg = await getActiveSwRegistration();
    reg?.active?.postMessage(message);
  } catch {
    // Ignore worker message errors
  }
}

export async function syncSwSessionState(session: SwSessionPayload): Promise<void> {
  const payload: SwSessionPayload = {
    ...session,
    externalNotifEnabled:
      session.externalNotifEnabled !== undefined
        ? session.externalNotifEnabled
        : readExternalNotifPref(),
    updatedAt: Date.now(),
  };
  await clientIdbSet('session', payload);
  await postToSw({ type: 'SET_SESSION', session: payload });
}

export async function getWebPushStatus(): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }
  const permission = Notification.permission;
  if (!isWebPushSupported()) {
    return { supported: false, permission, subscribed: false };
  }
  try {
    const reg = await getActiveSwRegistration();
    const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
    return {
      supported: true,
      permission,
      subscribed: Boolean(sub),
    };
  } catch {
    return { supported: true, permission, subscribed: false };
  }
}

let cachedVapidPublicKey: string | null = null;

async function fetchVapidPublicKey(): Promise<string | null> {
  if (cachedVapidPublicKey) return cachedVapidPublicKey;
  try {
    const res = await fetch('/api/push/vapid-public-key');
    if (!res.ok) return null;
    const data = (await res.json()) as { publicKey?: string };
    if (data.publicKey && typeof data.publicKey === 'string') {
      cachedVapidPublicKey = data.publicKey;
      await clientIdbSet('vapid_public_key', data.publicKey);
      return data.publicKey;
    }
  } catch {
    // Ignore network error
  }
  return null;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

let activeUserMeta: {
  uid: string;
  role: string;
  displayName?: string;
  classIds?: string[];
  linkedStudentIds?: string[];
} | null = null;

export function setCurrentPushUserMeta(
  meta: {
    uid: string;
    role: string;
    displayName?: string;
    classIds?: string[];
    linkedStudentIds?: string[];
  } | null
): void {
  activeUserMeta = meta;
}

export async function ensureWebPushSubscribed(userMeta?: {
  uid: string;
  role: string;
  displayName?: string;
  classIds?: string[];
  linkedStudentIds?: string[];
}): Promise<boolean> {
  const meta = userMeta || activeUserMeta;
  if (!meta || !meta.uid) return false;
  activeUserMeta = meta;

  if (!isWebPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  if (!readExternalNotifPref()) return false;

  const user = auth.currentUser;
  if (!user) return false;

  try {
    const reg = await getActiveSwRegistration();
    if (!reg || !reg.pushManager) return false;

    const vapidPublicKey = await fetchVapidPublicKey();
    if (!vapidPublicKey) return false;

    const appServerKeyBytes = urlBase64ToUint8Array(vapidPublicKey);
    let subscription = await reg.pushManager.getSubscription().catch(() => null);

    // If server rotated VAPID keys, re-subscribe cleanly
    if (subscription && subscription.options?.applicationServerKey) {
      const existingKeyBytes = new Uint8Array(subscription.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKeyBytes, appServerKeyBytes)) {
        await subscription.unsubscribe().catch(() => false);
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKeyBytes as BufferSource,
      });
    }

    const idToken = await user.getIdToken();
    const timeZone =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta'
        : 'Asia/Jakarta';

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        role: meta.role,
        displayName: meta.displayName || user.displayName || 'Pengguna',
        classIds: meta.classIds || [],
        linkedStudentIds: meta.linkedStudentIds || [],
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        timeZone,
      }),
    });

    await syncSwSessionState({
      loggedIn: true,
      uid: meta.uid,
      role: meta.role,
      displayName: meta.displayName,
      classIds: meta.classIds,
      linkedStudentIds: meta.linkedStudentIds,
      externalNotifEnabled: true,
    });
    await postToSw({
      type: 'SET_SESSION',
      session: {
        loggedIn: true,
        uid: meta.uid,
        role: meta.role,
        displayName: meta.displayName,
        classIds: meta.classIds,
        linkedStudentIds: meta.linkedStudentIds,
        externalNotifEnabled: true,
        updatedAt: Date.now(),
      },
      vapidPublicKey,
    });

    // Register Periodic Background Sync (when supported by installed Android Chrome/Edge PWA)
    try {
      const periodicSync = (
        reg as ServiceWorkerRegistration & {
          periodicSync?: {
            register: (tag: string, opts: { minInterval: number }) => Promise<void>;
          };
        }
      ).periodicSync;
      if (periodicSync && typeof periodicSync.register === 'function') {
        await periodicSync.register('lentera-bg-reminder-sync', {
          minInterval: 15 * 60 * 1000,
        });
      }
    } catch {
      // Periodic Background Sync is optional and only granted to installed PWAs
    }

    return res.ok;
  } catch {
    return false;
  }
}

export async function unregisterWebPushOnLogout(): Promise<void> {
  activeUserMeta = null;

  // 1. Immediately mark loggedOut in IndexedDB & Service Worker so any in-flight push is suppressed
  await clientIdbSet('session', { loggedIn: false, updatedAt: Date.now() });
  await clientIdbSet('operator_tasks', []);
  await postToSw({ type: 'CLEAR_SESSION' });

  // 2. Unregister device endpoint on server while Firebase auth token is still valid (2.5s timeout guard)
  try {
    const user = auth.currentUser;
    const reg = await getActiveSwRegistration();
    const subscription = reg
      ? await reg.pushManager.getSubscription().catch(() => null)
      : null;

    if (user) {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2500);
      try {
        const idToken = await user.getIdToken();
        await fetch('/api/push/unregister', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            endpoint: subscription?.endpoint || '',
          }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeout);
      }
    }

    if (subscription) {
      await subscription.unsubscribe().catch(() => false);
    }
  } catch {
    // Do not block signOut on push cleanup errors
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
      await navigator.clearAppBadge();
    }
  } catch {
    // Ignore badge cleanup error
  }
}

export async function syncSwAndServerOperatorTasks(
  tasks: OperatorTaskRecord[]
): Promise<void> {
  const compact = tasks
    .filter((t) => t.reminderEnabled && t.status !== 'Selesai')
    .map((t) => ({
      id: t.id,
      title: t.title,
      notes: t.notes || '',
      deadlineDate: t.deadlineDate,
      status: t.status,
      reminderEnabled: Boolean(t.reminderEnabled),
      reminderDate: t.reminderDate || t.deadlineDate,
      reminderTime: t.reminderTime || '08:00',
    }));

  await clientIdbSet('operator_tasks', compact);
  await postToSw({ type: 'SYNC_OPERATOR_TASKS', tasks: compact });

  const user = auth.currentUser;
  if (!user) return;
  try {
    const idToken = await user.getIdToken();
    const timeZone =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta'
        : 'Asia/Jakarta';
    await fetch('/api/push/sync-tasks', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        tasks: compact,
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        timeZone,
      }),
    });
  } catch {
    // Ignore background sync failures
  }
}

export async function snoozeServerOperatorTask(
  task: OperatorTaskRecord,
  minutes = 10
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const alarmKey = `${user.uid}::${task.id}::${task.reminderDate || task.deadlineDate}::${task.reminderTime || '08:00'}`;
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/push/snooze-task', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ alarmKey, minutes }),
    });
  } catch {
    // Ignore snooze sync failures
  }
}

export async function dispatchBackgroundPush(
  input: BackgroundPushDispatchInput
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/push/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
  } catch {
    // Web Push dispatch is best-effort alongside Firestore real-time listeners
  }
}

export async function sendTestBackgroundPush(
  delaySec = 0
): Promise<{ ok: boolean; error?: string; devices?: number; scheduledInSec?: number }> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'Anda belum login.' };
  }
  try {
    // Ensure latest subscription is synced first
    await ensureWebPushSubscribed();
    const idToken = await user.getIdToken();
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ delaySec }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      devices?: number;
      scheduledInSec?: number;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Gagal mengirim uji notifikasi latar belakang.' };
    }
    return {
      ok: true,
      devices: data.devices,
      scheduledInSec: data.scheduledInSec,
    };
  } catch {
    return { ok: false, error: 'Gagal menghubungi server Web Push.' };
  }
}
