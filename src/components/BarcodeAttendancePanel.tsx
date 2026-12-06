import { type ChangeEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  Barcode,
  BookOpen,
  CalendarOff,
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  ExternalLink,
  ImageUp,
  Info,
  Keyboard,
  Printer,
  RefreshCw,
  ScanBarcode,
  Search,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { todayIsoDate } from '../lib/validation';
import { recordAttendanceBatchWithNotifications } from '../services/schoolService';
import {
  AttendanceRecord,
  AttendanceStatus,
  SchoolClass,
  StudentRecord,
} from '../types/school';
import {
  isExternalNotifEnabled,
  showExternalSystemNotification,
} from '../utils/externalNotifications';
import { detectIndonesiaHoliday } from '../utils/indonesiaHolidays';

type BarcodeSubMode = 'scan' | 'cards';
type ScanScopeMode = 'all' | 'class';
type BarcodeFormatMode = 'CODE128' | 'CODE39';
type CardLayoutMode = 'card' | 'sticker';

interface ScanLogItem {
  id: string;
  rawCode: string;
  scannedAt: string;
  outcome: 'saved' | 'draft' | 'already_recorded' | 'not_found' | 'out_of_scope' | 'error';
  message: string;
  student?: StudentRecord;
  appliedStatus?: AttendanceStatus;
}

const ATTENDANCE_STATUSES: AttendanceStatus[] = ['Hadir', 'Izin', 'Sakit', 'Alpha'];

const SUPPORTED_BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
];

function formatCurrentTimeWib(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
    2,
    '0'
  )}:${String(now.getSeconds()).padStart(2, '0')}`;
}

function normalizeCodeToken(raw: string): string {
  return raw.replace(/[\r\n\t\u0000-\u001F]/g, '').trim();
}

function stripLeadingZeros(digits: string): string {
  return digits.replace(/^0+/, '') || '0';
}

function playScanTone(kind: 'success' | 'duplicate' | 'error', enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const beep = (freq: number, start: number, duration: number, gainVal = 0.14) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'error' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(gainVal, now + start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    };

    if (kind === 'success') {
      beep(880, 0, 0.09, 0.15);
      beep(1175, 0.09, 0.13, 0.15);
    } else if (kind === 'duplicate') {
      beep(660, 0, 0.08, 0.1);
      beep(660, 0.11, 0.08, 0.1);
    } else {
      beep(280, 0, 0.18, 0.12);
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

function NisnBarcodeSvg({
  value,
  format,
  height = 46,
  barWidth = 1.7,
  fontSize = 12,
  svgId,
}: {
  value: string;
  format: BarcodeFormatMode;
  height?: number;
  barWidth?: number;
  fontSize?: number;
  svgId?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const cleanValue = normalizeCodeToken(value);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    if (!cleanValue) {
      el.innerHTML = '';
      setRenderError('NISN belum diisi');
      return;
    }

    try {
      let isBarcodeValid = true;
      JsBarcode(el, cleanValue, {
        format,
        width: barWidth,
        height,
        displayValue: true,
        font: 'JetBrains Mono, monospace',
        fontSize,
        textMargin: 3,
        margin: 6,
        background: '#ffffff',
        lineColor: '#111C18',
        valid: (valid) => {
          isBarcodeValid = valid;
        },
      });
      if (!isBarcodeValid) {
        setRenderError(`Format ${format} tidak valid untuk "${cleanValue}"`);
      } else {
        setRenderError(null);
      }
    } catch {
      setRenderError(`Gagal membuat barcode ${format}`);
    }
  }, [cleanValue, format, height, barWidth, fontSize]);

  if (!cleanValue || renderError) {
    return (
      <div className="py-3 px-2 rounded-lg border border-dashed border-amber-300 bg-amber-50 text-[11px] text-amber-800 text-center">
        {renderError || 'NISN kosong'}
      </div>
    );
  }

  return (
    <svg
      id={svgId}
      ref={svgRef}
      className="max-w-full h-auto mx-auto block"
      aria-label={`Barcode NISN ${cleanValue}`}
    />
  );
}

export function BarcodeAttendancePanel({
  classes,
  students,
  attendance,
  selectedClassId,
  onChangeSelectedClassId,
  selectedDate,
  onChangeSelectedDate,
  sendNotifications,
  onChangeSendNotifications,
  canEdit,
  madrasahName,
  classTeacherUidsMap = {},
  onScanDraftUpdate,
  onOpenDailyList,
  onOpenTeachingJournal,
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  attendance: AttendanceRecord[];
  selectedClassId: string;
  onChangeSelectedClassId: (id: string) => void;
  selectedDate: string;
  onChangeSelectedDate: (date: string) => void;
  sendNotifications: boolean;
  onChangeSendNotifications: (val: boolean) => void;
  canEdit: boolean;
  madrasahName?: string;
  classTeacherUidsMap?: Record<string, string[]>;
  onScanDraftUpdate?: (studentId: string, status: AttendanceStatus, notes: string) => void;
  onOpenDailyList?: () => void;
  onOpenTeachingJournal?: (classId: string, date: string) => void;
}) {
  const { firebaseUser, profile } = useAuth();

  const [subMode, setSubMode] = useState<BarcodeSubMode>('scan');
  const [scopeMode, setScopeMode] = useState<ScanScopeMode>('all');
  const [scanStatus, setScanStatus] = useState<AttendanceStatus>('Hadir');
  const [autoSave, setAutoSave] = useState(true);
  const [appendTimeNote, setAppendTimeNote] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [allowHolidayOverride, setAllowHolidayOverride] = useState(false);

  const [manualInput, setManualInput] = useState('');
  const [scanLogs, setScanLogs] = useState<ScanLogItem[]>([]);
  const [lastScanResult, setLastScanResult] = useState<ScanLogItem | null>(null);
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [showPendingList, setShowPendingList] = useState(false);

  const holidayInfo = useMemo(() => detectIndonesiaHoliday(selectedDate), [selectedDate]);
  const isHolidayLocked = holidayInfo.isHoliday && !allowHolidayOverride;
  const isEditableNow = canEdit && !isHolidayLocked;

  useEffect(() => {
    setAllowHolidayOverride(false);
  }, [selectedDate]);

  // Camera scanner state
  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fileScanning, setFileScanning] = useState(false);

  // Barcode Card Generator / Print state
  const [cardClassFilter, setCardClassFilter] = useState<string>('semua');
  const [cardSearch, setCardSearch] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeFormatMode>('CODE128');
  const [cardLayout, setCardLayout] = useState<CardLayoutMode>('card');

  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraDirectInputRef = useRef<HTMLInputElement | null>(null);
  const html5ScannerRef = useRef<Html5Qrcode | null>(null);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => !s.status || s.status === 'Aktif')
        .sort((a, b) => {
          const clsCmp = (a.className || '').localeCompare(b.className || '', 'id-ID');
          if (clsCmp !== 0) return clsCmp;
          return a.fullName.localeCompare(b.fullName, 'id-ID');
        }),
    [students]
  );

  const scopedActiveStudents = useMemo(() => {
    if (scopeMode === 'class' && selectedClassId) {
      return activeStudents.filter((s) => s.classId === selectedClassId);
    }
    return activeStudents;
  }, [activeStudents, scopeMode, selectedClassId]);

  // Index existing attendance records for selectedDate across ALL visible classes
  const existingForDateByStudentId = useMemo(() => {
    const map: Record<string, AttendanceRecord> = {};
    for (const rec of attendance) {
      if (rec.date === selectedDate) {
        map[rec.studentId] = rec;
      }
    }
    return map;
  }, [attendance, selectedDate]);

  // Keep fresh refs so camera callback never reads stale state
  const latestStateRef = useRef({
    activeStudents,
    scopeMode,
    selectedClassId,
    selectedDate,
    scanStatus,
    autoSave,
    appendTimeNote,
    soundEnabled,
    sendNotifications,
    canEdit,
    isHolidayLocked,
    holidayTitle: holidayInfo.title,
    existingForDateByStudentId,
    classes,
    classTeacherUidsMap,
    firebaseUser,
    profile,
  });

  latestStateRef.current = {
    activeStudents,
    scopeMode,
    selectedClassId,
    selectedDate,
    scanStatus,
    autoSave,
    appendTimeNote,
    soundEnabled,
    sendNotifications,
    canEdit,
    isHolidayLocked,
    holidayTitle: holidayInfo.title,
    existingForDateByStudentId,
    classes,
    classTeacherUidsMap,
    firebaseUser,
    profile,
  };

  const stopCameraSafely = useCallback(async () => {
    const scanner = html5ScannerRef.current;
    if (!scanner) {
      setCameraActive(false);
      return;
    }
    try {
      if (scanner.isScanning) {
        await scanner.stop();
      }
    } catch {
      // Ignore stop error if already stopped
    }
    try {
      scanner.clear();
    } catch {
      // Ignore clear error
    }
    html5ScannerRef.current = null;
    setCameraActive(false);
  }, []);

  // Cleanup camera when leaving component or switching to Cards tab
  useEffect(() => {
    if (subMode !== 'scan') {
      void stopCameraSafely();
    }
  }, [subMode, stopCameraSafely]);

  useEffect(() => {
    return () => {
      void stopCameraSafely();
    };
  }, [stopCameraSafely]);

  // Lookup student by scanned barcode token (NISN)
  const findStudentByBarcode = useCallback(
    (rawCode: string): StudentRecord | null => {
      const clean = normalizeCodeToken(rawCode);
      if (!clean) return null;

      // 1. Exact trimmed NISN match
      const exact = latestStateRef.current.activeStudents.find(
        (s) => normalizeCodeToken(s.nisn) === clean
      );
      if (exact) return exact;

      // 2. Digits-only match (handles spaces/dashes added by custom barcode labels)
      const digitsOnly = clean.replace(/\D/g, '');
      if (digitsOnly.length >= 5) {
        const digitMatches = latestStateRef.current.activeStudents.filter(
          (s) => normalizeCodeToken(s.nisn).replace(/\D/g, '') === digitsOnly
        );
        if (digitMatches.length === 1) return digitMatches[0];

        // 3. Leading-zero-stripped match (common when Excel converts NISN to number before barcode generation)
        const strippedInput = stripLeadingZeros(digitsOnly);
        const zeroMatches = latestStateRef.current.activeStudents.filter((s) => {
          const sDigits = normalizeCodeToken(s.nisn).replace(/\D/g, '');
          return sDigits.length >= 5 && stripLeadingZeros(sDigits) === strippedInput;
        });
        if (zeroMatches.length === 1) return zeroMatches[0];
      }

      return null;
    },
    []
  );

  const persistSingleScan = useCallback(
    (student: StudentRecord, targetStatus: AttendanceStatus, noteText: string, existingRec?: AttendanceRecord) => {
      const state = latestStateRef.current;
      if (!state.firebaseUser || !state.profile || !state.canEdit) {
        return Promise.reject(new Error('Anda tidak memiliki izin mencatat absensi.'));
      }

      const targetClass = state.classes.find((c) => c.id === student.classId);
      const mappedTeacherUids = state.classTeacherUidsMap[student.classId] || [];
      const mergedTeacherUids = Array.from(
        new Set(
          [
            ...mappedTeacherUids,
            targetClass?.homeroomTeacherUid || '',
            ...(student.teacherUids || []),
            state.firebaseUser.uid,
          ].filter((u) => Boolean(u) && u !== 'unassigned')
        )
      );

      const job = async () => {
        setSavingStudentId(student.id);
        try {
          await recordAttendanceBatchWithNotifications({
            entries: [
              {
                student,
                status: targetStatus,
                notes: noteText,
              },
            ],
            date: state.selectedDate,
            teacherUid: state.firebaseUser!.uid,
            teacherName: state.profile!.displayName,
            teacherUids: mergedTeacherUids,
            existingRecordsById: existingRec ? { [existingRec.id]: existingRec } : undefined,
            sendNotifications: state.sendNotifications,
          });
        } finally {
          setSavingStudentId((prev) => (prev === student.id ? null : prev));
        }
      };

      const next = writeQueueRef.current.then(job, job);
      writeQueueRef.current = next.catch(() => {});
      return next;
    },
    []
  );

  const handleDecodedBarcode = useCallback(
    async (rawCode: string, source: 'camera' | 'manual' | 'file', forceUpdateStatus?: AttendanceStatus) => {
      const clean = normalizeCodeToken(rawCode);
      if (!clean) return;

      const nowMs = Date.now();
      if (source === 'camera') {
        const lastSeen = cooldownMapRef.current.get(clean) || 0;
        if (nowMs - lastSeen < 2500) {
          return;
        }
        cooldownMapRef.current.set(clean, nowMs);
      }

      const state = latestStateRef.current;
      const timeLabel = formatCurrentTimeWib();

      if (state.isHolidayLocked) {
        playScanTone('error', state.soundEnabled);
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'error',
          message: `Tanggal ${state.selectedDate} adalah ${state.holidayTitle}. Aktifkan opsi "Buka scan di hari libur" jika ada kegiatan khusus.`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
        return;
      }

      const matched = findStudentByBarcode(clean);

      if (!matched) {
        playScanTone('error', state.soundEnabled);
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'not_found',
          message: `NISN "${clean}" tidak ditemukan pada daftar siswa aktif.`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
        return;
      }

      if (
        state.scopeMode === 'class' &&
        state.selectedClassId &&
        matched.classId !== state.selectedClassId
      ) {
        const selectedCls = state.classes.find((c) => c.id === state.selectedClassId);
        playScanTone('error', state.soundEnabled);
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'out_of_scope',
          student: matched,
          message: `${matched.fullName} berada di Kelas ${matched.className}, bukan Kelas ${
            selectedCls?.name || '-'
          }. Ubah cakupan ke "Semua Kelas" untuk scan lintas kelas.`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
        return;
      }

      const targetStatus = forceUpdateStatus || state.scanStatus;
      const existingRec = state.existingForDateByStudentId[matched.id];

      if (!forceUpdateStatus && existingRec && existingRec.status === targetStatus) {
        playScanTone('duplicate', state.soundEnabled);
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'already_recorded',
          student: matched,
          appliedStatus: existingRec.status,
          message: `${matched.fullName} (Kelas ${matched.className}) sudah tercatat ${existingRec.status} pada ${state.selectedDate}.`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
        return;
      }

      const noteText = state.appendTimeNote
        ? `Scan barcode NISN pukul ${timeLabel.slice(0, 5)}`
        : existingRec?.notes || '';

      onScanDraftUpdate?.(matched.id, targetStatus, noteText);

      if (!state.autoSave || !state.canEdit) {
        playScanTone('success', state.soundEnabled);
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'draft',
          student: matched,
          appliedStatus: targetStatus,
          message: state.canEdit
            ? `${matched.fullName} ditandai ${targetStatus} di draf (belum disimpan ke database).`
            : `${matched.fullName} dikenali (mode lihat saja).`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
        return;
      }

      try {
        await persistSingleScan(matched, targetStatus, noteText, existingRec);
        playScanTone('success', state.soundEnabled);
        if (state.sendNotifications && isExternalNotifEnabled()) {
          void showExternalSystemNotification({
            id: `scan_${matched.id}_${state.selectedDate}`,
            title: `📋 Scan Absensi: ${matched.fullName}`,
            message: `${matched.fullName} (Kelas ${matched.className}) tercatat ${targetStatus} pukul ${timeLabel.slice(0, 5)}.`,
            url: '/?tab=absensi',
            soundKind: targetStatus === 'Hadir' ? 'absensi' : 'absensi_alert',
            silent: state.soundEnabled,
          });
        }
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'saved',
          student: matched,
          appliedStatus: targetStatus,
          message: existingRec
            ? `Status ${matched.fullName} diperbarui menjadi ${targetStatus} dan tersimpan.`
            : `${matched.fullName} (Kelas ${matched.className}) berhasil dicatat ${targetStatus}.`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
      } catch (err) {
        playScanTone('error', state.soundEnabled);
        const item: ScanLogItem = {
          id: `scan_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          rawCode: clean,
          scannedAt: timeLabel,
          outcome: 'error',
          student: matched,
          message:
            err instanceof Error && err.message
              ? err.message
              : `Gagal menyimpan absensi ${matched.fullName}.`,
        };
        setLastScanResult(item);
        setScanLogs((prev) => [item, ...prev].slice(0, 60));
      }
    },
    [findStudentByBarcode, onScanDraftUpdate, persistSingleScan]
  );

  const [cameraPermissionBlocked, setCameraPermissionBlocked] = useState(false);

  const isInIframe = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const handleStartCamera = async (overrideCameraId?: string) => {
    if (!canEdit) return;
    setCameraError(null);
    setCameraPermissionBlocked(false);
    setCameraStarting(true);

    try {
      await stopCameraSafely();
      // Allow Android camera HAL a brief settle window after stopping any previous stream
      await new Promise((r) => setTimeout(r, 180));

      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraPermissionBlocked(true);
        setCameraError(
          'Browser atau mode pratinjau saat ini tidak menyediakan akses kamera WebRTC. Gunakan opsi "Foto Barcode (Kamera HP)", Scanner USB, atau Ketik NISN.'
        );
        return;
      }

      // Check Permissions API only if supported and explicitly denied (never pre-acquire+stop stream)
      try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          const permStatus = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (permStatus.state === 'denied') {
            throw new DOMException('Camera permission denied', 'NotAllowedError');
          }
        }
      } catch (permErr) {
        if (permErr instanceof DOMException && permErr.name === 'NotAllowedError') {
          throw permErr;
        }
        // Ignore Permissions API unsupported browsers (e.g., iOS Safari)
      }

      const startScannerWith = async (source: string | MediaTrackConstraints) => {
        const scanner = new Html5Qrcode('nisn-barcode-reader', {
          formatsToSupport: SUPPORTED_BARCODE_FORMATS,
          useBarCodeDetectorIfSupported: true,
          verbose: false,
        });
        html5ScannerRef.current = scanner;

        await scanner.start(
          source,
          {
            fps: 20,
            qrbox: (viewfinderWidth, viewfinderHeight) => {
              const dim = Math.min(viewfinderWidth, viewfinderHeight);
              const size = Math.max(220, Math.min(320, Math.floor(dim * 0.8)));
              return { width: size, height: size };
            },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            void handleDecodedBarcode(decodedText, 'camera');
          },
          () => {
            // Frame misses are normal during active continuous scanning
          }
        );
      };

      const explicitId = overrideCameraId || selectedCameraId || '';
      const candidateSources: Array<string | MediaTrackConstraints> = [];
      if (explicitId) {
        candidateSources.push(explicitId);
      }
      candidateSources.push({
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 1280 },
      });
      candidateSources.push({ facingMode: 'environment' });
      candidateSources.push({ facingMode: 'user' });

      let started = false;
      let lastStartError: unknown = null;
      for (const source of candidateSources) {
        try {
          await stopCameraSafely();
          const el = document.getElementById('nisn-barcode-reader');
          if (el) el.innerHTML = '';
          await startScannerWith(source);
          started = true;
          break;
        } catch (err) {
          lastStartError = err;
          const msg = err instanceof Error ? err.message : String(err || '');
          // Don't keep retrying constraints if OS/browser explicitly denied permission
          if (/NotAllowedError|Permission denied|Permission dismissed/i.test(msg)) {
            break;
          }
          await new Promise((r) => setTimeout(r, 240));
        }
      }

      // Final enumerated-device fallback only if all facingMode constraints failed cleanly
      if (!started) {
        try {
          const fetched = await Html5Qrcode.getCameras();
          const deviceList = fetched.map((d, idx) => ({
            id: d.id,
            label: d.label || `Kamera ${idx + 1}`,
          }));
          setCameras(deviceList);
          const rearCamera = deviceList.find((d) =>
            /back|rear|belakang|environment/i.test(d.label)
          );
          const targetId = rearCamera?.id || deviceList[0]?.id;
          if (targetId && targetId !== explicitId) {
            await stopCameraSafely();
            const el = document.getElementById('nisn-barcode-reader');
            if (el) el.innerHTML = '';
            await startScannerWith(targetId);
            started = true;
            setSelectedCameraId(targetId);
          }
        } catch {
          // Preserve original error
        }
      }

      if (!started) {
        throw lastStartError || new Error('Gagal menginisialisasi kamera.');
      }

      setCameraActive(true);

      // Enumerate devices AFTER the active stream starts so PWA camera selector works without race conditions
      try {
        const fetched = await Html5Qrcode.getCameras();
        const deviceList = fetched.map((d, idx) => ({
          id: d.id,
          label: d.label || `Kamera ${idx + 1}`,
        }));
        setCameras(deviceList);
        if (!selectedCameraId && !overrideCameraId) {
          const rearCamera = deviceList.find((d) =>
            /back|rear|belakang|environment/i.test(d.label)
          );
          if (rearCamera?.id) setSelectedCameraId(rearCamera.id);
        }
      } catch {
        // Non-fatal if browser hides device labels
      }
    } catch (err) {
      await stopCameraSafely();
      const errName =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: string }).name)
          : '';
      const rawMsg = err instanceof Error ? err.message : String(err || '');
      if (
        /NotAllowedError|Permission|denied|blocked/i.test(errName) ||
        /NotAllowedError|Permission|denied|blocked/i.test(rawMsg)
      ) {
        setCameraPermissionBlocked(true);
        setCameraError(
          isInIframe
            ? 'Pratinjau dalam jendela tersemat (iframe) membatasi akses kamera langsung. Buka aplikasi di tab baru browser atau gunakan tombol "Foto Barcode (Kamera HP)".'
            : 'Izin kamera belum aktif pada aplikasi PWA ini. Jika sudah diizinkan di Chrome, buka Pengaturan HP → Aplikasi → Lentera Madrasah → Izin → Kamera → Izinkan (lalu buka ulang PWA), atau langsung gunakan "Foto Barcode (Kamera HP)".'
        );
      } else if (/NotReadableError|TrackStartError|could not start video source/i.test(rawMsg + errName)) {
        setCameraError(
          'Kamera sedang dipakai oleh aplikasi/tab lain atau perlu penyegaran. Tutup aplikasi kamera lain, coba lagi, atau gunakan "Foto Barcode (Kamera HP)".'
        );
      } else if (/NotFoundError|OverconstrainedError|no camera|Requested device not found/i.test(rawMsg + errName)) {
        setCameraError(
          'Kamera tidak ditemukan atau tidak cocok. Silakan gunakan tombol "Foto Barcode (Kamera HP)" atau Scanner USB.'
        );
      } else {
        setCameraError(
          `Kamera tidak dapat dimulai (${rawMsg || 'perlu akses ulang'}). Gunakan tombol "Foto Barcode (Kamera HP)" atau Scanner USB.`
        );
      }
    } finally {
      setCameraStarting(false);
    }
  };

  const downscaleImageForScan = async (file: File): Promise<File> => {
    const bitmap = await createImageBitmap(file);
    try {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');
      ctx.drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
      if (!blob) throw new Error('Failed to encode JPEG');
      return new File([blob], 'barcode-scan.jpg', { type: 'image/jpeg' });
    } finally {
      bitmap.close();
    }
  };

  const handleScanImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileScanning(true);
    setCameraError(null);
    let helperScanner: Html5Qrcode | null = null;
    try {
      // Fast-path: Native BarcodeDetector on Android Chrome PWA handles high-res camera photos reliably
      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => {
            detect: (source: ImageBitmap) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (BarcodeDetectorCtor) {
        try {
          const detector = new BarcodeDetectorCtor({
            formats: [
              'code_128',
              'code_39',
              'code_93',
              'ean_13',
              'ean_8',
              'itf',
              'codabar',
              'upc_a',
              'upc_e',
              'qr_code',
              'data_matrix',
            ],
          });
          const bitmap = await createImageBitmap(file);
          try {
            const barcodes = await detector.detect(bitmap);
            const firstHit = barcodes.find((b) => Boolean(b.rawValue && b.rawValue.trim()));
            if (firstHit?.rawValue) {
              await handleDecodedBarcode(firstHit.rawValue, 'file');
              return;
            }
          } finally {
            bitmap.close();
          }
        } catch {
          // Fall back to Html5Qrcode
        }
      }

      helperScanner = new Html5Qrcode('nisn-barcode-file-helper', {
        formatsToSupport: SUPPORTED_BARCODE_FORMATS,
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });

      try {
        const decodedText = await helperScanner.scanFile(file, false);
        await handleDecodedBarcode(decodedText, 'file');
      } catch {
        // Retry with EXIF-normalized, downscaled image for 12MP–48MP mobile camera shots
        const normalizedFile = await downscaleImageForScan(file);
        const decodedText = await helperScanner.scanFile(normalizedFile, false);
        await handleDecodedBarcode(decodedText, 'file');
      }
    } catch {
      playScanTone('error', soundEnabled);
      setCameraError(
        'Barcode tidak terbaca dari foto tersebut. Pastikan kartu barcode NISN fokus, tidak silau/terpotong, lalu coba potret ulang.'
      );
    } finally {
      try {
        helperScanner?.clear();
      } catch {
        // ignore cleanup error
      }
      setFileScanning(false);
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = normalizeCodeToken(manualInput);
    if (!trimmed) return;
    setManualInput('');
    void handleDecodedBarcode(trimmed, 'manual');
    scanInputRef.current?.focus();
  };

  // Summary metrics for selectedDate within current scope
  const attendanceStats = useMemo(() => {
    let recorded = 0;
    let hadir = 0;
    let pending = 0;
    const unscannedStudents: StudentRecord[] = [];

    for (const stu of scopedActiveStudents) {
      const rec = existingForDateByStudentId[stu.id];
      if (rec) {
        recorded += 1;
        if (rec.status === 'Hadir') hadir += 1;
      } else {
        pending += 1;
        unscannedStudents.push(stu);
      }
    }

    return {
      total: scopedActiveStudents.length,
      recorded,
      hadir,
      pending,
      unscannedStudents,
    };
  }, [scopedActiveStudents, existingForDateByStudentId]);

  const sessionStats = useMemo(() => {
    return {
      saved: scanLogs.filter((l) => l.outcome === 'saved' || l.outcome === 'draft').length,
      duplicate: scanLogs.filter((l) => l.outcome === 'already_recorded').length,
      unknown: scanLogs.filter((l) => l.outcome === 'not_found' || l.outcome === 'out_of_scope').length,
    };
  }, [scanLogs]);

  // Barcode Card Generator filtered students
  const cardStudents = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    return activeStudents.filter((stu) => {
      if (cardClassFilter !== 'semua' && stu.classId !== cardClassFilter) return false;
      if (q) {
        return (
          stu.fullName.toLowerCase().includes(q) ||
          stu.nisn.toLowerCase().includes(q) ||
          stu.className.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeStudents, cardClassFilter, cardSearch]);

  const handleDownloadSvgBarcode = (stu: StudentRecord) => {
    const svgEl = document.getElementById(`nisn-svg-${stu.id}`);
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgEl);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Barcode_NISN_${stu.nisn || stu.id}_${stu.fullName.replace(/[^a-zA-Z0-9_-]/g, '_')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintBarcodes = () => {
    document.body.classList.add('printing-barcodes');
    const cleanup = () => {
      document.body.classList.remove('printing-barcodes');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  return (
    <div className="space-y-5">
      {/* Header & Mode Switcher */}
      <div className="no-print flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#111C18]">
            Absensi Scan Barcode NISN
          </h1>
          <p className="text-sm text-[#4A5550] mt-1">
            Pindai barcode dari NISN siswa via kamera HP/webcam atau scanner USB/Bluetooth untuk mencatat kehadiran secara langsung.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#EAE6DB] rounded-lg shrink-0 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setSubMode('scan')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subMode === 'scan'
                ? 'bg-white text-[#064E3B] shadow-sm'
                : 'text-[#4A5550] hover:text-[#111C18]'
            }`}
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            <span>Scanner Absensi</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('cards')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subMode === 'cards'
                ? 'bg-white text-[#064E3B] shadow-sm'
                : 'text-[#4A5550] hover:text-[#111C18]'
            }`}
          >
            <Barcode className="w-3.5 h-3.5" />
            <span>Cetak Barcode NISN ({activeStudents.length})</span>
          </button>
        </div>
      </div>

      {subMode === 'scan' && (
        <div className="space-y-5 no-print">
          {/* Scan Settings Bar */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Cakupan Siswa Scan
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE2] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setScopeMode('all')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      scopeMode === 'all'
                        ? 'bg-white text-[#064E3B] shadow-sm'
                        : 'text-[#4A5550] hover:text-[#111C18]'
                    }`}
                  >
                    Semua Kelas
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeMode('class')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      scopeMode === 'class'
                        ? 'bg-white text-[#064E3B] shadow-sm'
                        : 'text-[#4A5550] hover:text-[#111C18]'
                    }`}
                  >
                    Per Kelas
                  </button>
                </div>
              </div>

              {scopeMode === 'class' && (
                <div className="md:col-span-3">
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Kelas Aktif
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => onChangeSelectedClassId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name} ({c.academicYear})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={scopeMode === 'class' ? 'md:col-span-3' : 'md:col-span-4'}>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Tanggal Absensi
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => onChangeSelectedDate(e.target.value || todayIsoDate())}
                    className="flex-1 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                  />
                  <button
                    type="button"
                    onClick={() => onChangeSelectedDate(todayIsoDate())}
                    className="px-2.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] whitespace-nowrap cursor-pointer"
                  >
                    Hari Ini
                  </button>
                </div>
              </div>

              <div className={scopeMode === 'class' ? 'md:col-span-3' : 'md:col-span-5'}>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Status Diberikan Saat Scan
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ATTENDANCE_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setScanStatus(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                        scanStatus === st
                          ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                          : 'bg-white text-[#4A5550] border-[#D4CFC2] hover:bg-[#F5F3EC]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFECE2] text-xs text-[#4A5550]">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoSave}
                    onChange={(e) => setAutoSave(e.target.checked)}
                    className="rounded border-[#D4CFC2] text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <span className="font-medium text-[#111C18]">Simpan otomatis ke database saat scan</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={appendTimeNote}
                    onChange={(e) => setAppendTimeNote(e.target.checked)}
                    className="rounded border-[#D4CFC2] text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <span>Catat jam scan di keterangan</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sendNotifications}
                    onChange={(e) => onChangeSendNotifications(e.target.checked)}
                    className="rounded border-[#D4CFC2] text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <span>Notifikasi Siswa/Ortu</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] whitespace-nowrap cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#064E3B]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-[#6B7280]" />
                )}
                <span>{soundEnabled ? 'Suara Bip Aktif' : 'Suara Dibisukan'}</span>
              </button>
            </div>
          </div>

          {holidayInfo.isHoliday && (
            <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-200/70 text-amber-900 flex items-center justify-center shrink-0 mt-0.5">
                  <CalendarOff className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold">{holidayInfo.title}</p>
                  <p className="text-xs text-amber-900/90 mt-0.5 leading-relaxed">
                    {holidayInfo.description}
                  </p>
                </div>
              </div>
              {canEdit && (
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-950 cursor-pointer shrink-0 select-none">
                  <input
                    type="checkbox"
                    checked={allowHolidayOverride}
                    onChange={(e) => setAllowHolidayOverride(e.target.checked)}
                    className="rounded border-amber-400 text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <span>Buka scan di hari libur</span>
                </label>
              )}
            </div>
          )}

          {/* Attendance Progress Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Target Siswa</span>
                <Users className="w-4 h-4 text-[#064E3B]" />
              </div>
              <p className="font-mono text-2xl font-bold text-[#111C18] tabular-nums mt-1.5">
                {attendanceStats.total}
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">
                {scopeMode === 'all' ? 'Semua rombel aktif' : 'Rombel terpilih'}
              </p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Sudah Tercatat</span>
                <span className="font-mono text-xs font-bold text-[#064E3B] tabular-nums">
                  {attendanceStats.total > 0
                    ? `${Math.round((attendanceStats.recorded / attendanceStats.total) * 100)}%`
                    : '0%'}
                </span>
              </div>
              <p className="font-mono text-2xl font-bold text-[#064E3B] tabular-nums mt-1.5">
                {attendanceStats.recorded}
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">
                Hadir: <span className="font-mono tabular-nums font-semibold">{attendanceStats.hadir}</span> siswa
              </p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Belum Scan</span>
              </div>
              <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1.5">
                {attendanceStats.pending}
              </p>
              <button
                type="button"
                onClick={() => setShowPendingList((v) => !v)}
                className="text-xs font-semibold text-[#064E3B] hover:underline mt-0.5 cursor-pointer"
              >
                {showPendingList ? 'Sembunyikan daftar' : 'Lihat siswa belum scan'}
              </button>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Scan Sesi Ini</span>
                <ScanBarcode className="w-4 h-4 text-[#064E3B]" />
              </div>
              <p className="font-mono text-2xl font-bold text-[#111C18] tabular-nums mt-1.5">
                {scanLogs.length}
              </p>
              <p className="text-xs text-[#5C6660] font-mono tabular-nums mt-0.5">
                Masuk {sessionStats.saved} · Ulang {sessionStats.duplicate} · Asing {sessionStats.unknown}
              </p>
            </div>
          </div>

          {showPendingList && (
            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#111C18]">
                  Siswa Belum Tercatat Pada {selectedDate} ({attendanceStats.unscannedStudents.length})
                </h2>
                {onOpenDailyList && (
                  <button
                    type="button"
                    onClick={onOpenDailyList}
                    className="text-xs font-semibold text-[#064E3B] hover:underline cursor-pointer"
                  >
                    Buka Daftar Absensi Manual
                  </button>
                )}
              </div>
              {attendanceStats.unscannedStudents.length === 0 ? (
                <p className="text-xs text-[#064E3B] font-medium">
                  Seluruh siswa pada cakupan ini sudah tercatat kehadirannya.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                  {attendanceStats.unscannedStudents.map((stu) => (
                    <div
                      key={stu.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#EAE6DB] bg-white text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#111C18] truncate">{stu.fullName}</p>
                        <p className="text-[11px] font-mono text-[#5C6660] tabular-nums">
                          NISN {stu.nisn} · Kelas {stu.className}
                        </p>
                      </div>
                      {isEditableNow && (
                        <button
                          type="button"
                          onClick={() => void handleDecodedBarcode(stu.nisn, 'manual')}
                          className="px-2 py-1 rounded border border-[#B8D5C6] bg-[#E4EFE9] text-[#064E3B] font-semibold hover:bg-[#D5E7DD] whitespace-nowrap cursor-pointer shrink-0"
                        >
                          Catat {scanStatus}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Main 2-Column Scanner Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: USB/Manual Scanner + Camera Scanner */}
            <div className="lg:col-span-7 space-y-4">
              {/* Hardware USB / Bluetooth Scanner & Quick NISN Input */}
              <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-[#064E3B]" />
                    <h2 className="font-display text-base font-bold text-[#111C18]">
                      Scanner Barcode USB / Bluetooth &amp; Input NISN
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => scanInputRef.current?.focus()}
                    className="text-xs font-semibold text-[#064E3B] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Fokuskan Kolom Scan
                  </button>
                </div>

                <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
                  <input
                    ref={scanInputRef}
                    type="text"
                    inputMode="numeric"
                    disabled={!isEditableNow}
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Klik di sini, lalu tembak barcode NISN (atau ketik NISN + Enter)..."
                    className="flex-1 px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono tabular-nums text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/30 focus:border-[#064E3B] disabled:bg-[#F5F3EC]"
                  />
                  <button
                    type="submit"
                    disabled={!isEditableNow || !manualInput.trim()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    <span>Catat Scan</span>
                  </button>
                </form>
                <p className="text-xs text-[#5C6660]">
                  Scanner barcode USB/Bluetooth bekerja otomatis layaknya keyboard dan langsung menyimpan setelah mengirim karakter Enter.
                </p>
              </div>

              {/* Camera & Image File Scanner */}
              <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Camera className="w-4 h-4 text-[#064E3B]" />
                    <h2 className="font-display text-base font-bold text-[#111C18]">
                      Scan via Kamera HP / Webcam
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!cameraActive ? (
                      <button
                        type="button"
                        disabled={!isEditableNow || cameraStarting}
                        onClick={() => void handleStartCamera()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{cameraStarting ? 'Membuka Kamera...' : 'Aktifkan Kamera'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void stopCameraSafely()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <CameraOff className="w-3.5 h-3.5" />
                        <span>Matikan Kamera</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!isEditableNow || fileScanning}
                      onClick={() => cameraDirectInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#064E3B] bg-[#064E3B]/10 text-xs font-semibold text-[#064E3B] hover:bg-[#064E3B]/20 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      title="Buka kamera bawaan HP untuk memotret barcode langsung tanpa perlu izin WebRTC"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#064E3B]" />
                      <span>{fileScanning ? 'Membaca...' : 'Foto Barcode (Kamera HP)'}</span>
                    </button>
                    <input
                      ref={cameraDirectInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleScanImageFile}
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={!isEditableNow || fileScanning}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <ImageUp className="w-3.5 h-3.5 text-[#064E3B]" />
                      <span>{fileScanning ? 'Membaca...' : 'Pilih dari Galeri'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleScanImageFile}
                      className="hidden"
                    />
                  </div>
                </div>

                {cameras.length > 1 && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-[#4A5550] whitespace-nowrap">
                      Pilih Kamera:
                    </label>
                    <select
                      value={selectedCameraId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedCameraId(nextId);
                        if (cameraActive) {
                          void handleStartCamera(nextId);
                        }
                      }}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                    >
                      {cameras.map((cam) => (
                        <option key={cam.id} value={cam.id}>
                          {cam.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {cameraError && (
                  <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-900 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                      <span className="leading-relaxed">{cameraError}</span>
                    </div>
                    {cameraPermissionBlocked && (
                      <div className="flex flex-wrap items-center gap-2 pl-6">
                        <button
                          type="button"
                          onClick={() => cameraDirectInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#064E3B] text-white font-semibold hover:bg-[#04392B] whitespace-nowrap cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Foto Barcode (Kamera HP Langsung)</span>
                        </button>
                        {isInIframe && typeof window !== 'undefined' && (
                          <a
                            href={window.location.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-700 text-white font-semibold hover:bg-amber-800 whitespace-nowrap"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Buka di Tab Baru</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => window.location.reload()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-700 text-white font-semibold hover:bg-red-800 whitespace-nowrap cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Muat Ulang Halaman</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStartCamera()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-300 bg-white text-red-800 font-semibold hover:bg-red-100/60 whitespace-nowrap cursor-pointer"
                        >
                          <span>Coba Kamera Lagi</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="relative rounded-xl overflow-hidden bg-[#0E1814] border border-[#1E332B] aspect-square max-w-sm mx-auto w-full flex items-center justify-center shadow-inner">
                  <div id="nisn-barcode-reader" className="w-full" />
                  {!cameraActive && !cameraStarting && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-[#C6DDD4]">
                      <ScanBarcode className="w-10 h-10 text-[#D4A74A] mb-3" />
                      <p className="text-sm font-semibold text-[#FAF8F2]">
                        Kamera Pemindai Barcode NISN Siap Digunakan
                      </p>
                      <p className="text-xs text-[#A4BEB4] max-w-md mt-1">
                        Mendukung barcode batang (Code 128, Code 39, EAN-13, ITF) maupun QR Code yang dibuat dari NISN siswa.
                      </p>
                    </div>
                  )}
                </div>
                <div id="nisn-barcode-file-helper" className="hidden" />
              </div>
            </div>

            {/* Right: Live Result & Scan Session Log */}
            <div className="lg:col-span-5 space-y-4">
              {/* Latest Result Card */}
              <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-[#111C18]">
                    Hasil Scan Terakhir
                  </h2>
                  {savingStudentId && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#064E3B]">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Menyimpan...
                    </span>
                  )}
                </div>

                {!lastScanResult ? (
                  <div className="py-8 text-center border border-dashed border-[#DDD9CE] rounded-lg bg-[#FAF8F2]">
                    <p className="text-sm font-medium text-[#4A5550]">
                      Belum ada barcode NISN dipindai pada sesi ini.
                    </p>
                    <p className="text-xs text-[#6B7280] mt-1">
                      Arahkan kartu barcode NISN siswa ke kamera atau gunakan scanner USB.
                    </p>
                  </div>
                ) : (
                  <div
                    className={`p-4 rounded-xl border space-y-2.5 ${
                      lastScanResult.outcome === 'saved' || lastScanResult.outcome === 'draft'
                        ? 'bg-[#E4EFE9] border-[#B8D5C6] text-[#064E3B]'
                        : lastScanResult.outcome === 'already_recorded'
                        ? 'bg-sky-50 border-sky-200 text-sky-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {lastScanResult.outcome === 'saved' || lastScanResult.outcome === 'draft' ? (
                          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                        ) : lastScanResult.outcome === 'already_recorded' ? (
                          <Info className="w-5 h-5 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">
                            {lastScanResult.student
                              ? lastScanResult.student.fullName
                              : 'Kode Tidak Dikenal'}
                          </p>
                          <p className="text-xs font-mono tabular-nums opacity-90">
                            {lastScanResult.student
                              ? `NISN ${lastScanResult.student.nisn} · Kelas ${lastScanResult.student.className}`
                              : `Terbaca: ${lastScanResult.rawCode}`}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums shrink-0">
                        {lastScanResult.scannedAt}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed">{lastScanResult.message}</p>

                    {lastScanResult.student && canEdit && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-black/10">
                        <span className="text-[11px] font-medium opacity-85">Ubah cepat status:</span>
                        {ATTENDANCE_STATUSES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() =>
                              void handleDecodedBarcode(
                                lastScanResult.student!.nisn,
                                'manual',
                                st
                              )
                            }
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                              lastScanResult.appliedStatus === st
                                ? 'bg-[#064E3B] text-white border-[#064E3B]'
                                : 'bg-white/90 text-[#111C18] border-black/15 hover:bg-white'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Session Feed */}
              <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-[#111C18]">
                    Riwayat Scan Sesi Ini
                  </h2>
                  {scanLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setScanLogs([]);
                        setLastScanResult(null);
                      }}
                      className="text-xs font-medium text-[#5C6660] hover:text-red-700 cursor-pointer"
                    >
                      Bersihkan Log
                    </button>
                  )}
                </div>

                {scanLogs.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-4 text-center">
                    Log pemindaian akan muncul secara real-time di sini.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EFECE2] max-h-[320px] overflow-y-auto pr-1">
                    {scanLogs.map((log) => (
                      <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111C18] truncate">
                            {log.student ? log.student.fullName : `Kode: ${log.rawCode}`}
                          </p>
                          <p className="text-[11px] text-[#5C6660] mt-0.5">
                            {log.student
                              ? `NISN ${log.student.nisn} · Kelas ${log.student.className}`
                              : log.message}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`font-semibold ${
                              log.outcome === 'saved' || log.outcome === 'draft'
                                ? 'text-[#064E3B]'
                                : log.outcome === 'already_recorded'
                                ? 'text-sky-700'
                                : 'text-red-700'
                            }`}
                          >
                            {log.outcome === 'saved'
                              ? log.appliedStatus || 'Tersimpan'
                              : log.outcome === 'draft'
                              ? `${log.appliedStatus || 'Draf'}`
                              : log.outcome === 'already_recorded'
                              ? 'Sudah Ada'
                              : log.outcome === 'out_of_scope'
                              ? 'Beda Kelas'
                              : 'Tidak Dikenal'}
                          </span>
                          <p className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                            {log.scannedAt}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {onOpenTeachingJournal && selectedClassId && (
                  <div className="pt-2 border-t border-[#EFECE2] flex justify-end">
                    <button
                      type="button"
                      onClick={() => onOpenTeachingJournal(selectedClassId, selectedDate)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#064E3B] hover:underline cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Lanjut Isi Jurnal Mengajar Tanggal Ini</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {subMode === 'cards' && (
        <div className="space-y-5">
          {/* Card Generator Controls */}
          <div className="no-print bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-3">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Filter Kelas
                </label>
                <select
                  value={cardClassFilter}
                  onChange={(e) => setCardClassFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                >
                  <option value="semua">Semua Kelas ({activeStudents.length} Siswa)</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Cari Siswa / NISN
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#5C6660] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={cardSearch}
                    onChange={(e) => setCardSearch(e.target.value)}
                    placeholder="Nama atau NISN..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  />
                </div>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Standar Barcode
                </label>
                <select
                  value={barcodeFormat}
                  onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormatMode)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                >
                  <option value="CODE128">Code 128 (Disarankan)</option>
                  <option value="CODE39">Code 39</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Tampilan Cetak
                </label>
                <select
                  value={cardLayout}
                  onChange={(e) => setCardLayout(e.target.value as CardLayoutMode)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                >
                  <option value="card">Kartu Siswa</option>
                  <option value="sticker">Stiker Ringkas</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <button
                  type="button"
                  disabled={cardStudents.length === 0}
                  onClick={handlePrintBarcodes}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak ({cardStudents.length})</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-[#5C6660]">
              Setiap barcode di bawah ini dibuat langsung dari NISN siswa. Anda dapat mencetak kartu ini langsung ke kertas A4/stiker atau mengunduh file SVG per siswa.
            </p>
          </div>

          {/* Printable Grid */}
          <div className="print-barcode-sheet">
            <div className="hidden print:block mb-4 border-b border-slate-300 pb-2">
              <p className="text-sm font-bold text-slate-900">
                KARTU BARCODE ABSENSI NISN SISWA — {madrasahName || 'MADRASAH IBTIDAIYAH'}
              </p>
              <p className="text-xs text-slate-600">
                Total: {cardStudents.length} siswa · Standar {barcodeFormat}
              </p>
            </div>

            {cardStudents.length === 0 ? (
              <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-10 text-center text-sm text-[#5C6660]">
                Tidak ada siswa aktif yang sesuai filter.
              </div>
            ) : (
              <div
                className={`grid gap-3.5 ${
                  cardLayout === 'sticker'
                    ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-3'
                    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2'
                }`}
              >
                {cardStudents.map((stu) => (
                  <div
                    key={stu.id}
                    className="bg-white border border-[#D4CFC2] rounded-xl p-4 flex flex-col justify-between gap-2.5 break-inside-avoid"
                  >
                    {cardLayout === 'card' ? (
                      <div className="border-b border-[#EAE6DB] pb-2">
                        <p className="text-[11px] font-semibold text-[#064E3B] truncate">
                          {madrasahName || 'Madrasah Ibtidaiyah'} · Kartu Absensi
                        </p>
                        <p className="text-sm font-bold text-[#111C18] truncate mt-0.5">
                          {stu.fullName}
                        </p>
                        <p className="text-xs text-[#4A5550] font-mono tabular-nums">
                          Kelas {stu.className} · NISN {stu.nisn || '-'}
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-xs font-bold text-[#111C18] truncate">{stu.fullName}</p>
                        <p className="text-[11px] text-[#5C6660] font-mono tabular-nums">
                          Kelas {stu.className}
                        </p>
                      </div>
                    )}

                    <div className="py-1 bg-white rounded-lg flex items-center justify-center">
                      <NisnBarcodeSvg
                        svgId={`nisn-svg-${stu.id}`}
                        value={stu.nisn}
                        format={barcodeFormat}
                        height={cardLayout === 'sticker' ? 38 : 48}
                        barWidth={cardLayout === 'sticker' ? 1.45 : 1.75}
                        fontSize={12}
                      />
                    </div>

                    <div className="no-print flex items-center justify-between gap-2 pt-1 border-t border-[#EFECE2]">
                      <button
                        type="button"
                        disabled={!stu.nisn?.trim()}
                        onClick={() => handleDownloadSvgBarcode(stu)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:underline cursor-pointer disabled:opacity-40"
                      >
                        <Download className="w-3 h-3" />
                        <span>Unduh SVG</span>
                      </button>

                      {canEdit && stu.nisn?.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setSubMode('scan');
                            void handleDecodedBarcode(stu.nisn, 'manual');
                          }}
                          className="text-[11px] font-semibold text-[#4A5550] hover:text-[#064E3B] cursor-pointer"
                        >
                          Uji Scan
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
