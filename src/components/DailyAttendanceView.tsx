import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarCheck,
  CalendarOff,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  Printer,
  ScanBarcode,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import { todayIsoDate } from '../lib/validation';
import {
  deleteAttendanceRecord,
  recordAttendanceBatchWithNotifications,
} from '../services/schoolService';
import {
  AttendanceRecord,
  AttendanceStatus,
  SchoolClass,
  StudentRecord,
} from '../types/school';
import {
  isExternalNotifEnabled,
  isExternalSoundEnabled,
  markLocalAttendanceRecord,
  playNotificationChime,
  showExternalSystemNotification,
} from '../utils/externalNotifications';
import {
  detectIndonesiaHoliday,
  getMonthlyHolidaySummary,
} from '../utils/indonesiaHolidays';
import { BarcodeAttendancePanel } from './BarcodeAttendancePanel';
import { exportMonthlyAttendanceToExcel } from '../utils/attendanceExcel';

type AttendanceViewTab = 'daily' | 'barcode' | 'recap';

const ATTENDANCE_STATUSES: AttendanceStatus[] = ['Hadir', 'Izin', 'Sakit', 'Alpha'];

const STATUS_ACTIVE_CLASS: Record<AttendanceStatus, string> = {
  Hadir: 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]',
  Izin: 'bg-sky-700 text-white border-sky-700',
  Sakit: 'bg-amber-600 text-white border-amber-600',
  Alpha: 'bg-red-700 text-white border-red-700',
};

function shiftIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  if (!y || !m || !d) return todayIsoDate();
  const dt = new Date(y, m - 1, d + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatLongIndonesianDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '-';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function DailyAttendanceView({
  classes,
  students,
  attendance,
  madrasahName,
  canEdit,
  classTeacherUidsMap = {},
  initialTarget,
  onConsumeInitialTarget,
  onOpenTeachingJournal,
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  attendance: AttendanceRecord[];
  madrasahName?: string;
  canEdit: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
  initialTarget?: { classId?: string; date?: string; tab?: AttendanceViewTab } | null;
  onConsumeInitialTarget?: () => void;
  onOpenTeachingJournal?: (classId: string, date: string) => void;
}) {
  const { firebaseUser, profile } = useAuth();
  const [activeSubtab, setActiveSubtab] = useState<AttendanceViewTab>('daily');

  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIsoDate());
  const [allowHolidayOverride, setAllowHolidayOverride] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('semua');
  const [sendNotifications, setSendNotifications] = useState(true);

  const [recapMonth, setRecapMonth] = useState<string>(() => todayIsoDate().slice(0, 7));

  const [draftMap, setDraftMap] = useState<
    Record<string, { status: AttendanceStatus | null; notes: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const [clearingDay, setClearingDay] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const holidayInfo = useMemo(() => detectIndonesiaHoliday(selectedDate), [selectedDate]);
  const isHolidayLocked = holidayInfo.isHoliday && !allowHolidayOverride;
  const isEditableToday = canEdit && !isHolidayLocked;

  useEffect(() => {
    setAllowHolidayOverride(false);
  }, [selectedDate]);

  // Sync default class selection
  useEffect(() => {
    if (classes.length > 0 && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  // Apply external jump target (e.g. from Teaching Journal)
  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget.tab) setActiveSubtab(initialTarget.tab);
    if (initialTarget.classId && classes.some((c) => c.id === initialTarget.classId)) {
      setSelectedClassId(initialTarget.classId);
    }
    if (initialTarget.date && /^\d{4}-\d{2}-\d{2}$/.test(initialTarget.date)) {
      setSelectedDate(initialTarget.date);
      setRecapMonth(initialTarget.date.slice(0, 7));
    }
    onConsumeInitialTarget?.();
  }, [initialTarget, classes, onConsumeInitialTarget]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const classStudents = useMemo(() => {
    return students
      .filter((s) => s.classId === selectedClassId && (!s.status || s.status === 'Aktif'))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id-ID'));
  }, [students, selectedClassId]);

  // Existing attendance records indexed by studentId for the selected class & date
  const existingForDateByStudentId = useMemo(() => {
    const map: Record<string, AttendanceRecord> = {};
    for (const rec of attendance) {
      if (rec.classId === selectedClassId && rec.date === selectedDate) {
        map[rec.studentId] = rec;
      }
    }
    return map;
  }, [attendance, selectedClassId, selectedDate]);

  // Existing records indexed by Firestore document ID for safe batch update vs create
  const existingRecordsById = useMemo(() => {
    const map: Record<string, AttendanceRecord> = {};
    for (const rec of attendance) {
      if (rec.date === selectedDate && rec.classId === selectedClassId) {
        map[rec.id] = rec;
      }
    }
    return map;
  }, [attendance, selectedClassId, selectedDate]);

  // Reset / hydrate draft entries whenever selected class, date, or stored attendance changes
  // Students without an existing database record start with status: null (not pre-selected Hadir)
  useEffect(() => {
    const nextDraft: Record<string, { status: AttendanceStatus | null; notes: string }> = {};
    for (const stu of classStudents) {
      const existing = existingForDateByStudentId[stu.id];
      nextDraft[stu.id] = {
        status: existing ? existing.status : null,
        notes: existing ? existing.notes || '' : '',
      };
    }
    setDraftMap(nextDraft);
  }, [classStudents, existingForDateByStudentId]);

  const recordedCount = useMemo(
    () => classStudents.filter((stu) => Boolean(existingForDateByStudentId[stu.id])).length,
    [classStudents, existingForDateByStudentId]
  );

  const dailySummary = useMemo(() => {
    let hadir = 0;
    let izin = 0;
    let sakit = 0;
    let alpha = 0;
    let belumDipilih = 0;

    for (const stu of classStudents) {
      const status = draftMap[stu.id]?.status ?? null;
      if (status === 'Hadir') hadir += 1;
      else if (status === 'Izin') izin += 1;
      else if (status === 'Sakit') sakit += 1;
      else if (status === 'Alpha') alpha += 1;
      else belumDipilih += 1;
    }

    const total = classStudents.length;
    const selectedCount = total - belumDipilih;
    const rate = selectedCount > 0 ? Math.round((hadir / selectedCount) * 100) : 0;
    return { total, hadir, izin, sakit, alpha, belumDipilih, selectedCount, rate };
  }, [classStudents, draftMap]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classStudents.filter((stu) => {
      const entryStatus = draftMap[stu.id]?.status ?? null;
      const isRecorded = Boolean(existingForDateByStudentId[stu.id]);

      if (statusFilter === 'belum_dipilih' && entryStatus !== null) return false;
      if (statusFilter === 'belum_diisi' && isRecorded) return false;
      if (
        statusFilter !== 'semua' &&
        statusFilter !== 'belum_diisi' &&
        statusFilter !== 'belum_dipilih' &&
        entryStatus !== statusFilter
      ) {
        return false;
      }

      if (q) {
        return (
          stu.fullName.toLowerCase().includes(q) ||
          stu.nisn.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [classStudents, draftMap, existingForDateByStudentId, searchQuery, statusFilter]);

  const handleSetStudentStatus = (studentId: string, status: AttendanceStatus) => {
    if (!isEditableToday) return;
    setDraftMap((prev) => ({
      ...prev,
      [studentId]: {
        status,
        notes: prev[studentId]?.notes || '',
      },
    }));
  };

  const handleSetStudentNotes = (studentId: string, notes: string) => {
    if (!isEditableToday) return;
    setDraftMap((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status ?? null,
        notes,
      },
    }));
  };

  const handleMarkAllPresent = () => {
    if (!isEditableToday) return;
    setDraftMap((prev) => {
      const next = { ...prev };
      for (const stu of filteredStudents) {
        next[stu.id] = {
          status: 'Hadir',
          notes: '',
        };
      }
      return next;
    });
    setFeedback({
      type: 'success',
      text: `${filteredStudents.length} siswa pada daftar ditandai Hadir. Klik "Simpan Absensi Harian" untuk menyimpan ke database.`,
    });
  };

  const handleSaveBatch = async () => {
    if (!firebaseUser || !profile || !canEdit) return;
    if (isHolidayLocked) {
      setFeedback({
        type: 'error',
        text: `${holidayInfo.title}. Aktifkan opsi kegiatan khusus jika tetap ingin mengisi absensi pada hari libur.`,
      });
      return;
    }
    if (!activeClass) {
      setFeedback({ type: 'error', text: 'Pilih kelas terlebih dahulu.' });
      return;
    }
    if (classStudents.length === 0) {
      setFeedback({ type: 'error', text: 'Belum ada siswa aktif pada kelas ini.' });
      return;
    }

    const selectedEntries = classStudents
      .filter((stu) => {
        const status = draftMap[stu.id]?.status;
        return status !== null && status !== undefined;
      })
      .map((stu) => ({
        student: stu,
        status: draftMap[stu.id]!.status as AttendanceStatus,
        notes: draftMap[stu.id]?.notes || '',
      }));

    if (selectedEntries.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Belum ada siswa yang dipilih status kehadirannya. Pilih status per siswa atau klik "Tandai Semua Hadir".',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const mappedTeacherUids = classTeacherUidsMap[activeClass.id] || [];

      const cleanDateCompact = selectedDate.replace(/-/g, '');
      for (const entry of selectedEntries) {
        const attId = `att_${cleanDateCompact}_${entry.student.id.slice(0, 32)}`;
        markLocalAttendanceRecord(attId, entry.status);
      }

      await recordAttendanceBatchWithNotifications({
        entries: selectedEntries,
        date: selectedDate,
        teacherUid: firebaseUser.uid,
        teacherName: profile.displayName,
        teacherUids: Array.from(
          new Set([
            ...mappedTeacherUids,
            activeClass.homeroomTeacherUid,
            firebaseUser.uid,
          ].filter((u) => Boolean(u) && u !== 'unassigned'))
        ),
        existingRecordsById,
        sendNotifications,
      });

      const unselectedCount = classStudents.length - selectedEntries.length;
      setFeedback({
        type: 'success',
        text: `Absensi harian Kelas ${activeClass.name} tanggal ${formatLongIndonesianDate(
          selectedDate
        )} (${selectedEntries.length} siswa) berhasil disimpan.${
          unselectedCount > 0 ? ` ${unselectedCount} siswa belum dipilih sehingga tidak ikut disimpan.` : ''
        }`,
      });

      if (sendNotifications) {
        const hasAlert = selectedEntries.some(
          (e) => e.status === 'Alpha' || e.status === 'Sakit' || e.status === 'Izin'
        );
        const soundKind = hasAlert ? 'absensi_alert' : 'absensi';
        if (isExternalNotifEnabled()) {
          void showExternalSystemNotification({
            id: `att_save_${activeClass.id}_${selectedDate}`,
            title: `✅ Absensi Kelas ${activeClass.name} Tersimpan`,
            message: `${selectedEntries.length} siswa tercatat pada ${formatLongIndonesianDate(selectedDate)}.`,
            url: '/?tab=absensi',
            soundKind,
          });
        } else if (isExternalSoundEnabled()) {
          playNotificationChime(soundKind);
        }
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'Gagal menyimpan absensi harian. Periksa hak akses kelas Anda.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearDayRecords = async () => {
    if (!canEdit || recordedCount === 0) return;
    setClearingDay(true);
    setFeedback(null);
    try {
      const targetIds = Object.keys(existingRecordsById);
      for (const id of targetIds) {
        await deleteAttendanceRecord(id);
      }
      setFeedback({
        type: 'success',
        text: `${targetIds.length} catatan absensi Kelas ${activeClass?.name || ''} pada tanggal ${selectedDate} telah dihapus.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghapus catatan absensi pada tanggal tersebut.',
      });
    } finally {
      setClearingDay(false);
    }
  };

  // Monthly Recap Calculations with daily breakdown from day 1 to end of month
  const monthlyRecapRows = useMemo(() => {
    const [yStr, mStr] = recapMonth.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || (new Date().getMonth() + 1);
    const daysInMonth = new Date(year, month, 0).getDate();

    const classMonthlyRecords = attendance.filter(
      (a) => a.classId === selectedClassId && a.date.startsWith(recapMonth)
    );
    const uniqueDays = new Set(classMonthlyRecords.map((r) => r.date)).size;

    const attMap = new Map<string, string>();
    for (const rec of classMonthlyRecords) {
      const code =
        rec.status === 'Hadir'
          ? 'H'
          : rec.status === 'Izin'
          ? 'I'
          : rec.status === 'Sakit'
          ? 'S'
          : rec.status === 'Alpha'
          ? 'A'
          : '-';
      attMap.set(`${rec.studentId}_${rec.date}`, code);
    }

    const rows = classStudents.map((stu) => {
      const dailyCodes: Record<string, string> = {};
      let hadir = 0;
      let izin = 0;
      let sakit = 0;
      let alpha = 0;
      let recordedDays = 0;

      for (let day = 1; day <= daysInMonth; day++) {
        const dd = String(day).padStart(2, '0');
        const dateStr = `${recapMonth}-${dd}`;
        const code = attMap.get(`${stu.id}_${dateStr}`) || '-';
        dailyCodes[dd] = code;

        if (code === 'H') hadir++;
        else if (code === 'I') izin++;
        else if (code === 'S') sakit++;
        else if (code === 'A') alpha++;

        if (code !== '-') recordedDays++;
      }

      const pct = recordedDays > 0 ? Math.round((hadir / recordedDays) * 100) : 0;
      return {
        student: stu,
        dailyCodes,
        hadir,
        izin,
        sakit,
        alpha,
        total: recordedDays,
        pct,
      };
    });

    return { rows, uniqueDays, daysInMonth };
  }, [attendance, selectedClassId, recapMonth, classStudents]);

  const monthlyHolidaySummary = useMemo(
    () => getMonthlyHolidaySummary(recapMonth),
    [recapMonth]
  );

  const handleExportRecapExcel = () => {
    if (!activeClass) return;
    exportMonthlyAttendanceToExcel({
      students: classStudents,
      attendance,
      yearMonth: recapMonth,
      className: activeClass.name,
      madrasahName,
    });
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs inside Absensi */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EAE6DB] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubtab('daily')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeSubtab === 'daily'
                ? 'bg-[#064E3B] text-[#FAF8F2]'
                : 'bg-[#FCFBF8] text-[#4A5550] border border-[#DDD9CE] hover:bg-[#F5F3EC]'
            }`}
          >
            <CalendarCheck className="w-3.5 h-3.5" />
            <span>Absensi Harian Siswa</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubtab('barcode')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeSubtab === 'barcode'
                ? 'bg-[#064E3B] text-[#FAF8F2]'
                : 'bg-[#FCFBF8] text-[#4A5550] border border-[#DDD9CE] hover:bg-[#F5F3EC]'
            }`}
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            <span>Scan Barcode NISN</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubtab('recap')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeSubtab === 'recap'
                ? 'bg-[#064E3B] text-[#FAF8F2]'
                : 'bg-[#FCFBF8] text-[#4A5550] border border-[#DDD9CE] hover:bg-[#F5F3EC]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Rekapitulasi Bulanan</span>
          </button>
        </div>

        {onOpenTeachingJournal && (activeSubtab === 'daily' || activeSubtab === 'barcode') && activeClass && (
          <button
            type="button"
            onClick={() => onOpenTeachingJournal(activeClass.id, selectedDate)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#B8D5C6] bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold hover:bg-[#D5E7DD] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Isi Jurnal Mengajar Tanggal Ini</span>
          </button>
        )}
      </div>

      {activeSubtab === 'barcode' && (
        <BarcodeAttendancePanel
          classes={classes}
          students={students}
          attendance={attendance}
          selectedClassId={selectedClassId}
          onChangeSelectedClassId={(id) => {
            setSelectedClassId(id);
            setFeedback(null);
          }}
          selectedDate={selectedDate}
          onChangeSelectedDate={(dt) => {
            setSelectedDate(dt);
            setFeedback(null);
          }}
          sendNotifications={sendNotifications}
          onChangeSendNotifications={setSendNotifications}
          canEdit={canEdit}
          madrasahName={madrasahName}
          classTeacherUidsMap={classTeacherUidsMap}
          onScanDraftUpdate={(studentId, status, notes) => {
            setDraftMap((prev) => ({
              ...prev,
              [studentId]: { status, notes },
            }));
          }}
          onOpenDailyList={() => setActiveSubtab('daily')}
          onOpenTeachingJournal={onOpenTeachingJournal}
        />
      )}

      {activeSubtab === 'daily' && (
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#111C18]">
                Absensi Harian Siswa Madrasah
              </h1>
              <p className="text-sm text-[#4A5550] mt-1">
                Pilih status kehadiran siswa secara manual (belum terpilih otomatis) atau gunakan Scan Barcode NISN. Hari Minggu dan Libur Nasional dideteksi otomatis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setActiveSubtab('barcode')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#B8D5C6] bg-[#E4EFE9] text-xs font-semibold text-[#064E3B] hover:bg-[#D5E7DD] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ScanBarcode className="w-3.5 h-3.5" />
                  <span>Scan Barcode NISN</span>
                </button>
              )}
              {canEdit && classStudents.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={!isEditableToday}
                    onClick={handleMarkAllPresent}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-[#064E3B]" />
                    <span>Tandai Semua Hadir</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSaveBatch()}
                    disabled={saving || !isEditableToday || dailySummary.selectedCount === 0}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <CalendarCheck className="w-4 h-4" />
                    <span>
                      {saving
                        ? 'Menyimpan...'
                        : recordedCount > 0
                        ? `Perbarui Absensi (${dailySummary.selectedCount})`
                        : `Simpan Absensi (${dailySummary.selectedCount})`}
                    </span>
                  </button>
                </>
              )}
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
                  <span>Buka absensi (kegiatan khusus)</span>
                </label>
              )}
            </div>
          )}

          {feedback && (
            <div
              className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-[#E4EFE9] border-[#B8D5C6] text-[#064E3B]'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Filter & Date Selection Bar */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 items-end">
              <div className="xl:col-span-3">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Pilih Kelas / Rombel
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    setFeedback(null);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                >
                  {classes.length === 0 ? (
                    <option value="">Belum ada kelas</option>
                  ) : (
                    classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name} ({c.academicYear})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="xl:col-span-4">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Tanggal Absensi
                </label>
                <div className="flex items-center gap-1.5 min-w-0">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      setSelectedDate(e.target.value || todayIsoDate());
                      setFeedback(null);
                    }}
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayIsoDate())}
                    className="px-2.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(shiftIsoDate(selectedDate, -1))}
                    className="px-2.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    H-1
                  </button>
                </div>
              </div>

              <div className="xl:col-span-2">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Filter Status
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                >
                  <option value="semua">Semua Status</option>
                  <option value="belum_dipilih">Belum Dipilih ({dailySummary.belumDipilih})</option>
                  <option value="Hadir">Hadir</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpha">Alpha</option>
                  <option value="belum_diisi">Belum Tersimpan</option>
                </select>
              </div>

              <div className="xl:col-span-3">
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Cari Siswa (Nama / NISN)
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#5C6660] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama atau NISN siswa..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFECE2] text-xs text-[#4A5550]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-semibold text-[#111C18]">
                  {formatLongIndonesianDate(selectedDate)}
                </span>
                {holidayInfo.isHoliday && (
                  <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 font-semibold">
                    {holidayInfo.isNationalHoliday
                      ? `Libur Nasional: ${holidayInfo.nationalHolidayName}`
                      : 'Hari Minggu (Libur)'}
                  </span>
                )}
                <span>·</span>
                <span
                  className={`font-semibold ${
                    recordedCount > 0 ? 'text-[#064E3B]' : 'text-amber-800'
                  }`}
                >
                  {recordedCount > 0
                    ? `Tersimpan di database (${recordedCount}/${classStudents.length} siswa)`
                    : 'Belum ada rekaman tersimpan pada tanggal ini'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sendNotifications}
                    onChange={(e) => setSendNotifications(e.target.checked)}
                    className="rounded border-[#D4CFC2] text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <span>Kirim notifikasi perubahan ke Siswa &amp; Orang Tua</span>
                </label>

                {canEdit && recordedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearDayRecords()}
                    disabled={clearingDay}
                    className="inline-flex items-center gap-1 text-red-700 hover:text-red-900 font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{clearingDay ? 'Menghapus...' : 'Hapus Absensi Tanggal Ini'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 5-Card KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Siswa Aktif Kelas</span>
                <Users className="w-4 h-4 text-[#064E3B]" />
              </div>
              <p className="font-mono text-2xl font-bold text-[#111C18] tabular-nums mt-2">
                {dailySummary.total}
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">
                Kelas {activeClass?.name || '-'}
              </p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Hadir</span>
                <span className="font-mono text-xs font-bold text-[#064E3B] tabular-nums">
                  {dailySummary.rate}%
                </span>
              </div>
              <p className="font-mono text-2xl font-bold text-[#064E3B] tabular-nums mt-2">
                {dailySummary.hadir}
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">Dari {dailySummary.selectedCount} dipilih</p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Sakit &amp; Izin</span>
              </div>
              <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-2">
                {dailySummary.sakit + dailySummary.izin}
              </p>
              <p className="text-xs text-[#5C6660] font-mono tabular-nums mt-0.5">
                Sakit {dailySummary.sakit} · Izin {dailySummary.izin}
              </p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Alpha (Tanpa Ket.)</span>
              </div>
              <p className="font-mono text-2xl font-bold text-red-700 tabular-nums mt-2">
                {dailySummary.alpha}
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">Perlu perhatian wali kelas</p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5C6660]">Belum Dipilih</span>
              </div>
              <p className="font-mono text-2xl font-bold text-slate-700 tabular-nums mt-2">
                {dailySummary.belumDipilih}
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">Menunggu pilihan guru</p>
            </div>
          </div>

          {/* Attendance Roster Table */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC] text-xs font-semibold text-[#4A5550]">
                    <th className="py-3 px-4 w-12">No</th>
                    <th className="py-3 px-4">Nama Siswa &amp; NISN</th>
                    <th className="py-3 px-4">Status Kehadiran</th>
                    <th className="py-3 px-4 min-w-[220px]">Keterangan / Alasan</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Status Rekaman</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {classes.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-[#5C6660]">
                        Belum ada kelas terdaftar. Hubungi Admin Madrasah untuk menyiapkan rombongan belajar.
                      </td>
                    </tr>
                  ) : classStudents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-[#5C6660]">
                        Belum ada siswa aktif pada Kelas {activeClass?.name || '-'}.
                      </td>
                    </tr>
                  ) : filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-[#5C6660]">
                        Tidak ada siswa yang sesuai dengan filter pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((stu, idx) => {
                      const draft = draftMap[stu.id] || { status: null, notes: '' };
                      const savedRec = existingForDateByStudentId[stu.id];
                      const isDirty =
                        draft.status !== null &&
                        (!savedRec ||
                          savedRec.status !== draft.status ||
                          (savedRec.notes || '') !== draft.notes);

                      return (
                        <tr key={stu.id} className="hover:bg-[#F5F3EC]/50 transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-[#5C6660] tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#111C18]">{stu.fullName}</p>
                            <p className="text-xs font-mono text-[#5C6660] tabular-nums">
                              NISN {stu.nisn}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <div className="inline-flex flex-wrap items-center gap-1.5">
                              {ATTENDANCE_STATUSES.map((st) => {
                                const isSelected = draft.status === st;
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={!isEditableToday}
                                    onClick={() => handleSetStudentStatus(stu.id, st)}
                                    className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                      isSelected
                                        ? STATUS_ACTIVE_CLASS[st]
                                        : 'bg-white text-[#4A5550] border-[#D4CFC2] hover:bg-[#F5F3EC]'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <input
                              type="text"
                              maxLength={300}
                              disabled={!isEditableToday}
                              value={draft.notes}
                              onChange={(e) => handleSetStudentNotes(stu.id, e.target.value)}
                              placeholder={
                                draft.status === null
                                  ? 'Pilih status kehadiran dahulu...'
                                  : draft.status === 'Hadir'
                                  ? 'Catatan opsional...'
                                  : `Alasan ${draft.status.toLowerCase()} (opsional)...`
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B] disabled:bg-[#F5F3EC]"
                            />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap text-xs">
                            {savedRec ? (
                              <span
                                className={`font-medium ${
                                  isDirty ? 'text-amber-700' : 'text-[#064E3B]'
                                }`}
                              >
                                {isDirty ? 'Perubahan belum disimpan' : 'Tersimpan'}
                              </span>
                            ) : draft.status !== null ? (
                              <span className="font-medium text-amber-700">
                                Dipilih: {draft.status} (belum disimpan)
                              </span>
                            ) : (
                              <span className="text-[#6B7280]">Belum dipilih</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeSubtab === 'recap' && (
        <div className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#111C18]">
                Rekapitulasi Absensi Bulanan Siswa
              </h1>
              <p className="text-sm text-[#4A5550] mt-1">
                Akumulasi kehadiran harian siswa per rombongan belajar dan ekspor Excel resmi madrasah.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportRecapExcel}
                disabled={!activeClass || monthlyRecapRows.rows.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#064E3B]" />
                <span>Unduh Excel</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Rekap</span>
              </button>
            </div>
          </div>

          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Kelas / Rombel
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Periode Bulan
                </label>
                <input
                  type="month"
                  value={recapMonth}
                  onChange={(e) => setRecapMonth(e.target.value || todayIsoDate().slice(0, 7))}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono tabular-nums"
                />
              </div>

              <div className="text-xs text-[#4A5550] space-y-1 pb-1">
                <div>
                  Hari aktif terekam:{' '}
                  <span className="font-mono font-bold text-[#111C18] tabular-nums">
                    {monthlyRecapRows.uniqueDays} hari
                  </span>
                </div>
                <div>
                  Hari efektif kalender:{' '}
                  <span className="font-mono font-semibold text-[#064E3B] tabular-nums">
                    {monthlyHolidaySummary.effectiveSchoolDays} hari
                  </span>{' '}
                  ({monthlyHolidaySummary.sundays.length} Minggu, {monthlyHolidaySummary.nationalHolidays.length} Libur Nasional)
                </div>
              </div>
            </div>

            {monthlyHolidaySummary.nationalHolidays.length > 0 && (
              <div className="pt-2.5 border-t border-[#EFECE2] flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-amber-900">Hari Libur Nasional Bulan Ini:</span>
                {monthlyHolidaySummary.nationalHolidays.map((h) => (
                  <span
                    key={h.isoDate}
                    className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-medium"
                  >
                    <span className="font-mono tabular-nums">{h.isoDate}</span> ({h.dayName}) — {h.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC] text-xs font-semibold text-[#4A5550]">
                    <th className="py-3 px-3 w-12 sticky left-0 bg-[#F5F3EC] z-10">No</th>
                    <th className="py-3 px-3 sticky left-12 bg-[#F5F3EC] z-10">NISN</th>
                    <th className="py-3 px-4 sticky left-32 bg-[#F5F3EC] z-10 min-w-[180px]">Nama Siswa</th>
                    {Array.from({ length: monthlyRecapRows.daysInMonth }, (_, i) => i + 1).map((day) => {
                      const dd = String(day).padStart(2, '0');
                      return (
                        <th key={dd} className="py-3 px-2 text-center font-mono text-[11px] w-9">
                          {day}
                        </th>
                      );
                    })}
                    <th className="py-3 px-3 text-center">H</th>
                    <th className="py-3 px-3 text-center">I</th>
                    <th className="py-3 px-3 text-center">S</th>
                    <th className="py-3 px-3 text-center">A</th>
                    <th className="py-3 px-4 text-right">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {monthlyRecapRows.rows.length === 0 ? (
                    <tr>
                      <td colSpan={monthlyRecapRows.daysInMonth + 8} className="py-12 text-center text-[#5C6660]">
                        Belum ada siswa aktif untuk kelas ini.
                      </td>
                    </tr>
                  ) : (
                    monthlyRecapRows.rows.map((r, idx) => (
                      <tr key={r.student.id} className="hover:bg-[#F5F3EC]/50 transition-colors">
                        <td className="py-3 px-3 font-mono text-xs text-[#5C6660] sticky left-0 bg-[#FCFBF8] z-10 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-[#4A5550] sticky left-12 bg-[#FCFBF8] z-10 tabular-nums">
                          {r.student.nisn}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#111C18] sticky left-32 bg-[#FCFBF8] z-10 truncate max-w-[200px]">
                          {r.student.fullName}
                        </td>
                        {Array.from({ length: monthlyRecapRows.daysInMonth }, (_, i) => i + 1).map((day) => {
                          const dd = String(day).padStart(2, '0');
                          const code = r.dailyCodes[dd] || '-';
                          const colorClass =
                            code === 'H'
                              ? 'text-[#064E3B] font-bold bg-emerald-50/60'
                              : code === 'I'
                              ? 'text-sky-700 font-bold bg-sky-50/60'
                              : code === 'S'
                              ? 'text-amber-700 font-bold bg-amber-50/60'
                              : code === 'A'
                              ? 'text-red-700 font-bold bg-red-50/60'
                              : 'text-slate-300';
                          return (
                            <td key={dd} className={`py-3 px-2 text-center font-mono text-xs tabular-nums ${colorClass}`}>
                              {code}
                            </td>
                          );
                        })}
                        <td className="py-3 px-3 text-center font-mono font-bold text-[#064E3B] tabular-nums">
                          {r.hadir}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-sky-700 tabular-nums">
                          {r.izin}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-amber-700 tabular-nums">
                          {r.sakit}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-semibold text-red-700 tabular-nums">
                          {r.alpha}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#111C18] tabular-nums">
                          {r.total > 0 ? `${r.pct}%` : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
