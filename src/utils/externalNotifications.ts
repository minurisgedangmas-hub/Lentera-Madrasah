const BASE_DOCUMENT_TITLE =
  'Lentera Madrasah — Portal Akademik Terpadu Madrasah Ibtidaiyah (MI)';
const EXTERNAL_NOTIF_PREF_KEY = 'lentera_external_notif_enabled';
const EXTERNAL_SOUND_PREF_KEY = 'lentera_external_sound_enabled';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioContextClass();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio on the first user interaction so async Firestore listeners
 * (attendance updates, announcements, permits) can play notification chimes reliably.
 */
export function initNotificationAudioUnlock(): void {
  if (typeof window === 'undefined' || audioUnlockAttached) return;
  audioUnlockAttached = true;

  const unlock = () => {
    try {
      const ctx = getOrCreateAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore audio initialization failures in restricted environments
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

export function isAppBadgeSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return typeof navigator.setAppBadge === 'function';
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function isExternalNotifEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(EXTERNAL_NOTIF_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setExternalNotifEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(EXTERNAL_NOTIF_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function isExternalSoundEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(EXTERNAL_SOUND_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setExternalSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(EXTERNAL_SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export type NotificationSoundKind = 'default' | 'absensi' | 'absensi_alert' | 'pengumuman' | 'nilai';

/**
 * Plays a distinct, pleasant chime using the shared AudioContext.
 */
export function playNotificationChime(kind: NotificationSoundKind = 'default'): void {
  if (typeof window === 'undefined') return;
  if (!isExternalSoundEnabled()) return;

  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    const triggerTones = () => {
      const now = ctx.currentTime;

      const scheduleNote = (
        freq: number,
        startOffset: number,
        duration: number,
        peakGain = 0.2,
        wave: OscillatorType = 'sine'
      ) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.linearRampToValueAtTime(peakGain, now + startOffset + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.03);
      };

      if (kind === 'absensi_alert') {
        // Distinct double alert bell (e.g., Alpha / Sakit / Izin)
        scheduleNote(783.99, 0, 0.16, 0.24, 'triangle'); // G5
        scheduleNote(659.25, 0.16, 0.18, 0.22, 'triangle'); // E5
        scheduleNote(783.99, 0.36, 0.24, 0.24, 'triangle'); // G5
      } else if (kind === 'absensi') {
        // Ascending crisp chime for attendance check-in
        scheduleNote(659.25, 0, 0.14, 0.2, 'sine'); // E5
        scheduleNote(880.0, 0.11, 0.16, 0.22, 'sine'); // A5
        scheduleNote(1046.5, 0.22, 0.26, 0.2, 'sine'); // C6
      } else {
        // Soft bell chime for announcements & grades
        scheduleNote(587.33, 0, 0.16, 0.18, 'sine'); // D5
        scheduleNote(880.0, 0.12, 0.28, 0.18, 'sine'); // A5
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(triggerTones)
        .catch(() => {});
    } else {
      triggerTones();
    }
  } catch {
    // Audio might be silenced or blocked by user gesture policy
  }
}

export async function syncAppBadge(unreadCount: number): Promise<void> {
  const safeCount = Math.max(0, Math.floor(unreadCount));

  if (typeof document !== 'undefined') {
    document.title = safeCount > 0 ? `(${safeCount}) ${BASE_DOCUMENT_TITLE}` : BASE_DOCUMENT_TITLE;
  }

  if (typeof navigator === 'undefined') return;

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'SYNC_BADGE',
        count: safeCount,
      });
    }
  } catch {
    // Ignore worker message errors
  }

  try {
    if (safeCount > 0 && typeof navigator.setAppBadge === 'function') {
      await navigator.setAppBadge(safeCount);
    } else if (safeCount === 0 && typeof navigator.clearAppBadge === 'function') {
      await navigator.clearAppBadge();
    }
  } catch {
    // Some embedded iframe contexts restrict Badging API silently
  }
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      setExternalNotifEnabled(true);
      playNotificationChime('absensi');
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export interface ExternalNotificationPayload {
  id?: string;
  title: string;
  message: string;
  url?: string;
  silent?: boolean;
  soundKind?: NotificationSoundKind;
  requireInteraction?: boolean;
}

export async function showExternalSystemNotification(
  payload: ExternalNotificationPayload,
  unreadCount?: number
): Promise<boolean> {
  if (typeof unreadCount === 'number') {
    await syncAppBadge(unreadCount);
  }

  if (!payload.silent) {
    playNotificationChime(payload.soundKind || 'default');
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body: payload.message,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.id || `lentera-notif-${Date.now()}`,
    renotify: true,
    silent: Boolean(payload.silent),
    requireInteraction: Boolean(payload.requireInteraction),
    vibrate: [240, 100, 240],
    data: { url: payload.url || '/?tab=notifikasi' },
  };

  // 1. Prefer registration.showNotification directly (avoids duplicate popups & works in background PWA)
  try {
    if ('serviceWorker' in navigator) {
      const existingReg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
      const registration =
        existingReg && typeof existingReg.showNotification === 'function'
          ? existingReg
          : navigator.serviceWorker.controller
          ? await Promise.race([
              navigator.serviceWorker.ready,
              new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 400)),
            ])
          : null;
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(payload.title, options);
        return true;
      }
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_NOTIFICATION',
          payload: {
            id: options.tag,
            title: payload.title,
            message: payload.message,
            url: payload.url || '/?tab=notifikasi',
            silent: Boolean(payload.silent),
            requireInteraction: Boolean(payload.requireInteraction),
          },
        });
        return true;
      }
    }
  } catch {
    // Fallback to direct Window Notification below
  }

  // 2. Fallback to Window Notification API
  try {
    const notif = new Notification(payload.title, options);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
