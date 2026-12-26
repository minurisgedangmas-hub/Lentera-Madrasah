import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import type { Auth } from 'firebase-admin/auth';
import {
  generateVAPIDKeys,
  sendNotification,
  setVapidDetails,
} from 'web-push';

export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  expirationTime: number | null;
  keys: PushSubscriptionKeys;
  uid: string;
  email: string;
  role: string;
  displayName: string;
  classIds: string[];
  linkedStudentIds: string[];
  timezoneOffsetMinutes: number;
  timeZone: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StoredOperatorTask {
  id: string;
  title: string;
  notes: string;
  deadlineDate: string;
  status: string;
  reminderEnabled: boolean;
  reminderDate: string;
  reminderTime: string;
}

interface PersistedPushStore {
  vapidKeys: {
    publicKey: string;
    privateKey: string;
  };
  subscriptions: Record<string, StoredPushSubscription>;
  operatorTasksByUid: Record<string, StoredOperatorTask[]>;
  firedAlarms: Record<string, number>;
  snoozes: Record<string, number>;
}

const BOOTSTRAP_ADMIN_EMAIL = 'hagoyalitu@gmail.com';
const MAX_SUBSCRIPTIONS = 2000;
const MAX_TASKS_PER_ADMIN = 120;

function clampStr(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function clampStringArray(value: unknown, maxItems: number, maxLen = 128): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const clean = item.trim().slice(0, maxLen);
      if (clean && !out.includes(clean)) {
        out.push(clean);
      }
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function hashEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

function isValidPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string') return false;
  const trimmed = endpoint.trim();
  if (trimmed.length < 16 || trimmed.length > 1500) return false;
  return /^https:\/\/[^\s]+$/i.test(trimmed);
}

function getLocalWallClock(timeZone: string, timezoneOffsetMinutes: number): {
  date: string;
  time: string;
  ms: number;
} {
  const now = new Date();
  if (timeZone) {
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const parts = formatter.formatToParts(now);
      const map = new Map(parts.map((p) => [p.type, p.value]));
      const y = map.get('year');
      const m = map.get('month');
      const d = map.get('day');
      const rawH = map.get('hour');
      const min = map.get('minute');
      if (y && m && d && rawH && min) {
        const hh = rawH === '24' ? '00' : rawH;
        return { date: `${y}-${m}-${d}`, time: `${hh}:${min}`, ms: now.getTime() };
      }
    } catch {
      // Fallback to offset calculation
    }
  }

  // Fallback using client timezoneOffsetMinutes (note: JS getTimezoneOffset = UTC - local)
  const offsetMin = Number.isFinite(timezoneOffsetMinutes) ? timezoneOffsetMinutes : -420;
  const shifted = new Date(now.getTime() - offsetMin * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const min = String(shifted.getUTCMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${min}`, ms: now.getTime() };
}

function isTaskReminderDue(
  task: StoredOperatorTask,
  nowInfo: { date: string; time: string }
): boolean {
  if (!task.reminderEnabled || task.status === 'Selesai') return false;
  const effectiveDate = task.reminderDate || task.deadlineDate;
  const effectiveTime = task.reminderTime || '08:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return false;
  if (effectiveDate < nowInfo.date) return true;
  if (effectiveDate === nowInfo.date && effectiveTime <= nowInfo.time) return true;
  return false;
}

function buildTaskAlarmKey(uid: string, task: StoredOperatorTask): string {
  return `${uid}::${task.id}::${task.reminderDate || task.deadlineDate}::${task.reminderTime || '08:00'}`;
}

export function registerPushRoutes(app: Express, adminAuth: Auth, rootDir: string): () => void {
  const runtimeDir = path.resolve(rootDir, '.runtime');
  const storePath = path.join(runtimeDir, 'push-store.json');

  const loadStore = (): PersistedPushStore => {
    const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();

    let parsed: Partial<PersistedPushStore> | null = null;
    try {
      if (fs.existsSync(storePath)) {
        const raw = fs.readFileSync(storePath, 'utf8');
        parsed = JSON.parse(raw) as Partial<PersistedPushStore>;
      }
    } catch {
      parsed = null;
    }

    const vapidKeys =
      envPublic && envPrivate
        ? { publicKey: envPublic, privateKey: envPrivate }
        : parsed?.vapidKeys?.publicKey && parsed?.vapidKeys?.privateKey
        ? parsed.vapidKeys
        : generateVAPIDKeys();

    return {
      vapidKeys,
      subscriptions:
        parsed?.subscriptions && typeof parsed.subscriptions === 'object'
          ? parsed.subscriptions
          : {},
      operatorTasksByUid:
        parsed?.operatorTasksByUid && typeof parsed.operatorTasksByUid === 'object'
          ? parsed.operatorTasksByUid
          : {},
      firedAlarms:
        parsed?.firedAlarms && typeof parsed.firedAlarms === 'object' ? parsed.firedAlarms : {},
      snoozes: parsed?.snoozes && typeof parsed.snoozes === 'object' ? parsed.snoozes : {},
    };
  };

  const store = loadStore();

  const vapidSubject =
    (process.env.VAPID_SUBJECT || '').trim() || `mailto:${BOOTSTRAP_ADMIN_EMAIL}`;
  setVapidDetails(
    vapidSubject,
    store.vapidKeys.publicKey,
    store.vapidKeys.privateKey
  );

  let saveTimer: NodeJS.Timeout | null = null;
  const persistStoreNow = () => {
    try {
      if (!fs.existsSync(runtimeDir)) {
        fs.mkdirSync(runtimeDir, { recursive: true });
      }
      // Trim stale fired/snooze entries older than 14 days
      const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
      for (const [k, ts] of Object.entries(store.firedAlarms)) {
        if (ts < cutoff) delete store.firedAlarms[k];
      }
      for (const [k, ts] of Object.entries(store.snoozes)) {
        if (ts < Date.now() - 24 * 60 * 60 * 1000) delete store.snoozes[k];
      }
      const tmpPath = `${storePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(store), 'utf8');
      fs.renameSync(tmpPath, storePath);
    } catch (err) {
      console.warn('Failed to persist push store:', err);
    }
  };

  const schedulePersist = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persistStoreNow();
    }, 350);
  };

  // Persist initial VAPID keys right away
  persistStoreNow();

  const signSnoozeToken = (alarmKey: string): string => {
    return crypto
      .createHmac('sha256', store.vapidKeys.privateKey)
      .update(alarmKey)
      .digest('hex')
      .slice(0, 32);
  };

  const verifySnoozeToken = (alarmKey: string, token: string): boolean => {
    const expected = signSnoozeToken(alarmKey);
    if (expected.length !== token.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(token));
  };

  const authenticateUser = async (req: Request): Promise<{
    uid: string;
    email: string;
    emailVerified: boolean;
  }> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new Error('UNAUTHENTICATED');
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) throw new Error('UNAUTHENTICATED');
    const decoded = await adminAuth.verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: (decoded.email || '').trim().toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
    };
  };

  const sendPushToSubscription = async (
    sub: StoredPushSubscription,
    payload: Record<string, unknown>
  ): Promise<boolean> => {
    try {
      await sendNotification(
        {
          endpoint: sub.endpoint,
          expirationTime: sub.expirationTime ?? undefined,
          keys: sub.keys,
        },
        JSON.stringify(payload),
        {
          TTL: 60 * 60 * 12,
          urgency: 'high',
        }
      );
      return true;
    } catch (err: unknown) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410 || statusCode === 403) {
        delete store.subscriptions[sub.id];
        schedulePersist();
      } else {
        console.warn('WebPush delivery error:', statusCode || err);
      }
      return false;
    }
  };

  // GET public VAPID key
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    res.json({ publicKey: store.vapidKeys.publicKey });
  });

  // POST register / refresh active subscription (keeps push alive while logged in)
  app.post('/api/push/subscribe', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateUser(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const subObj =
        body.subscription && typeof body.subscription === 'object'
          ? (body.subscription as Record<string, unknown>)
          : {};
      const endpoint = subObj.endpoint;
      const keysObj =
        subObj.keys && typeof subObj.keys === 'object'
          ? (subObj.keys as Record<string, unknown>)
          : {};
      const p256dh = clampStr(keysObj.p256dh, 500);
      const auth = clampStr(keysObj.auth, 500);

      if (!isValidPushEndpoint(endpoint) || !p256dh || !auth) {
        res.status(400).json({ error: 'Data langganan Web Push tidak valid.' });
        return;
      }

      const requestedRole = clampStr(body.role, 32);
      const allowedRoles = new Set(['admin', 'guru', 'siswa', 'orangtua']);
      const isBootstrapAdmin =
        caller.emailVerified && caller.email === BOOTSTRAP_ADMIN_EMAIL;
      const resolvedRole = isBootstrapAdmin
        ? 'admin'
        : allowedRoles.has(requestedRole)
        ? requestedRole
        : caller.email.endsWith('@guru.lenteramadrasah.id')
        ? 'guru'
        : caller.email.endsWith('@siswa.lenteramadrasah.id')
        ? 'siswa'
        : 'orangtua';

      const id = hashEndpoint(endpoint);
      const now = Date.now();
      const existing = store.subscriptions[id];

      // Cap total stored subscriptions cleanly
      const subKeys = Object.keys(store.subscriptions);
      if (!existing && subKeys.length >= MAX_SUBSCRIPTIONS) {
        const oldest = Object.values(store.subscriptions).sort((a, b) => a.updatedAt - b.updatedAt)[0];
        if (oldest) delete store.subscriptions[oldest.id];
      }

      store.subscriptions[id] = {
        id,
        endpoint,
        expirationTime:
          typeof subObj.expirationTime === 'number' ? subObj.expirationTime : null,
        keys: { p256dh, auth },
        uid: caller.uid,
        email: caller.email,
        role: resolvedRole,
        displayName: clampStr(body.displayName, 100) || caller.email || 'Pengguna',
        classIds: clampStringArray(body.classIds, 20),
        linkedStudentIds: clampStringArray(body.linkedStudentIds, 10),
        timezoneOffsetMinutes:
          typeof body.timezoneOffsetMinutes === 'number' &&
          Number.isFinite(body.timezoneOffsetMinutes)
            ? body.timezoneOffsetMinutes
            : -420,
        timeZone: clampStr(body.timeZone, 80) || 'Asia/Jakarta',
        active: true,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      schedulePersist();

      res.json({ ok: true, id, active: true });
    } catch {
      res.status(401).json({ error: 'Sesi autentikasi tidak valid.' });
    }
  });

  // POST refresh subscription rotated by browser Service Worker while app is closed
  app.post('/api/push/resubscribe', (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const oldEndpoint = body.oldEndpoint;
    const subObj =
      body.newSubscription && typeof body.newSubscription === 'object'
        ? (body.newSubscription as Record<string, unknown>)
        : {};
    const newEndpoint = subObj.endpoint;
    const keysObj =
      subObj.keys && typeof subObj.keys === 'object'
        ? (subObj.keys as Record<string, unknown>)
        : {};
    const p256dh = clampStr(keysObj.p256dh, 500);
    const auth = clampStr(keysObj.auth, 500);

    if (!isValidPushEndpoint(oldEndpoint) || !isValidPushEndpoint(newEndpoint) || !p256dh || !auth) {
      res.status(400).json({ error: 'Data pembaruan langganan tidak valid.' });
      return;
    }

    const oldId = hashEndpoint(oldEndpoint);
    const existing = store.subscriptions[oldId];
    if (!existing || !existing.active) {
      res.status(404).json({ error: 'Langganan sebelumnya tidak aktif.' });
      return;
    }

    delete store.subscriptions[oldId];
    const newId = hashEndpoint(newEndpoint);
    store.subscriptions[newId] = {
      ...existing,
      id: newId,
      endpoint: newEndpoint,
      expirationTime:
        typeof subObj.expirationTime === 'number' ? subObj.expirationTime : null,
      keys: { p256dh, auth },
      updatedAt: Date.now(),
    };
    schedulePersist();
    res.json({ ok: true });
  });

  // POST unregister subscription when user explicitly logs out
  app.post('/api/push/unregister', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateUser(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const endpoint = body.endpoint;
      const allDevices = Boolean(body.allDevices);

      let removed = 0;
      if (isValidPushEndpoint(endpoint)) {
        const id = hashEndpoint(endpoint);
        const sub = store.subscriptions[id];
        if (sub && sub.uid === caller.uid) {
          delete store.subscriptions[id];
          removed += 1;
        }
      }

      if (allDevices || !endpoint) {
        for (const [id, sub] of Object.entries(store.subscriptions)) {
          if (sub.uid === caller.uid) {
            delete store.subscriptions[id];
            removed += 1;
          }
        }
      }

      // If no active subscriptions remain for this user, pause server-side task alarms until they log back in
      const remainingForUid = Object.values(store.subscriptions).some(
        (s) => s.uid === caller.uid && s.active
      );
      if (!remainingForUid) {
        delete store.operatorTasksByUid[caller.uid];
      }

      schedulePersist();
      res.json({ ok: true, removed });
    } catch {
      res.status(401).json({ error: 'Sesi tidak valid.' });
    }
  });

  // POST dispatch push notification to target users/roles/classes
  app.post('/api/push/notify', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateUser(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const title = clampStr(body.title, 140);
      const message = clampStr(body.message, 400);
      if (!title || !message) {
        res.status(400).json({ error: 'Judul dan isi notifikasi wajib diisi.' });
        return;
      }

      const targetUids = clampStringArray(body.targetUids, 100);
      const targetRoles = clampStringArray(body.targetRoles, 10);
      const targetClassId = clampStr(body.targetClassId, 128);
      const includeAdmin = body.includeAdmin !== false;
      const excludeSelf = body.excludeSelf !== false;
      const isBroadcast =
        targetUids.length === 0 &&
        !targetClassId &&
        (targetRoles.length === 0 || targetRoles.includes('ALL'));

      const url = clampStr(body.url, 300) || '/?tab=notifikasi';
      const tag = clampStr(body.tag, 128) || `lentera-push-${Date.now()}`;
      const kind = clampStr(body.kind, 40) || 'default';
      const requireInteraction = Boolean(body.requireInteraction);
      const vibrate = Array.isArray(body.vibrate)
        ? body.vibrate.slice(0, 8).map((n) => Math.max(50, Math.min(2000, Number(n) || 200)))
        : [240, 100, 240];

      const targets = Object.values(store.subscriptions).filter((sub) => {
        if (!sub.active) return false;
        if (excludeSelf && sub.uid === caller.uid) return false;
        if (targetUids.length > 0 && !targetUids.includes(sub.uid)) return false;
        if (targetRoles.length > 0 && !targetRoles.includes('ALL')) {
          const roleAllowed =
            targetRoles.includes(sub.role) || (includeAdmin && sub.role === 'admin');
          if (!roleAllowed) return false;
        }
        if (targetClassId) {
          const classAllowed =
            (includeAdmin && sub.role === 'admin') || sub.classIds.includes(targetClassId);
          if (!classAllowed) return false;
        }
        return true;
      });

      const payload = {
        id: tag,
        tag,
        title,
        body: message,
        message,
        url,
        kind,
        requireInteraction,
        vibrate,
        targetUid: targetUids.length === 1 ? targetUids[0] : '',
        isBroadcast,
        badgeCount: 1,
        actions: [{ action: 'open', title: 'Buka Aplikasi' }],
      };

      const deliveries = await Promise.all(
        targets.map((sub) => sendPushToSubscription(sub, payload))
      );
      const sentCount = deliveries.filter(Boolean).length;

      res.json({ ok: true, matched: targets.length, sent: sentCount });
    } catch {
      res.status(401).json({ error: 'Sesi tidak valid.' });
    }
  });

  // POST sync operator tasks for background alarm delivery when app is closed
  app.post('/api/push/sync-tasks', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateUser(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];

      const sanitized: StoredOperatorTask[] = [];
      for (const raw of rawTasks) {
        if (!raw || typeof raw !== 'object') continue;
        const t = raw as Record<string, unknown>;
        const id = clampStr(t.id, 128);
        const title = clampStr(t.title, 180);
        if (!id || !title) continue;
        const reminderEnabled = Boolean(t.reminderEnabled);
        const status = clampStr(t.status, 32) || 'Belum';
        if (!reminderEnabled || status === 'Selesai') continue;
        sanitized.push({
          id,
          title,
          notes: clampStr(t.notes, 300),
          deadlineDate: clampStr(t.deadlineDate, 16),
          status,
          reminderEnabled,
          reminderDate: clampStr(t.reminderDate, 16) || clampStr(t.deadlineDate, 16),
          reminderTime: clampStr(t.reminderTime, 10) || '08:00',
        });
        if (sanitized.length >= MAX_TASKS_PER_ADMIN) break;
      }

      store.operatorTasksByUid[caller.uid] = sanitized;

      // Update timezone metadata on caller's active subscriptions if provided
      const tz = clampStr(body.timeZone, 80);
      const offset =
        typeof body.timezoneOffsetMinutes === 'number' &&
        Number.isFinite(body.timezoneOffsetMinutes)
          ? body.timezoneOffsetMinutes
          : null;
      for (const sub of Object.values(store.subscriptions)) {
        if (sub.uid === caller.uid) {
          if (tz) sub.timeZone = tz;
          if (offset !== null) sub.timezoneOffsetMinutes = offset;
          sub.updatedAt = Date.now();
        }
      }

      schedulePersist();
      res.json({ ok: true, count: sanitized.length });
    } catch {
      res.status(401).json({ error: 'Sesi tidak valid.' });
    }
  });

  // POST snooze an operator task alarm (supports authenticated call or SW signed snoozeToken)
  app.post('/api/push/snooze-task', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const alarmKey = clampStr(body.alarmKey, 300);
    const snoozeToken = clampStr(body.snoozeToken, 64);
    const minutes = Math.max(1, Math.min(120, Number(body.minutes) || 10));

    let authorized = false;
    if (alarmKey && snoozeToken && verifySnoozeToken(alarmKey, snoozeToken)) {
      authorized = true;
    } else {
      try {
        const caller = await authenticateUser(req);
        if (alarmKey.startsWith(`${caller.uid}::`)) {
          authorized = true;
        }
      } catch {
        authorized = false;
      }
    }

    if (!authorized || !alarmKey) {
      res.status(401).json({ error: 'Token tunda alarm tidak valid.' });
      return;
    }

    store.snoozes[alarmKey] = Date.now() + minutes * 60_000;
    delete store.firedAlarms[alarmKey];
    schedulePersist();
    res.json({ ok: true, snoozeUntil: store.snoozes[alarmKey] });
  });

  // POST test Web Push immediately or after a short delay (for testing closed-app push)
  app.post('/api/push/test', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateUser(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const delaySec = Math.max(0, Math.min(20, Math.round(Number(body.delaySec) || 0)));

      const mySubs = Object.values(store.subscriptions).filter(
        (s) => s.uid === caller.uid && s.active
      );
      if (mySubs.length === 0) {
        res.status(404).json({
          error: 'Perangkat ini belum terdaftar untuk notifikasi latar belakang.',
        });
        return;
      }

      const dispatchTest = async () => {
        const payload = {
          id: `lentera-test-push-${Date.now()}`,
          tag: `lentera-test-push-${Date.now()}`,
          title: '🔔 Uji Notifikasi Latar Belakang Aktif',
          body: 'Notifikasi berhasil diterima meski aplikasi ditutup! Selama tidak logout, notifikasi tetap aktif.',
          message:
            'Notifikasi berhasil diterima meski aplikasi ditutup! Selama tidak logout, notifikasi tetap aktif.',
          url: '/?tab=notifikasi',
          kind: 'pengumuman',
          requireInteraction: true,
          vibrate: [240, 100, 240, 100, 320],
          targetUid: caller.uid,
          isBroadcast: false,
          badgeCount: 1,
          actions: [{ action: 'open', title: 'Buka Aplikasi' }],
        };
        await Promise.all(mySubs.map((sub) => sendPushToSubscription(sub, payload)));
      };

      if (delaySec > 0) {
        setTimeout(() => {
          void dispatchTest();
        }, delaySec * 1000);
        res.json({ ok: true, scheduledInSec: delaySec, devices: mySubs.length });
      } else {
        await dispatchTest();
        res.json({ ok: true, scheduledInSec: 0, devices: mySubs.length });
      }
    } catch {
      res.status(401).json({ error: 'Sesi tidak valid.' });
    }
  });

  // Background operator alarm scheduler — delivers alarms even when browser/PWA is closed
  const alarmInterval = setInterval(() => {
    const nowMs = Date.now();
    for (const [uid, tasks] of Object.entries(store.operatorTasksByUid)) {
      if (!tasks || tasks.length === 0) continue;
      const adminSubs = Object.values(store.subscriptions).filter(
        (s) => s.uid === uid && s.active && s.role === 'admin'
      );
      if (adminSubs.length === 0) continue;

      const refSub = adminSubs[0];
      const nowInfo = getLocalWallClock(refSub.timeZone, refSub.timezoneOffsetMinutes);

      const dueTasks = tasks.filter((task) => {
        if (!isTaskReminderDue(task, nowInfo)) return false;
        const alarmKey = buildTaskAlarmKey(uid, task);
        const snoozeUntil = store.snoozes[alarmKey];
        if (typeof snoozeUntil === 'number' && snoozeUntil > nowMs) return false;
        const lastFired = store.firedAlarms[alarmKey];
        if (typeof lastFired === 'number' && lastFired > 0) return false;
        return true;
      });

      if (dueTasks.length === 0) continue;

      for (const task of dueTasks) {
        const alarmKey = buildTaskAlarmKey(uid, task);
        store.firedAlarms[alarmKey] = nowMs;
      }
      schedulePersist();

      const first = dueTasks[0];
      const firstKey = buildTaskAlarmKey(uid, first);
      const snoozeToken = signSnoozeToken(firstKey);
      const bodyText =
        dueTasks.length === 1
          ? `${first.title} — Deadline: ${first.deadlineDate} (${first.reminderTime || '08:00'})`
          : `${dueTasks.length} tugas operator sudah masuk waktu pengingat (${first.title}, dll).`;

      const payload = {
        id: `operator-alarm-${first.id}`,
        tag: `operator-alarm-${first.id}`,
        title: '⏰ Alarm Pengingat Kerjaan Operator!',
        body: bodyText,
        message: bodyText,
        url: '/?tab=list_kerjaan_operator',
        kind: 'alarm',
        requireInteraction: true,
        vibrate: [450, 150, 450, 150, 650],
        targetUid: uid,
        isBroadcast: false,
        alarmKey: firstKey,
        snoozeToken,
        badgeCount: dueTasks.length,
        actions: [
          { action: 'open', title: 'Buka Tugas' },
          { action: 'snooze_10', title: 'Tunda 10 Menit' },
        ],
      };

      for (const sub of adminSubs) {
        void sendPushToSubscription(sub, payload);
      }
    }
  }, 20_000);

  return () => {
    clearInterval(alarmInterval);
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    persistStoreNow();
  };
}
