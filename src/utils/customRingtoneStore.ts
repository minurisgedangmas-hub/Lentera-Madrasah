export type RingtoneChannel = 'notif_info' | 'operator_alarm';

export interface CustomRingtoneMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number | null;
  createdAt: number;
}

export interface ChannelSoundConfig {
  sourceId: string; // 'preset:<id>' | 'custom:<id>'
  volume: number; // 0.1 - 1.0
  maxDurationSec: number; // e.g. 5 | 10 | 15 | 30 (notif_info), 45 (operator_alarm)
  loopAlarm: boolean;
  vibrate: boolean;
}

export interface RingtoneSettingsState {
  notif_info: ChannelSoundConfig;
  operator_alarm: ChannelSoundConfig;
}

export interface BuiltInRingtonePreset {
  id: string;
  label: string;
  description: string;
  recommendedFor: 'notif_info' | 'operator_alarm' | 'both';
}

export const BUILTIN_RINGTONE_PRESETS: BuiltInRingtonePreset[] = [
  {
    id: 'preset:system',
    label: 'Bawaan Sistem (Standar)',
    description: 'Nada lembut khas Lentera Madrasah sesuai jenis notifikasi.',
    recommendedFor: 'notif_info',
  },
  {
    id: 'preset:lonceng_madrasah',
    label: 'Lonceng Madrasah Harmonis',
    description: 'Tiga nada hangat dan jernih seperti bel pengumuman sekolah.',
    recommendedFor: 'both',
  },
  {
    id: 'preset:kristal_lembut',
    label: 'Kristal Lembut (Info & Chat)',
    description: 'Dentingan ringan dan nyaman untuk pembaruan informasi atau pesan.',
    recommendedFor: 'notif_info',
  },
  {
    id: 'preset:alarm_tegas',
    label: 'Alarm Pengingat Tegas (Standar)',
    description: 'Nada berulang bertempo cepat untuk pengingat jatuh tempo tugas.',
    recommendedFor: 'operator_alarm',
  },
  {
    id: 'preset:sirine_halus',
    label: 'Nada Pengingat Dua Nada',
    description: 'Pola dua nada yang jelas terdengar di ruang kerja tata usaha.',
    recommendedFor: 'operator_alarm',
  },
];

export const MAX_CUSTOM_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB per file
const AUDIO_EXT_REGEX = /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm|opus|3gp|amr)$/i;

const DB_NAME = 'lentera_madrasah_ringtones_db';
const DB_VERSION = 1;
const STORE_NAME = 'ringtones';
const SETTINGS_STORAGE_KEY = 'lentera_ringtone_settings_v1';
const TRACK_META_STORAGE_KEY = 'lentera_ringtone_tracks_meta_v1';

export const DEFAULT_RINGTONE_SETTINGS: RingtoneSettingsState = {
  notif_info: {
    sourceId: 'preset:system',
    volume: 0.85,
    maxDurationSec: 10,
    loopAlarm: false,
    vibrate: true,
  },
  operator_alarm: {
    sourceId: 'preset:alarm_tegas',
    volume: 0.95,
    maxDurationSec: 45,
    loopAlarm: true,
    vibrate: true,
  },
};

interface StoredRingtoneRecord extends CustomRingtoneMeta {
  blob: Blob;
}

const audioUrlCache = new Map<string, string>();
let preloadPromise: Promise<void> | null = null;

function openRingtoneDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('Penyimpanan audio browser (IndexedDB) tidak tersedia.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan nada dering.'));
  });
}

function readTrackMetaListFallback(): CustomRingtoneMeta[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRACK_META_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomRingtoneMeta[]) : [];
  } catch {
    return [];
  }
}

function writeTrackMetaListFallback(list: CustomRingtoneMeta[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRACK_META_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function getRingtoneSettings(): RingtoneSettingsState {
  if (typeof window === 'undefined') return DEFAULT_RINGTONE_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_RINGTONE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<RingtoneSettingsState>;
    return {
      notif_info: {
        ...DEFAULT_RINGTONE_SETTINGS.notif_info,
        ...(parsed.notif_info || {}),
      },
      operator_alarm: {
        ...DEFAULT_RINGTONE_SETTINGS.operator_alarm,
        ...(parsed.operator_alarm || {}),
      },
    };
  } catch {
    return DEFAULT_RINGTONE_SETTINGS;
  }
}

export function saveRingtoneSettings(next: RingtoneSettingsState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('lentera:ringtone-settings-changed', { detail: next }));
  } catch {
    // Ignore storage errors
  }
}

export function updateChannelRingtoneConfig(
  channel: RingtoneChannel,
  patch: Partial<ChannelSoundConfig>
): RingtoneSettingsState {
  const current = getRingtoneSettings();
  const updated: RingtoneSettingsState = {
    ...current,
    [channel]: {
      ...current[channel],
      ...patch,
    },
  };
  saveRingtoneSettings(updated);
  return updated;
}

export function extractCustomTrackId(sourceId: string): string | null {
  if (!sourceId.startsWith('custom:')) return null;
  const id = sourceId.slice('custom:'.length).trim();
  return id || null;
}

export function getCachedCustomAudioUrl(trackId: string): string | null {
  return audioUrlCache.get(trackId) || null;
}

export async function preloadCustomRingtones(): Promise<void> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    try {
      const db = await openRingtoneDb();
      const records = await new Promise<StoredRingtoneRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as StoredRingtoneRecord[]) || []);
        req.onerror = () => reject(req.error);
      });
      db.close();

      const metas: CustomRingtoneMeta[] = [];
      for (const rec of records) {
        if (rec.blob && !audioUrlCache.has(rec.id)) {
          audioUrlCache.set(rec.id, URL.createObjectURL(rec.blob));
        }
        metas.push({
          id: rec.id,
          name: rec.name,
          mimeType: rec.mimeType,
          sizeBytes: rec.sizeBytes,
          durationSec: rec.durationSec,
          createdAt: rec.createdAt,
        });
      }
      writeTrackMetaListFallback(metas.sort((a, b) => b.createdAt - a.createdAt));
    } catch {
      // Ignore preload errors
    } finally {
      preloadPromise = null;
    }
  })();

  return preloadPromise;
}

export async function ensureCustomAudioUrl(trackId: string): Promise<string | null> {
  const existing = audioUrlCache.get(trackId);
  if (existing) return existing;

  try {
    const db = await openRingtoneDb();
    const rec = await new Promise<StoredRingtoneRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(trackId);
      req.onsuccess = () => resolve(req.result as StoredRingtoneRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();

    if (rec?.blob) {
      const url = URL.createObjectURL(rec.blob);
      audioUrlCache.set(rec.id, url);
      return url;
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function listCustomRingtones(): Promise<CustomRingtoneMeta[]> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return readTrackMetaListFallback();
  }
  try {
    const db = await openRingtoneDb();
    const records = await new Promise<StoredRingtoneRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredRingtoneRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    const metas: CustomRingtoneMeta[] = records
      .map((rec) => {
        if (rec.blob && !audioUrlCache.has(rec.id)) {
          audioUrlCache.set(rec.id, URL.createObjectURL(rec.blob));
        }
        return {
          id: rec.id,
          name: rec.name,
          mimeType: rec.mimeType,
          sizeBytes: rec.sizeBytes,
          durationSec: rec.durationSec,
          createdAt: rec.createdAt,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    writeTrackMetaListFallback(metas);
    return metas;
  } catch {
    return readTrackMetaListFallback();
  }
}

function detectAudioDuration(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') {
      resolve(null);
      return;
    }
    const tempUrl = URL.createObjectURL(blob);
    const audio = new Audio();
    let settled = false;

    const finish = (dur: number | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(tempUrl);
      resolve(dur);
    };

    const timeout = window.setTimeout(() => finish(null), 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : null;
      finish(d);
    };
    audio.onerror = () => {
      window.clearTimeout(timeout);
      finish(null);
    };
    audio.src = tempUrl;
  });
}

export function validateAudioFile(file: File): string | null {
  const isAudioType = file.type.startsWith('audio/') || AUDIO_EXT_REGEX.test(file.name);
  if (!isAudioType) {
    return `File "${file.name}" bukan format audio yang didukung (gunakan MP3, WAV, M4A, OGG, atau AAC).`;
  }
  if (file.size <= 0) {
    return `File "${file.name}" kosong atau rusak.`;
  }
  if (file.size > MAX_CUSTOM_AUDIO_BYTES) {
    return `Ukuran file "${file.name}" melebihi batas maksimal 15 MB.`;
  }
  return null;
}

export async function saveCustomRingtoneFile(file: File): Promise<CustomRingtoneMeta> {
  const validationError = validateAudioFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const durationSec = await detectAudioDuration(file);
  const id = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: StoredRingtoneRecord = {
    id,
    name: file.name.replace(/\s+/g, ' ').trim() || `Nada Dering ${new Date().toLocaleTimeString('id-ID')}`,
    mimeType: file.type || 'audio/mpeg',
    sizeBytes: file.size,
    durationSec,
    createdAt: Date.now(),
    blob: file,
  };

  const db = await openRingtoneDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Gagal menyimpan file audio ke perangkat.'));
  });
  db.close();

  const objectUrl = URL.createObjectURL(file);
  audioUrlCache.set(id, objectUrl);

  const meta: CustomRingtoneMeta = {
    id: record.id,
    name: record.name,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    durationSec: record.durationSec,
    createdAt: record.createdAt,
  };

  const existing = readTrackMetaListFallback().filter((m) => m.id !== id);
  writeTrackMetaListFallback([meta, ...existing]);
  window.dispatchEvent(new CustomEvent('lentera:ringtone-library-changed'));
  return meta;
}

export async function deleteCustomRingtone(trackId: string): Promise<void> {
  const cachedUrl = audioUrlCache.get(trackId);
  if (cachedUrl) {
    URL.revokeObjectURL(cachedUrl);
    audioUrlCache.delete(trackId);
  }

  if (typeof window !== 'undefined' && 'indexedDB' in window) {
    const db = await openRingtoneDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(trackId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  }

  const remaining = readTrackMetaListFallback().filter((m) => m.id !== trackId);
  writeTrackMetaListFallback(remaining);

  // Reset any channel that was pointing to the deleted track back to default preset
  const currentSettings = getRingtoneSettings();
  let changed = false;
  if (currentSettings.notif_info.sourceId === `custom:${trackId}`) {
    currentSettings.notif_info.sourceId = DEFAULT_RINGTONE_SETTINGS.notif_info.sourceId;
    changed = true;
  }
  if (currentSettings.operator_alarm.sourceId === `custom:${trackId}`) {
    currentSettings.operator_alarm.sourceId = DEFAULT_RINGTONE_SETTINGS.operator_alarm.sourceId;
    changed = true;
  }
  if (changed) {
    saveRingtoneSettings(currentSettings);
  }

  window.dispatchEvent(new CustomEvent('lentera:ringtone-library-changed'));
}

export function formatAudioFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatAudioDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '--:--';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${String(rem).padStart(2, '0')}`;
}
