import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FolderUp,
  Music,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BUILTIN_RINGTONE_PRESETS,
  CustomRingtoneMeta,
  DEFAULT_RINGTONE_SETTINGS,
  RingtoneChannel,
  RingtoneSettingsState,
  deleteCustomRingtone,
  extractCustomTrackId,
  formatAudioDuration,
  formatAudioFileSize,
  getRingtoneSettings,
  listCustomRingtones,
  saveCustomRingtoneFile,
  saveRingtoneSettings,
  updateChannelRingtoneConfig,
} from '../utils/customRingtoneStore';
import {
  isExternalSoundEnabled,
  playCustomTrackPreview,
  previewChannelSound,
  setExternalSoundEnabled,
  stopAllCustomAudioPlayback,
  stopTrackPreviewAudio,
} from '../utils/externalNotifications';

interface RingtoneSettingsViewProps {
  madrasahName?: string;
  showOperatorAlarmConfig?: boolean;
  onOpenOperatorTasks?: () => void;
  onOpenNotifications?: () => void;
}

const ACCEPTED_AUDIO_EXTENSIONS =
  'audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.webm,.opus,.3gp,.amr';

export function RingtoneSettingsView({
  madrasahName,
  showOperatorAlarmConfig = true,
  onOpenOperatorTasks,
  onOpenNotifications,
}: RingtoneSettingsViewProps) {
  const [settings, setSettings] = useState<RingtoneSettingsState>(() => getRingtoneSettings());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isExternalSoundEnabled());
  const [tracks, setTracks] = useState<CustomRingtoneMeta[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [activeChannelPreview, setActiveChannelPreview] = useState<RingtoneChannel | null>(null);
  const [deletingTrackId, setDeletingTrackId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const libraryInputRef = useRef<HTMLInputElement | null>(null);
  const quickUploadTargetRef = useRef<RingtoneChannel | null>(null);
  const previewResetTimerRef = useRef<number | null>(null);

  const loadTracks = useCallback(async () => {
    setLoadingTracks(true);
    try {
      const list = await listCustomRingtones();
      setTracks(list);
      setSettings(getRingtoneSettings());
    } finally {
      setLoadingTracks(false);
    }
  }, []);

  useEffect(() => {
    void loadTracks();
    const handleLibraryChange = () => {
      void loadTracks();
    };
    const handleSettingsChange = () => {
      setSettings(getRingtoneSettings());
    };
    window.addEventListener('lentera:ringtone-library-changed', handleLibraryChange);
    window.addEventListener('lentera:ringtone-settings-changed', handleSettingsChange);
    return () => {
      window.removeEventListener('lentera:ringtone-library-changed', handleLibraryChange);
      window.removeEventListener('lentera:ringtone-settings-changed', handleSettingsChange);
      if (previewResetTimerRef.current !== null) {
        window.clearTimeout(previewResetTimerRef.current);
      }
      stopAllCustomAudioPlayback();
    };
  }, [loadTracks]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const stopAnyPreview = () => {
    if (previewResetTimerRef.current !== null) {
      window.clearTimeout(previewResetTimerRef.current);
      previewResetTimerRef.current = null;
    }
    stopAllCustomAudioPlayback();
    setPlayingTrackId(null);
    setActiveChannelPreview(null);
  };

  const handleToggleMasterSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setExternalSoundEnabled(next);
    if (!next) {
      stopAnyPreview();
    }
    setFeedback({
      type: 'success',
      message: next
        ? 'Suara notifikasi dan alarm pengingat diaktifkan.'
        : 'Semua suara notifikasi & alarm disenyapkan (popup tetap muncul).',
    });
  };

  const triggerUploadPicker = (assignToChannel: RingtoneChannel | null) => {
    quickUploadTargetRef.current = assignToChannel;
    if (libraryInputRef.current) {
      libraryInputRef.current.value = '';
      libraryInputRef.current.click();
    }
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const assignTarget = quickUploadTargetRef.current;
    quickUploadTargetRef.current = null;

    setUploading(true);
    setFeedback(null);
    const saved: CustomRingtoneMeta[] = [];
    const errors: string[] = [];

    for (const file of Array.from(files)) {
      try {
        const meta = await saveCustomRingtoneFile(file);
        saved.push(meta);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `Gagal memproses ${file.name}.`);
      }
    }

    await loadTracks();

    if (saved.length > 0 && assignTarget) {
      const updated = updateChannelRingtoneConfig(assignTarget, {
        sourceId: `custom:${saved[0].id}`,
      });
      setSettings(updated);
    }

    setUploading(false);

    if (errors.length > 0 && saved.length === 0) {
      setFeedback({ type: 'error', message: errors[0] });
    } else if (saved.length > 0) {
      const targetText =
        assignTarget === 'notif_info'
          ? ' dan langsung dipasang untuk Notifikasi Informasi'
          : assignTarget === 'operator_alarm'
          ? ' dan langsung dipasang untuk Alarm Kerjaan Operator'
          : '';
      const warningSuffix = errors.length > 0 ? ` (${errors[0]})` : '';
      setFeedback({
        type: 'success',
        message: `${saved.length} suara dari perangkat berhasil disimpan${targetText}.${warningSuffix}`,
      });
    }
  };

  const handleChannelChange = (
    channel: RingtoneChannel,
    patch: Partial<RingtoneSettingsState[RingtoneChannel]>
  ) => {
    const updated = updateChannelRingtoneConfig(channel, patch);
    setSettings(updated);
  };

  const handlePreviewChannel = (channel: RingtoneChannel) => {
    if (activeChannelPreview === channel) {
      stopAnyPreview();
      return;
    }
    stopAnyPreview();
    setActiveChannelPreview(channel);
    previewChannelSound(channel);
    const durationMs =
      channel === 'operator_alarm'
        ? 8200
        : Math.max(3000, Math.min(12000, (settings.notif_info.maxDurationSec || 10) * 1000));
    previewResetTimerRef.current = window.setTimeout(() => {
      setActiveChannelPreview((curr) => (curr === channel ? null : curr));
    }, durationMs);
  };

  const handleTogglePlayTrack = async (trackId: string) => {
    if (playingTrackId === trackId) {
      stopTrackPreviewAudio();
      setPlayingTrackId(null);
      return;
    }
    stopAnyPreview();
    setPlayingTrackId(trackId);
    const ok = await playCustomTrackPreview(trackId, {
      volume: 0.9,
      onEnded: () => {
        setPlayingTrackId((curr) => (curr === trackId ? null : curr));
      },
    });
    if (!ok) {
      setPlayingTrackId(null);
      setFeedback({
        type: 'error',
        message: 'Tidak dapat memutar file audio ini. Pastikan format didukung oleh browser perangkat.',
      });
    }
  };

  const handleAssignTrack = (track: CustomRingtoneMeta, channel: RingtoneChannel) => {
    const updated = updateChannelRingtoneConfig(channel, {
      sourceId: `custom:${track.id}`,
    });
    setSettings(updated);
    setFeedback({
      type: 'success',
      message:
        channel === 'notif_info'
          ? `"${track.name}" dipilih sebagai nada notifikasi pembaruan informasi & lain-lain.`
          : `"${track.name}" dipilih sebagai nada alarm pengingat kerjaan operator.`,
    });
  };

  const handleDeleteTrack = async (track: CustomRingtoneMeta) => {
    setDeletingTrackId(track.id);
    if (playingTrackId === track.id) {
      stopAnyPreview();
    }
    try {
      await deleteCustomRingtone(track.id);
      await loadTracks();
      setFeedback({
        type: 'success',
        message: `Suara "${track.name}" dihapus dari pustaka perangkat.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menghapus file suara.',
      });
    } finally {
      setDeletingTrackId(null);
    }
  };

  const handleResetDefaults = () => {
    stopAnyPreview();
    saveRingtoneSettings(DEFAULT_RINGTONE_SETTINGS);
    setSettings(DEFAULT_RINGTONE_SETTINGS);
    setFeedback({
      type: 'success',
      message: 'Pengaturan nada dering dikembalikan ke bawaan standar sistem.',
    });
  };

  const resolveSourceLabel = (sourceId: string): string => {
    const customId = extractCustomTrackId(sourceId);
    if (customId) {
      const found = tracks.find((t) => t.id === customId);
      return found ? `${found.name} (File HP/Laptop)` : 'File suara perangkat';
    }
    const preset = BUILTIN_RINGTONE_PRESETS.find((p) => p.id === sourceId);
    return preset ? preset.label : 'Bawaan Sistem (Standar)';
  };

  const isPlayingAnything = Boolean(playingTrackId || activeChannelPreview);

  return (
    <div className="space-y-6">
      <input
        ref={libraryInputRef}
        type="file"
        accept={ACCEPTED_AUDIO_EXTENSIONS}
        multiple
        onChange={handleFilesSelected}
        className="hidden"
      />

      {/* Header Banner */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-2xl p-5 sm:p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F3D88B]">
            <Music className="w-4 h-4 shrink-0" />
            <span>{madrasahName || 'Lentera Madrasah'} · Pengaturan Audio Perangkat</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Pengaturan Nada Dering &amp; Alarm
          </h1>
          <p className="text-xs sm:text-sm text-[#CDE4DB] leading-relaxed">
            Pilih nada dering bawaan atau ambil file suara langsung dari penyimpanan HP / Laptop
            untuk notifikasi pembaruan informasi{showOperatorAlarmConfig ? ' serta alarm pengingat kerjaan operator' : ''}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleMasterSound}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              soundEnabled
                ? 'border-[#2B6E59] bg-[#0B4333] text-[#E6F1EC] hover:bg-[#105340]'
                : 'border-rose-400/50 bg-rose-950/60 text-rose-200 hover:bg-rose-900/60'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#F3D88B]" />
            ) : (
              <VolumeX className="w-4 h-4 text-rose-300" />
            )}
            <span>{soundEnabled ? 'Suara Aktif' : 'Suara Senyap'}</span>
          </button>

          {isPlayingAnything && (
            <button
              type="button"
              onClick={stopAnyPreview}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Hentikan Suara</span>
            </button>
          )}

          <button
            type="button"
            disabled={uploading}
            onClick={() => triggerUploadPicker(null)}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#D4A74A] hover:bg-[#E0B65C] text-[#062C21] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Mengunggah...' : 'Ambil Suara HP / Laptop'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-md hover:bg-black/5 shrink-0 cursor-pointer"
            aria-label="Tutup pesan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!soundEnabled && (
        <div className="px-4 py-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
          <span>
            Mode suara saat ini sedang <strong>Senyap</strong>. Aktifkan suara agar nada dering pilihan Anda berbunyi saat ada pembaruan informasi atau alarm.
          </span>
          <button
            type="button"
            onClick={handleToggleMasterSound}
            className="px-3 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Aktifkan Suara
          </button>
        </div>
      )}

      {/* Channel Configuration Grid */}
      <div
        className={`grid grid-cols-1 ${showOperatorAlarmConfig ? 'lg:grid-cols-2' : ''} gap-5`}
      >
        {/* Saluran 1: Notifikasi Pembaruan Informasi & Lain-lain */}
        <section className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-[#064E3B] flex items-center justify-center shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#5C6660]">
                    Pengumuman · Obrolan · Nilai · Pantau Absensi · Izin
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#111C18] mt-0.5">
                    Notifikasi Pembaruan Informasi &amp; Lain-lain
                  </h2>
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="ringtone-notif-info-select"
                className="block text-xs font-semibold text-[#111C18] mb-1.5"
              >
                Sumber Nada Dering Notifikasi
              </label>
              <select
                id="ringtone-notif-info-select"
                value={settings.notif_info.sourceId}
                onChange={(e) =>
                  handleChannelChange('notif_info', { sourceId: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
              >
                <optgroup label="Nada Bawaan Aplikasi">
                  {BUILTIN_RINGTONE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </optgroup>
                {tracks.length > 0 && (
                  <optgroup label="Suara dari Penyimpanan HP / Laptop">
                    {tracks.map((trk) => (
                      <option key={trk.id} value={`custom:${trk.id}`}>
                        {trk.name} ({formatAudioDuration(trk.durationSec)})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <p className="text-xs text-[#5C6660] mt-1.5 truncate">
                Aktif saat ini: <span className="font-semibold text-[#064E3B]">{resolveSourceLabel(settings.notif_info.sourceId)}</span>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[#111C18] mb-1.5">
                  <label htmlFor="vol-notif-info">Volume Suara</label>
                  <span className="font-mono tabular-nums text-[#064E3B]">
                    {Math.round((settings.notif_info.volume ?? 0.85) * 100)}%
                  </span>
                </div>
                <input
                  id="vol-notif-info"
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={Math.round((settings.notif_info.volume ?? 0.85) * 100)}
                  onChange={(e) =>
                    handleChannelChange('notif_info', {
                      volume: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full accent-[#064E3B] cursor-pointer"
                />
              </div>

              <div>
                <label
                  htmlFor="dur-notif-info"
                  className="block text-xs font-semibold text-[#111C18] mb-1.5"
                >
                  Batas Durasi Putar Audio
                </label>
                <select
                  id="dur-notif-info"
                  value={settings.notif_info.maxDurationSec}
                  onChange={(e) =>
                    handleChannelChange('notif_info', {
                      maxDurationSec: Number(e.target.value) || 10,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#D4CFC2] bg-white text-xs sm:text-sm text-[#111C18]"
                >
                  <option value={5}>Maksimal 5 detik</option>
                  <option value={10}>Maksimal 10 detik</option>
                  <option value={15}>Maksimal 15 detik</option>
                  <option value={30}>Maksimal 30 detik</option>
                </select>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#111C18] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={settings.notif_info.vibrate}
                onChange={(e) =>
                  handleChannelChange('notif_info', { vibrate: e.target.checked })
                }
                className="w-4 h-4 rounded border-[#D4CFC2] accent-[#064E3B]"
              />
              <span>Aktifkan getar HP saat notifikasi pembaruan masuk</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t border-[#EAE6DB]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handlePreviewChannel('notif_info')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeChannelPreview === 'notif_info'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-[#064E3B] hover:bg-[#04392B] text-[#FAF8F2]'
                }`}
              >
                {activeChannelPreview === 'notif_info' ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Hentikan Tes</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Uji Nada Notifikasi</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={uploading}
                onClick={() => triggerUploadPicker('notif_info')}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D4CFC2] bg-white hover:bg-[#F5F3EC] text-xs font-semibold text-[#111C18] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderUp className="w-3.5 h-3.5 text-[#064E3B]" />
                <span>Pilih dari HP/Laptop</span>
              </button>
            </div>

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="text-xs font-semibold text-[#064E3B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Buka Notifikasi
              </button>
            )}
          </div>
        </section>

        {/* Saluran 2: Alarm Pengingat Kerjaan Operator */}
        {showOperatorAlarmConfig && (
          <section className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                    <ClipboardCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#5C6660]">
                      Jatuh Tempo Tugas · Popup Layar · Tes Alarm Operator
                    </p>
                    <h2 className="font-display text-lg font-bold text-[#111C18] mt-0.5">
                      Alarm Pengingat Kerjaan Operator
                    </h2>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="ringtone-operator-alarm-select"
                  className="block text-xs font-semibold text-[#111C18] mb-1.5"
                >
                  Sumber Nada Dering Alarm Operator
                </label>
                <select
                  id="ringtone-operator-alarm-select"
                  value={settings.operator_alarm.sourceId}
                  onChange={(e) =>
                    handleChannelChange('operator_alarm', { sourceId: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                >
                  <optgroup label="Nada Bawaan Aplikasi">
                    {BUILTIN_RINGTONE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </optgroup>
                  {tracks.length > 0 && (
                    <optgroup label="Suara dari Penyimpanan HP / Laptop">
                      {tracks.map((trk) => (
                        <option key={trk.id} value={`custom:${trk.id}`}>
                          {trk.name} ({formatAudioDuration(trk.durationSec)})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="text-xs text-[#5C6660] mt-1.5 truncate">
                  Aktif saat ini: <span className="font-semibold text-amber-800">{resolveSourceLabel(settings.operator_alarm.sourceId)}</span>
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-[#111C18] mb-1.5">
                    <label htmlFor="vol-operator-alarm">Volume Alarm</label>
                    <span className="font-mono tabular-nums text-amber-800">
                      {Math.round((settings.operator_alarm.volume ?? 0.95) * 100)}%
                    </span>
                  </div>
                  <input
                    id="vol-operator-alarm"
                    type="range"
                    min={20}
                    max={100}
                    step={5}
                    value={Math.round((settings.operator_alarm.volume ?? 0.95) * 100)}
                    onChange={(e) =>
                      handleChannelChange('operator_alarm', {
                        volume: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-amber-600 cursor-pointer"
                  />
                </div>

                <div>
                  <label
                    htmlFor="dur-operator-alarm"
                    className="block text-xs font-semibold text-[#111C18] mb-1.5"
                  >
                    Batas Durasi Dering Alarm
                  </label>
                  <select
                    id="dur-operator-alarm"
                    value={settings.operator_alarm.maxDurationSec}
                    onChange={(e) =>
                      handleChannelChange('operator_alarm', {
                        maxDurationSec: Number(e.target.value) || 45,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#D4CFC2] bg-white text-xs sm:text-sm text-[#111C18]"
                  >
                    <option value={15}>15 detik</option>
                    <option value={30}>30 detik</option>
                    <option value={45}>45 detik (Standar)</option>
                    <option value={60}>60 detik</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#111C18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.operator_alarm.loopAlarm}
                    onChange={(e) =>
                      handleChannelChange('operator_alarm', { loopAlarm: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-[#D4CFC2] accent-amber-600"
                  />
                  <span>Ulangi nada dering terus sampai dimatikan</span>
                </label>

                <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#111C18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.operator_alarm.vibrate}
                    onChange={(e) =>
                      handleChannelChange('operator_alarm', { vibrate: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-[#D4CFC2] accent-amber-600"
                  />
                  <span>Getarkan HP berulang saat pengingat tugas berbunyi</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-4 border-t border-[#EAE6DB]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePreviewChannel('operator_alarm')}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeChannelPreview === 'operator_alarm'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-amber-600 hover:bg-amber-700 text-white'
                  }`}
                >
                  {activeChannelPreview === 'operator_alarm' ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Matikan Tes Alarm</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Uji Alarm Operator</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => triggerUploadPicker('operator_alarm')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D4CFC2] bg-white hover:bg-[#F5F3EC] text-xs font-semibold text-[#111C18] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderUp className="w-3.5 h-3.5 text-amber-700" />
                  <span>Pilih dari HP/Laptop</span>
                </button>
              </div>

              {onOpenOperatorTasks && (
                <button
                  type="button"
                  onClick={onOpenOperatorTasks}
                  className="text-xs font-semibold text-amber-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Buka List Kerjaan
                </button>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Custom Audio Library from Phone / Laptop Storage */}
      <section className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#111C18]">
              Pustaka Suara dari Penyimpanan HP / Laptop ({tracks.length})
            </h2>
            <p className="text-xs text-[#5C6660] mt-0.5">
              Format didukung: MP3, WAV, M4A, OGG, AAC, FLAC · Maksimal 15 MB per file · Tersimpan lokal di perangkat Anda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-[#D4CFC2] bg-white hover:bg-[#FAF8F2] text-xs font-semibold text-[#4A5550] hover:text-[#111C18] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Standar</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => triggerUploadPicker(null)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04392B] text-[#FAF8F2] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5 text-[#F3D88B]" />
              <span>{uploading ? 'Memproses...' : 'Tambah File Suara'}</span>
            </button>
          </div>
        </div>

        {loadingTracks ? (
          <div className="p-8 text-center text-sm text-[#5C6660]">
            Memuat pustaka suara perangkat...
          </div>
        ) : tracks.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#E9E6DC] text-[#064E3B] flex items-center justify-center mx-auto">
              <Music className="w-6 h-6" />
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <p className="text-sm font-semibold text-[#111C18]">
                Belum ada file suara dari HP / Laptop yang ditambahkan
              </p>
              <p className="text-xs text-[#5C6660] leading-relaxed">
                Klik tombol di bawah untuk memilih nada dering MP3, rekaman suara, atau file audio favorit dari penyimpanan perangkat Anda.
              </p>
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => triggerUploadPicker(null)}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04392B] text-[#FAF8F2] text-xs font-semibold cursor-pointer"
            >
              <FolderUp className="w-4 h-4 text-[#F3D88B]" />
              <span>Pilih File Suara dari HP / Laptop</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#EFECE2]">
            {tracks.map((track) => {
              const isPlaying = playingTrackId === track.id;
              const isNotifActive = settings.notif_info.sourceId === `custom:${track.id}`;
              const isAlarmActive =
                showOperatorAlarmConfig &&
                settings.operator_alarm.sourceId === `custom:${track.id}`;

              return (
                <div
                  key={track.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#F5F3EC]/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePlayTrack(track.id)}
                      aria-label={isPlaying ? `Hentikan ${track.name}` : `Putar ${track.name}`}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isPlaying
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'bg-[#E4EFE9] text-[#064E3B] hover:bg-[#D3E6DC]'
                      }`}
                    >
                      {isPlaying ? (
                        <Square className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111C18] truncate">{track.name}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6660] mt-0.5">
                        <span className="font-mono tabular-nums">
                          {formatAudioDuration(track.durationSec)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatAudioFileSize(track.sizeBytes)}
                        </span>
                        {(isNotifActive || isAlarmActive) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#064E3B]">
                              {[
                                isNotifActive ? 'Aktif di Notif Info' : '',
                                isAlarmActive ? 'Aktif di Alarm Operator' : '',
                              ]
                                .filter(Boolean)
                                .join(' & ')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAssignTrack(track, 'notif_info')}
                      className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isNotifActive
                          ? 'bg-[#064E3B] border-[#064E3B] text-white'
                          : 'bg-white border-[#D4CFC2] text-[#111C18] hover:bg-[#E4EFE9] hover:border-[#064E3B]/40'
                      }`}
                    >
                      {isNotifActive && <Check className="w-3.5 h-3.5" />}
                      <span>Pakai u/ Notif Info</span>
                    </button>

                    {showOperatorAlarmConfig && (
                      <button
                        type="button"
                        onClick={() => handleAssignTrack(track, 'operator_alarm')}
                        className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isAlarmActive
                            ? 'bg-amber-600 border-amber-600 text-white'
                            : 'bg-white border-[#D4CFC2] text-[#111C18] hover:bg-amber-50 hover:border-amber-400'
                        }`}
                      >
                        {isAlarmActive && <Check className="w-3.5 h-3.5" />}
                        <span>Pakai u/ Alarm Operator</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={deletingTrackId === track.id}
                      onClick={() => void handleDeleteTrack(track)}
                      aria-label={`Hapus ${track.name}`}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#D4CFC2] bg-white text-[#5C6660] hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                      title="Hapus file suara"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
