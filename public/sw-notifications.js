/* Service Worker extension for Lentera Madrasah:
 * Persistent Web Push, background operator alarm check (PeriodicSync),
 * IndexedDB logout-gated session, and app icon badging.
 */

const SW_DB_NAME = 'lentera_sw_bg_v1';
const SW_STORE_NAME = 'kv';

function openSwDb() {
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

async function swIdbGet(key) {
  try {
    const db = await openSwDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(SW_STORE_NAME, 'readonly');
      const store = tx.objectStore(SW_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function swIdbSet(key, value) {
  try {
    const db = await openSwDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(SW_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SW_STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

function getLocalClockNow() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}`, ms: now.getTime() };
}

function isTaskDueInSw(task, nowInfo) {
  if (!task || !task.reminderEnabled || task.status === 'Selesai') return false;
  const effDate = task.reminderDate || task.deadlineDate;
  const effTime = task.reminderTime || '08:00';
  if (!effDate) return false;
  if (effDate < nowInfo.date) return true;
  if (effDate === nowInfo.date && effTime <= nowInfo.time) return true;
  return false;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function runPeriodicAlarmCheck() {
  const session = await swIdbGet('session');
  if (!session || !session.loggedIn || session.role !== 'admin') return;
  if (session.externalNotifEnabled === false) return;

  const tasks = (await swIdbGet('operator_tasks')) || [];
  if (!Array.isArray(tasks) || tasks.length === 0) return;

  const snoozes = (await swIdbGet('alarm_snoozes')) || {};
  const fired = (await swIdbGet('alarm_fired')) || {};
  const nowInfo = getLocalClockNow();

  const due = tasks.filter((task) => {
    if (!isTaskDueInSw(task, nowInfo)) return false;
    const key = `${task.id}::${task.reminderDate || task.deadlineDate}::${task.reminderTime || '08:00'}`;
    if (typeof snoozes[key] === 'number' && snoozes[key] > nowInfo.ms) return false;
    if (typeof fired[key] === 'number' && nowInfo.ms - fired[key] < 12 * 60 * 60 * 1000) return false;
    return true;
  });

  if (due.length === 0) return;

  for (const task of due) {
    const key = `${task.id}::${task.reminderDate || task.deadlineDate}::${task.reminderTime || '08:00'}`;
    fired[key] = nowInfo.ms;
  }
  await swIdbSet('alarm_fired', fired);

  const first = due[0];
  const body =
    due.length === 1
      ? `${first.title} — Deadline: ${first.deadlineDate}`
      : `${due.length} tugas operator sudah masuk waktu pengingat.`;

  await self.registration.showNotification('⏰ Pengingat Kerjaan Operator!', {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `operator-alarm-${first.id}`,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [450, 150, 450, 150, 650],
    data: {
      url: '/?tab=list_kerjaan_operator',
      kind: 'alarm',
      localTaskKey: `${first.id}::${first.reminderDate || first.deadlineDate}::${first.reminderTime || '08:00'}`,
    },
    actions: [
      { action: 'open', title: 'Buka Tugas' },
      { action: 'snooze_10', title: 'Tunda 10 Menit' },
    ],
  });
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : null;
  if (!data) return;

  if (data.type === 'SET_SESSION') {
    event.waitUntil(
      (async () => {
        await swIdbSet('session', data.session || { loggedIn: false });
        if (typeof data.vapidPublicKey === 'string' && data.vapidPublicKey) {
          await swIdbSet('vapid_public_key', data.vapidPublicKey);
        }
      })()
    );
    return;
  }

  if (data.type === 'CLEAR_SESSION') {
    event.waitUntil(
      (async () => {
        await swIdbSet('session', { loggedIn: false, updatedAt: Date.now() });
        await swIdbSet('operator_tasks', []);
        await swIdbSet('alarm_snoozes', {});
        await swIdbSet('alarm_fired', {});
        if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
          await self.navigator.clearAppBadge().catch(() => {});
        }
      })()
    );
    return;
  }

  if (data.type === 'SYNC_OPERATOR_TASKS') {
    event.waitUntil(swIdbSet('operator_tasks', Array.isArray(data.tasks) ? data.tasks : []));
    return;
  }

  if (data.type === 'SYNC_BADGE') {
    const count = Math.max(0, Math.floor(Number(data.count) || 0));
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      if (count > 0) {
        event.waitUntil(self.navigator.setAppBadge(count).catch(() => {}));
      } else if (typeof self.navigator.clearAppBadge === 'function') {
        event.waitUntil(self.navigator.clearAppBadge().catch(() => {}));
      }
    }
    return;
  }

  if (data.type === 'SHOW_NOTIFICATION' && data.payload) {
    const p = data.payload;
    const title = p.title || 'Lentera Madrasah';
    const options = {
      body: p.message || p.body || 'Ada pengumuman atau info terbaru madrasah.',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: p.id || p.tag || 'lentera-info-' + Date.now(),
      renotify: true,
      silent: Boolean(p.silent),
      requireInteraction: Boolean(p.requireInteraction),
      vibrate: Array.isArray(p.vibrate) && p.vibrate.length > 0 ? p.vibrate : [240, 100, 240],
      data: { url: p.url || '/?tab=notifikasi' },
      ...(Array.isArray(p.actions) && p.actions.length > 0 ? { actions: p.actions } : {}),
    };
    event.waitUntil(self.registration.showNotification(title, options).catch(() => {}));
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {
    title: 'Lentera Madrasah',
    body: 'Ada pengumuman atau info terbaru dari madrasah.',
    badgeCount: 1,
    url: '/?tab=notifikasi',
    tag: 'lentera-push-' + Date.now(),
    kind: 'default',
    requireInteraction: false,
    silent: false,
    vibrate: [240, 100, 240],
    targetUid: '',
    isBroadcast: true,
    alarmKey: '',
    snoozeToken: '',
    actions: [],
  };

  try {
    const parsed = event.data.json();
    payload = {
      title: parsed.title || payload.title,
      body: parsed.body || parsed.message || payload.body,
      badgeCount:
        typeof parsed.badgeCount === 'number' ? parsed.badgeCount : payload.badgeCount,
      url: parsed.url || payload.url,
      tag: parsed.tag || parsed.id || payload.tag,
      kind: parsed.kind || payload.kind,
      requireInteraction: Boolean(parsed.requireInteraction),
      silent: Boolean(parsed.silent),
      vibrate:
        Array.isArray(parsed.vibrate) && parsed.vibrate.length > 0
          ? parsed.vibrate
          : payload.vibrate,
      targetUid: parsed.targetUid || '',
      isBroadcast: Boolean(parsed.isBroadcast),
      alarmKey: parsed.alarmKey || '',
      snoozeToken: parsed.snoozeToken || '',
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    };
  } catch {
    const text = event.data.text();
    if (text) payload.body = text;
  }

  event.waitUntil(
    (async () => {
      const session = await swIdbGet('session');
      // Respect explicit logout: never show notifications after user logged out
      if (session && session.loggedIn === false) {
        if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
          await self.navigator.clearAppBadge().catch(() => {});
        }
        return;
      }
      if (session && session.externalNotifEnabled === false) {
        return;
      }
      if (
        session &&
        session.uid &&
        payload.targetUid &&
        !payload.isBroadcast &&
        payload.targetUid !== session.uid
      ) {
        return;
      }

      const tasks = [
        self.registration.showNotification(payload.title, {
          body: payload.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: payload.tag,
          renotify: true,
          silent: payload.silent,
          requireInteraction: payload.requireInteraction,
          vibrate: payload.vibrate,
          data: {
            url: payload.url,
            kind: payload.kind,
            alarmKey: payload.alarmKey,
            snoozeToken: payload.snoozeToken,
          },
          ...(payload.actions.length > 0 ? { actions: payload.actions } : {}),
        }),
      ];

      if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
        const count = Math.max(1, Math.floor(Number(payload.badgeCount) || 1));
        tasks.push(self.navigator.setAppBadge(count).catch(() => {}));
      }

      // If any app window/PWA tab is alive in background, trigger custom ringtone chime in-page
      const openClients = await self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .catch(() => []);
      for (const client of openClients) {
        client.postMessage({
          type: 'PUSH_RECEIVED',
          payload,
        });
      }

      await Promise.all(tasks);
    })()
  );
});

self.addEventListener('periodicsync', (event) => {
  if (event && event.tag === 'lentera-bg-reminder-sync') {
    event.waitUntil(runPeriodicAlarmCheck().catch(() => {}));
  }
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const session = await swIdbGet('session');
      if (!session || session.loggedIn === false) return;
      const vapidKey = await swIdbGet('vapid_public_key');
      if (!vapidKey || !self.registration.pushManager) return;

      const newSub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      await fetch('/api/push/resubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oldEndpoint: event.oldSubscription ? event.oldSubscription.endpoint : '',
          newSubscription: newSub.toJSON(),
        }),
      }).catch(() => {});
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  const notifData = (event.notification && event.notification.data) || {};
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  if (event.action === 'snooze_10') {
    event.waitUntil(
      (async () => {
        const untilMs = Date.now() + 10 * 60 * 1000;
        if (notifData.localTaskKey) {
          const snoozes = (await swIdbGet('alarm_snoozes')) || {};
          snoozes[notifData.localTaskKey] = untilMs;
          await swIdbSet('alarm_snoozes', snoozes);
        }
        if (notifData.alarmKey && notifData.snoozeToken) {
          await fetch('/api/push/snooze-task', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              alarmKey: notifData.alarmKey,
              snoozeToken: notifData.snoozeToken,
              minutes: 10,
            }),
          }).catch(() => {});
        }
      })()
    );
    return;
  }

  const targetUrl = notifData.url || '/?tab=notifikasi';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.postMessage({
              type: 'OPEN_TAB',
              url: targetUrl,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
