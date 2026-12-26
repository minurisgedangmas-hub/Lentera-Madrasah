import {
  ChannelSoundConfig,
  RingtoneChannel,
  ensureCustomAudioUrl,
  extractCustomTrackId,
  getCachedCustomAudioUrl,
  getRingtoneSettings,
  preloadCustomRingtones,
} from './customRingtoneStore';
import {
  ensureWebPushSubscribed,
  syncSwSessionState,
} from './webPushClient';

const BASE_DOCUMENT_TITLE =
  'Lentera Madrasah — Portal Akademik Terpadu Madrasah Ibtidaiyah (MI)';
const EXTERNAL_NOTIF_PREF_KEY = 'lentera_external_notif_enabled';
const EXTERNAL_SOUND_PREF_KEY = 'lentera_external_sound_enabled';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;
const fallbackWavUrlCache = new Map<string, string>();
const lastChimePlayedAt = new Map<string, number>();
const localAttendanceSaveTimestamps = new Map<string, number>();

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
 * Unlocks Web Audio on user interaction and tab visibility/focus so async Firestore
 * listeners (attendance updates, announcements, permits) can play chimes without delay.
 */
export function initNotificationAudioUnlock(): void {
  if (typeof window === 'undefined' || audioUnlockAttached) return;
  audioUnlockAttached = true;
  void preloadCustomRingtones();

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

  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      unlock();
    }
  };

  window.addEventListener('click', unlock, { passive: true });
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('focus', unlock, { passive: true });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility, { passive: true });
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event?.data as { type?: string; payload?: { kind?: string; silent?: boolean } } | null;
      if (!data || data.type !== 'PUSH_RECEIVED' || !data.payload) return;
      if (data.payload.silent) return;
      const kind = (data.payload.kind || 'default') as NotificationSoundKind;
      if (kind === 'alarm') {
        startReminderRingtone({ maxDurationMs: 25000 });
      } else {
        playNotificationChime(kind);
      }
    });
  }
}

export function markLocalAttendanceRecord(attId: string, status: string): void {
  const now = Date.now();
  localAttendanceSaveTimestamps.set(`${attId}::${status}`, now);
  if (localAttendanceSaveTimestamps.size > 500) {
    for (const [key, ts] of localAttendanceSaveTimestamps.entries()) {
      if (now - ts > 30000) {
        localAttendanceSaveTimestamps.delete(key);
      }
    }
  }
}

export function wasRecentlySavedLocally(
  attId: string,
  status: string,
  windowMs = 20000
): boolean {
  const key = `${attId}::${status}`;
  const ts = localAttendanceSaveTimestamps.get(key);
  if (!ts) return false;
  if (Date.now() - ts <= windowMs) {
    return true;
  }
  localAttendanceSaveTimestamps.delete(key);
  return false;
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
  void syncSwSessionState({ loggedIn: true, externalNotifEnabled: enabled });
  if (enabled) {
    void ensureWebPushSubscribed();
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

export type NotificationSoundKind = 'default' | 'absensi' | 'absensi_alert' | 'pengumuman' | 'nilai' | 'alarm';

interface ChimeToneSpec {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  wave: OscillatorType;
}

function getChimeNotes(kind: NotificationSoundKind, presetId = 'preset:system'): ChimeToneSpec[] {
  if (presetId === 'preset:lonceng_madrasah') {
    return [
      { freq: 523.25, start: 0.0, duration: 0.28, gain: 0.28, wave: 'triangle' },
      { freq: 659.25, start: 0.2, duration: 0.28, gain: 0.28, wave: 'triangle' },
      { freq: 783.99, start: 0.4, duration: 0.42, gain: 0.3, wave: 'triangle' },
      { freq: 1046.5, start: 0.62, duration: 0.55, gain: 0.26, wave: 'sine' },
    ];
  }
  if (presetId === 'preset:kristal_lembut') {
    return [
      { freq: 880.0, start: 0.0, duration: 0.16, gain: 0.2, wave: 'sine' },
      { freq: 1174.66, start: 0.12, duration: 0.2, gain: 0.22, wave: 'sine' },
      { freq: 1567.98, start: 0.24, duration: 0.35, gain: 0.2, wave: 'sine' },
    ];
  }
  if (presetId === 'preset:sirine_halus') {
    return [
      { freq: 740.0, start: 0.0, duration: 0.22, gain: 0.32, wave: 'triangle' },
      { freq: 987.77, start: 0.24, duration: 0.26, gain: 0.34, wave: 'triangle' },
      { freq: 740.0, start: 0.56, duration: 0.22, gain: 0.32, wave: 'triangle' },
      { freq: 987.77, start: 0.8, duration: 0.32, gain: 0.34, wave: 'triangle' },
    ];
  }
  if (kind === 'alarm' || presetId === 'preset:alarm_tegas') {
    return [
      { freq: 880.0, start: 0.0, duration: 0.14, gain: 0.34, wave: 'triangle' },
      { freq: 1174.66, start: 0.13, duration: 0.14, gain: 0.34, wave: 'triangle' },
      { freq: 1567.98, start: 0.26, duration: 0.22, gain: 0.36, wave: 'triangle' },
      { freq: 1174.66, start: 0.56, duration: 0.14, gain: 0.34, wave: 'triangle' },
      { freq: 1567.98, start: 0.69, duration: 0.28, gain: 0.38, wave: 'triangle' },
      { freq: 880.0, start: 1.05, duration: 0.14, gain: 0.34, wave: 'triangle' },
      { freq: 1174.66, start: 1.18, duration: 0.14, gain: 0.34, wave: 'triangle' },
      { freq: 1567.98, start: 1.31, duration: 0.32, gain: 0.38, wave: 'triangle' },
    ];
  }
  if (kind === 'absensi_alert') {
    return [
      { freq: 783.99, start: 0, duration: 0.18, gain: 0.28, wave: 'triangle' },
      { freq: 659.25, start: 0.18, duration: 0.2, gain: 0.25, wave: 'triangle' },
      { freq: 783.99, start: 0.4, duration: 0.28, gain: 0.28, wave: 'triangle' },
    ];
  }
  if (kind === 'absensi') {
    return [
      { freq: 659.25, start: 0, duration: 0.15, gain: 0.25, wave: 'sine' },
      { freq: 880.0, start: 0.12, duration: 0.18, gain: 0.28, wave: 'sine' },
      { freq: 1046.5, start: 0.25, duration: 0.3, gain: 0.25, wave: 'sine' },
    ];
  }
  return [
    { freq: 587.33, start: 0, duration: 0.18, gain: 0.22, wave: 'sine' },
    { freq: 880.0, start: 0.14, duration: 0.3, gain: 0.22, wave: 'sine' },
  ];
}

function scheduleChimeOnContext(ctx: AudioContext, notes: ChimeToneSpec[], volumeScale = 1): void {
  const now = ctx.currentTime;
  const clampedScale = Math.max(0.05, Math.min(1, volumeScale));
  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = note.wave;
    osc.frequency.setValueAtTime(note.freq, now + note.start);
    gain.gain.setValueAtTime(0.0001, now + note.start);
    gain.gain.linearRampToValueAtTime(Math.min(0.95, note.gain * clampedScale), now + note.start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + note.start + note.duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + note.start);
    osc.stop(now + note.start + note.duration + 0.04);
  }
}

function getFallbackWavBlobUrl(cacheKey: string, notes: ChimeToneSpec[]): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const existing = fallbackWavUrlCache.get(cacheKey);
  if (existing) return existing;

  const sampleRate = 22050;
  const totalSec = Math.max(
    0.35,
    ...notes.map((n) => n.start + n.duration + 0.04)
  );
  const numSamples = Math.ceil(sampleRate * totalSec);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const note of notes) {
      if (t >= note.start && t <= note.start + note.duration) {
        const localT = t - note.start;
        const attack = Math.min(1, localT / 0.015);
        const decay = Math.pow(Math.max(0, 1 - localT / note.duration), 1.6);
        const phase = 2 * Math.PI * note.freq * localT;
        const rawWave =
          note.wave === 'sawtooth'
            ? ((phase / Math.PI) % 2) - 1
            : note.wave === 'triangle'
            ? (2 / Math.PI) * Math.asin(Math.sin(phase))
            : Math.sin(phase);
        sample += rawWave * note.gain * attack * decay;
      }
    }
    const clamped = Math.max(-0.95, Math.min(0.95, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  fallbackWavUrlCache.set(cacheKey, url);
  return url;
}

const activeAudioElements = new Set<HTMLAudioElement>();

function playWavFallback(cacheKey: string, notes: ChimeToneSpec[], volumeScale = 1): void {
  try {
    const url = getFallbackWavBlobUrl(cacheKey, notes);
    if (!url) return;
    const audio = new Audio(url);
    audio.volume = Math.max(0.05, Math.min(1, 0.85 * volumeScale));
    activeAudioElements.add(audio);
    audio.onended = () => {
      activeAudioElements.delete(audio);
    };
    audio.onerror = () => {
      activeAudioElements.delete(audio);
    };
    window.setTimeout(() => {
      const p = audio.play();
      if (p !== undefined) {
        p.catch((err) => {
          activeAudioElements.delete(audio);
          if (err instanceof Error && err.name !== 'AbortError') {
            // Ignore AbortError
          }
        });
      }
    }, 10);
  } catch {
    // Ignore if browser strictly blocks audio before first gesture
  }
}

function playNotesReliable(cacheKey: string, notes: ChimeToneSpec[], volumeScale = 1): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      if (ctx.state === 'running') {
        scheduleChimeOnContext(ctx, notes, volumeScale);
        return;
      }

      if (ctx.state === 'suspended') {
        let handled = false;
        const fallbackTimer = window.setTimeout(() => {
          if (!handled) {
            handled = true;
            playWavFallback(cacheKey, notes, volumeScale);
          }
        }, 120);

        ctx
          .resume()
          .then(() => {
            if (handled) return;
            handled = true;
            window.clearTimeout(fallbackTimer);
            if (ctx.state === 'running') {
              scheduleChimeOnContext(ctx, notes, volumeScale);
            } else {
              playWavFallback(cacheKey, notes, volumeScale);
            }
          })
          .catch(() => {
            if (handled) return;
            handled = true;
            window.clearTimeout(fallbackTimer);
            playWavFallback(cacheKey, notes, volumeScale);
          });
        return;
      }
    }
  } catch {
    // Fallback below
  }

  playWavFallback(cacheKey, notes, volumeScale);
}

let activeNotifCustomAudio: HTMLAudioElement | null = null;
let activeNotifCustomStopTimer: number | null = null;
let activeReminderAudio: HTMLAudioElement | null = null;
let activePreviewAudio: HTMLAudioElement | null = null;
let activePreviewAudioEndedCb: (() => void) | null = null;

export function stopNotificationAudio(): void {
  if (typeof window === 'undefined') return;
  if (activeNotifCustomStopTimer !== null) {
    window.clearTimeout(activeNotifCustomStopTimer);
    activeNotifCustomStopTimer = null;
  }
  if (activeNotifCustomAudio) {
    try {
      activeNotifCustomAudio.pause();
      activeNotifCustomAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeNotifCustomAudio = null;
  }
}

export function stopTrackPreviewAudio(): void {
  if (activePreviewAudio) {
    try {
      activePreviewAudio.pause();
      activePreviewAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activePreviewAudio = null;
  }
  if (activePreviewAudioEndedCb) {
    const cb = activePreviewAudioEndedCb;
    activePreviewAudioEndedCb = null;
    cb();
  }
}

export function stopAllCustomAudioPlayback(): void {
  stopNotificationAudio();
  stopReminderRingtone();
  stopTrackPreviewAudio();
}

export async function playCustomTrackPreview(
  trackId: string,
  options?: { volume?: number; onEnded?: () => void }
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  stopAllCustomAudioPlayback();
  const url = await ensureCustomAudioUrl(trackId);
  if (!url) return false;
  try {
    const audio = new Audio(url);
    audio.volume = Math.max(0.05, Math.min(1, options?.volume ?? 0.9));
    activePreviewAudio = audio;
    activePreviewAudioEndedCb = options?.onEnded || null;
    audio.onended = () => {
      if (activePreviewAudio === audio) {
        activePreviewAudio = null;
      }
      const cb = activePreviewAudioEndedCb;
      activePreviewAudioEndedCb = null;
      cb?.();
    };
    audio.onerror = () => {
      if (activePreviewAudio === audio) {
        activePreviewAudio = null;
      }
      const cb = activePreviewAudioEndedCb;
      activePreviewAudioEndedCb = null;
      cb?.();
    };
    await audio.play();
    return true;
  } catch {
    stopTrackPreviewAudio();
    return false;
  }
}

function playCustomUrlForChannel(
  url: string,
  cfg: ChannelSoundConfig,
  fallbackKind: NotificationSoundKind
): void {
  stopNotificationAudio();
  try {
    const audio = new Audio(url);
    audio.volume = Math.max(0.05, Math.min(1, cfg.volume ?? 0.85));
    activeNotifCustomAudio = audio;
    const maxMs = Math.max(3000, (cfg.maxDurationSec || 10) * 1000);
    activeNotifCustomStopTimer = window.setTimeout(() => {
      stopNotificationAudio();
    }, maxMs);
    audio.onended = () => {
      if (activeNotifCustomAudio === audio) {
        stopNotificationAudio();
      }
    };
    audio.onerror = () => {
      if (activeNotifCustomAudio === audio) {
        stopNotificationAudio();
        playNotesReliable(`notif_${fallbackKind}`, getChimeNotes(fallbackKind, 'preset:system'), cfg.volume);
      }
    };
    const p = audio.play();
    if (p !== undefined) {
      p.catch(() => {
        stopNotificationAudio();
        playNotesReliable(`notif_${fallbackKind}`, getChimeNotes(fallbackKind, 'preset:system'), cfg.volume);
      });
    }
  } catch {
    stopNotificationAudio();
    playNotesReliable(`notif_${fallbackKind}`, getChimeNotes(fallbackKind, 'preset:system'), cfg.volume);
  }
}

/**
 * Plays a distinct chime or user-selected device audio file using configured settings.
 */
export function playNotificationChime(
  kind: NotificationSoundKind = 'default',
  options?: { force?: boolean }
): void {
  if (typeof window === 'undefined') return;
  const force = Boolean(options?.force);
  if (!force && !isExternalSoundEnabled()) return;

  const nowMs = Date.now();
  const prevMs = lastChimePlayedAt.get(kind) || 0;
  if (!force && nowMs - prevMs < 280) return;
  lastChimePlayedAt.set(kind, nowMs);

  const channel: RingtoneChannel = kind === 'alarm' ? 'operator_alarm' : 'notif_info';
  const cfg = getRingtoneSettings()[channel];
  const trackId = extractCustomTrackId(cfg.sourceId);

  if (cfg.vibrate && channel === 'notif_info') {
    triggerDeviceVibration([160, 80, 160]);
  }

  if (trackId) {
    const cachedUrl = getCachedCustomAudioUrl(trackId);
    if (cachedUrl) {
      playCustomUrlForChannel(cachedUrl, cfg, kind);
      return;
    }
    void ensureCustomAudioUrl(trackId).then((resolvedUrl) => {
      if (resolvedUrl) {
        playCustomUrlForChannel(resolvedUrl, cfg, kind);
      } else {
        playNotesReliable(`notif_${kind}`, getChimeNotes(kind, 'preset:system'), cfg.volume);
      }
    });
    return;
  }

  const presetId = cfg.sourceId || 'preset:system';
  const notes = getChimeNotes(kind, presetId);
  playNotesReliable(`notif_${kind}_${presetId}`, notes, cfg.volume);
}

export function previewChannelSound(channel: RingtoneChannel): void {
  if (channel === 'operator_alarm') {
    startReminderRingtone({ force: true, maxDurationMs: 8000 });
  } else {
    playNotificationChime('pengumuman', { force: true });
  }
}

let activeRingtoneTimer: number | null = null;
let activeRingtoneStopTimer: number | null = null;

function triggerDeviceVibration(pattern: number[] = [350, 150, 350, 150, 500]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore vibration errors in restricted browsers/iframes
  }
}

export function stopReminderRingtone(): void {
  if (typeof window === 'undefined') return;
  if (activeRingtoneTimer !== null) {
    window.clearInterval(activeRingtoneTimer);
    activeRingtoneTimer = null;
  }
  if (activeRingtoneStopTimer !== null) {
    window.clearTimeout(activeRingtoneStopTimer);
    activeRingtoneStopTimer = null;
  }
  if (activeReminderAudio) {
    try {
      activeReminderAudio.pause();
      activeReminderAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeReminderAudio = null;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}

/**
 * Starts a repeating ringtone chime (or custom uploaded audio file) + mobile vibration
 * for operator task reminders. Automatically stops after maxDurationMs unless stopped earlier.
 */
export function startReminderRingtone(options?: {
  force?: boolean;
  maxDurationMs?: number;
  onAutoStop?: () => void;
}): void {
  if (typeof window === 'undefined') return;
  const force = Boolean(options?.force);
  if (!force && !isExternalSoundEnabled()) return;

  stopReminderRingtone();

  const cfg = getRingtoneSettings().operator_alarm;
  const maxMs = Math.max(4000, options?.maxDurationMs ?? (cfg.maxDurationSec || 45) * 1000);
  const trackId = extractCustomTrackId(cfg.sourceId);

  const startPresetLoop = (presetId: string) => {
    const notes = getChimeNotes('alarm', presetId);
    const ringOnce = () => {
      playNotesReliable(`notif_alarm_${presetId}`, notes, cfg.volume);
      if (cfg.vibrate) {
        triggerDeviceVibration([350, 150, 350, 150, 500]);
      }
    };

    ringOnce();
    if (cfg.loopAlarm) {
      activeRingtoneTimer = window.setInterval(ringOnce, 2400);
    }
    activeRingtoneStopTimer = window.setTimeout(() => {
      stopReminderRingtone();
      options?.onAutoStop?.();
    }, cfg.loopAlarm ? maxMs : 4000);
  };

  const startCustomAudio = (url: string, fallbackPresetId: string) => {
    try {
      const audio = new Audio(url);
      audio.volume = Math.max(0.05, Math.min(1, cfg.volume ?? 0.95));
      audio.loop = Boolean(cfg.loopAlarm);
      activeReminderAudio = audio;

      if (cfg.vibrate) {
        triggerDeviceVibration([350, 150, 350, 150, 500]);
        activeRingtoneTimer = window.setInterval(() => {
          triggerDeviceVibration([350, 150, 350, 150, 500]);
        }, 2800);
      }

      audio.onended = () => {
        if (!cfg.loopAlarm && activeReminderAudio === audio) {
          stopReminderRingtone();
          options?.onAutoStop?.();
        }
      };

      audio.onerror = () => {
        if (activeReminderAudio === audio) {
          stopReminderRingtone();
          startPresetLoop(fallbackPresetId);
        }
      };

      activeRingtoneStopTimer = window.setTimeout(() => {
        stopReminderRingtone();
        options?.onAutoStop?.();
      }, maxMs);

      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          if (activeReminderAudio === audio) {
            stopReminderRingtone();
            startPresetLoop(fallbackPresetId);
          }
        });
      }
    } catch {
      stopReminderRingtone();
      startPresetLoop(fallbackPresetId);
    }
  };

  if (trackId) {
    const cachedUrl = getCachedCustomAudioUrl(trackId);
    if (cachedUrl) {
      startCustomAudio(cachedUrl, 'preset:alarm_tegas');
      return;
    }
    void ensureCustomAudioUrl(trackId).then((resolvedUrl) => {
      if (resolvedUrl) {
        startCustomAudio(resolvedUrl, 'preset:alarm_tegas');
      } else {
        startPresetLoop('preset:alarm_tegas');
      }
    });
    return;
  }

  startPresetLoop(cfg.sourceId || 'preset:alarm_tegas');
}

/**
 * Plays immediate scanner audio feedback using the shared unlocked AudioContext
 * with zero per-scan context creation overhead.
 */
export function playScannerBeep(
  kind: 'success' | 'duplicate' | 'error',
  enabled = true
): void {
  if (!enabled || typeof window === 'undefined') return;
  const notes: ChimeToneSpec[] =
    kind === 'success'
      ? [
          { freq: 880, start: 0, duration: 0.09, gain: 0.2, wave: 'sine' },
          { freq: 1175, start: 0.08, duration: 0.13, gain: 0.22, wave: 'sine' },
        ]
      : kind === 'duplicate'
      ? [
          { freq: 660, start: 0, duration: 0.08, gain: 0.16, wave: 'sine' },
          { freq: 660, start: 0.11, duration: 0.08, gain: 0.16, wave: 'sine' },
        ]
      : [{ freq: 280, start: 0, duration: 0.18, gain: 0.18, wave: 'sawtooth' }];

  playNotesReliable(`scan_${kind}`, notes);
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
      await ensureWebPushSubscribed();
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
  vibrate?: number[];
  skipChime?: boolean;
  actions?: Array<{ action: string; title: string }>;
}

export async function showExternalSystemNotification(
  payload: ExternalNotificationPayload,
  unreadCount?: number
): Promise<boolean> {
  // Play chime synchronously BEFORE any async badge/service-worker calls so there is zero delay
  if (!payload.silent && !payload.skipChime) {
    playNotificationChime(payload.soundKind || 'default');
  }

  if (typeof unreadCount === 'number') {
    void syncAppBadge(unreadCount);
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const vibratePattern =
    payload.vibrate ||
    (payload.soundKind === 'alarm' ? [400, 150, 400, 150, 600] : [240, 100, 240]);

  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: payload.message,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.id || `lentera-notif-${Date.now()}`,
    renotify: true,
    silent: Boolean(payload.silent),
    requireInteraction: Boolean(payload.requireInteraction),
    vibrate: vibratePattern,
    data: { url: payload.url || '/?tab=notifikasi' },
    ...(payload.actions && payload.actions.length > 0 ? { actions: payload.actions } : {}),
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
            vibrate: vibratePattern,
            actions: payload.actions || [],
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
