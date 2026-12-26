import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import {
  createTeachingJournal,
  deleteTeachingJournal,
  updateTeachingJournal,
} from '../services/schoolService';
import {
  AttendanceRecord,
  ClassScheduleRecord,
  SchoolClass,
  SemesterType,
  StudentRecord,
  TeachingJournalRecord,
  TeachingJournalStatus,
} from '../types/school';
import { getIndonesianDayFromIsoDate } from './ClassScheduleView';

const DEFAULT_MI_SUBJECTS = [
  'Al-Qur\'an Hadis',
  'Akidah Akhlak',
  'Fikih',
  'Sejarah Kebudayaan Islam (SKI)',
  'Bahasa Arab',
  'Pendidikan Pancasila',
  'Bahasa Indonesia',
  'Matematika',
  'Ilmu Pengetahuan Alam & Sosial (IPAS)',
  'Seni Budaya & Prakarya',
  'PJOK',
  'Bahasa Inggris',
  'Tematik Terpadu',
];

const STATUS_BADGE_MAP: Record<TeachingJournalStatus, string> = {
  Terlaksana: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  'Perlu Tindak Lanjut': 'bg-amber-50 text-amber-900 border-amber-300',
  'Penugasan Mandiri': 'bg-sky-50 text-sky-900 border-sky-300',
};

function formatIndonesianDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '-';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function TeachingJournalView({
  classes,
  students,
  journals,
  schedules = [],
  attendance = [],
  madrasahName,
  isScopedTeacherAccount = false,
  classTeacherUidsMap = {},
  initialPrefill,
  onConsumePrefill,
  onOpenDailyAttendance,
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  journals: TeachingJournalRecord[];
  schedules?: ClassScheduleRecord[];
  attendance?: AttendanceRecord[];
  madrasahName?: string;
  isScopedTeacherAccount?: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
  initialPrefill?: { schedule?: ClassScheduleRecord; classId?: string; date?: string } | null;
  onConsumePrefill?: () => void;
  onOpenDailyAttendance?: (classId: string, date: string) => void;
}) {
  const { firebaseUser, profile } = useAuth();

  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('semua');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [detailJournal, setDetailJournal] = useState<TeachingJournalRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeachingJournalRecord | null>(null);
  const [editingJournal, setEditingJournal] = useState<TeachingJournalRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);

  // Form inputs
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formSemester, setFormSemester] = useState<SemesterType>('Ganjil 2026/2027');
  const [formClassId, setFormClassId] = useState('');
  const [formSubject, setFormSubject] = useState('');
  const [formLessonHours, setFormLessonHours] = useState('1-2');
  const [formTopic, setFormTopic] = useState('');
  const [formActivities, setFormActivities] = useState('');
  const [formMethod, setFormMethod] = useState('Ceramah interaktif, diskusi & latihan');
  const [formPresentCount, setFormPresentCount] = useState<number>(0);
  const [formAbsentCount, setFormAbsentCount] = useState<number>(0);
  const [formAbsentNotes, setFormAbsentNotes] = useState('');
  const [formReflection, setFormReflection] = useState('');
  const [formStatus, setFormStatus] = useState<TeachingJournalStatus>('Terlaksana');
  const [formScheduleId, setFormScheduleId] = useState('');

  const getActiveStudentCount = useCallback(
    (classId: string): number =>
      students.filter((s) => s.classId === classId && (!s.status || s.status === 'Aktif')).length,
    [students]
  );

  const computeAttendanceSync = useCallback(
    (classId: string, date: string) => {
      if (!classId || !date) {
        return {
          hasRecords: false,
          totalRecords: 0,
          present: 0,
          absent: 0,
          absentNotes: '',
        };
      }
      const dayRecords = attendance.filter((a) => a.classId === classId && a.date === date);
      if (dayRecords.length === 0) {
        return {
          hasRecords: false,
          totalRecords: 0,
          present: getActiveStudentCount(classId),
          absent: 0,
          absentNotes: '',
        };
      }
      const present = dayRecords.filter((r) => r.status === 'Hadir').length;
      const absentList = dayRecords.filter((r) => r.status !== 'Hadir');
      const absentNotes = absentList
        .map((r) => `${r.studentName} (${r.status}${r.notes ? `: ${r.notes}` : ''})`)
        .join(', ')
        .slice(0, 300);

      return {
        hasRecords: true,
        totalRecords: dayRecords.length,
        present,
        absent: absentList.length,
        absentNotes,
      };
    },
    [attendance, getActiveStudentCount]
  );

  const activeAttendanceSync = useMemo(
    () => computeAttendanceSync(formClassId, formDate),
    [computeAttendanceSync, formClassId, formDate]
  );

  const formWeekday = useMemo(() => getIndonesianDayFromIsoDate(formDate), [formDate]);

  const matchingDateSchedules = useMemo(() => {
    if (!formWeekday) return [];
    const allowedClassIds = new Set(classes.map((c) => c.id));
    return schedules
      .filter((s) => s.isActive && s.dayOfWeek === formWeekday && allowedClassIds.has(s.classId))
      .sort((a, b) => {
        const aFocus = a.classId === formClassId ? 0 : 1;
        const bFocus = b.classId === formClassId ? 0 : 1;
        if (aFocus !== bFocus) return aFocus - bFocus;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });
  }, [schedules, formWeekday, classes, formClassId]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_MI_SUBJECTS);
    for (const c of classes) {
      for (const s of c.subjects || []) {
        if (s.trim()) set.add(s.trim());
      }
    }
    for (const j of journals) {
      if (j.subject.trim()) set.add(j.subject.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [classes, journals]);

  const currentMonthPrefix = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const filteredJournals = useMemo(() => {
    return journals.filter((j) => {
      if (selectedClassId && j.classId !== selectedClassId) return false;
      if (selectedSubject !== 'semua' && j.subject !== selectedSubject) return false;
      if (selectedMonth && !j.date.startsWith(selectedMonth)) return false;
      if (selectedStatus !== 'semua' && j.status !== selectedStatus) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          j.topic.toLowerCase().includes(q) ||
          j.activities.toLowerCase().includes(q) ||
          j.subject.toLowerCase().includes(q) ||
          j.className.toLowerCase().includes(q) ||
          j.teacherName.toLowerCase().includes(q) ||
          j.reflection.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [journals, selectedClassId, selectedSubject, selectedMonth, selectedStatus, searchQuery]);

  const stats = useMemo(() => {
    const total = filteredJournals.length;
    const thisMonth = filteredJournals.filter((j) => j.date.startsWith(currentMonthPrefix)).length;
    const completed = filteredJournals.filter((j) => j.status === 'Terlaksana').length;
    const followUp = filteredJournals.filter((j) => j.status === 'Perlu Tindak Lanjut').length;
    return { total, thisMonth, completed, followUp };
  }, [filteredJournals, currentMonthPrefix]);

  const applyAttendanceSync = useCallback(
    (classId: string, date: string) => {
      const sync = computeAttendanceSync(classId, date);
      setFormPresentCount(sync.present);
      setFormAbsentCount(sync.absent);
      setFormAbsentNotes(sync.absentNotes);
    },
    [computeAttendanceSync]
  );

  const applyScheduleSlot = useCallback(
    (slot: ClassScheduleRecord, dateForSync: string) => {
      setFormClassId(slot.classId);
      setFormSubject(slot.subject);
      setFormLessonHours(slot.lessonHours);
      setFormSemester(slot.semester);
      setFormScheduleId(slot.id);
      applyAttendanceSync(slot.classId, dateForSync);
    },
    [applyAttendanceSync]
  );

  useEffect(() => {
    if (!initialPrefill) return;
    setErrorFeedback(null);
    setEditingJournal(null);

    const targetDate =
      initialPrefill.date && /^\d{4}-\d{2}-\d{2}$/.test(initialPrefill.date)
        ? initialPrefill.date
        : new Date().toISOString().slice(0, 10);

    setFormDate(targetDate);
    setFormTopic('');
    setFormActivities('');
    setFormMethod('Penjelasan materi, tanya jawab & tugas terstruktur');
    setFormReflection('');
    setFormStatus('Terlaksana');

    if (initialPrefill.schedule) {
      applyScheduleSlot(initialPrefill.schedule, targetDate);
    } else {
      const cid = initialPrefill.classId || selectedClassId || classes[0]?.id || '';
      const cls = classes.find((c) => c.id === cid);
      setFormClassId(cid);
      setFormSemester('Ganjil 2026/2027');
      setFormSubject(cls?.subjects?.[0] || DEFAULT_MI_SUBJECTS[0]);
      setFormLessonHours('1-2');
      setFormScheduleId('');
      applyAttendanceSync(cid, targetDate);
    }

    setModalOpen(true);
    onConsumePrefill?.();
  }, [initialPrefill, classes, selectedClassId, applyScheduleSlot, applyAttendanceSync, onConsumePrefill]);

  const openCreateModal = () => {
    setErrorFeedback(null);
    const todayStr = new Date().toISOString().slice(0, 10);
    const defaultClassId = selectedClassId || classes[0]?.id || '';
    const selectedClassObj = classes.find((c) => c.id === defaultClassId);

    setEditingJournal(null);
    setFormDate(todayStr);
    setFormSemester('Ganjil 2026/2027');
    setFormClassId(defaultClassId);
    setFormSubject(selectedClassObj?.subjects?.[0] || DEFAULT_MI_SUBJECTS[0]);
    setFormLessonHours('1-2');
    setFormTopic('');
    setFormActivities('');
    setFormMethod('Penjelasan materi, tanya jawab & tugas terstruktur');
    setFormReflection('');
    setFormStatus('Terlaksana');
    setFormScheduleId('');
    applyAttendanceSync(defaultClassId, todayStr);
    setModalOpen(true);
  };

  const openEditModal = (journal: TeachingJournalRecord) => {
    setErrorFeedback(null);
    setEditingJournal(journal);
    setFormDate(journal.date);
    setFormSemester(journal.semester);
    setFormClassId(journal.classId);
    setFormSubject(journal.subject);
    setFormLessonHours(journal.lessonHours);
    setFormTopic(journal.topic);
    setFormActivities(journal.activities);
    setFormMethod(journal.method || '');
    setFormPresentCount(journal.presentCount);
    setFormAbsentCount(journal.absentCount);
    setFormAbsentNotes(journal.absentNotes || '');
    setFormReflection(journal.reflection || '');
    setFormStatus(journal.status);
    setFormScheduleId(journal.scheduleId || '');
    setModalOpen(true);
  };

  const handleFormDateChange = (newDate: string) => {
    setFormDate(newDate);
    if (!editingJournal && formClassId && newDate) {
      applyAttendanceSync(formClassId, newDate);
    }
  };

  const handleFormClassChange = (newClassId: string) => {
    setFormClassId(newClassId);
    setFormScheduleId('');
    if (!editingJournal) {
      applyAttendanceSync(newClassId, formDate);
      const cls = classes.find((c) => c.id === newClassId);
      if (cls?.subjects && cls.subjects.length > 0 && !cls.subjects.includes(formSubject)) {
        setFormSubject(cls.subjects[0]);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;

    const targetClass = classes.find((c) => c.id === formClassId);
    if (!targetClass) {
      setErrorFeedback('Pilih kelas pembelajaran terlebih dahulu.');
      return;
    }
    if (formTopic.trim().length < 2) {
      setErrorFeedback('Materi pokok / topik pembelajaran wajib diisi (minimal 2 karakter).');
      return;
    }
    if (formActivities.trim().length < 2) {
      setErrorFeedback('Ringkasan kegiatan pembelajaran wajib diisi.');
      return;
    }

    setSubmitting(true);
    setErrorFeedback(null);
    setFeedback(null);

    const mappedTeacherUids = classTeacherUidsMap[targetClass.id] || [];
    const combinedTeacherUids = Array.from(
      new Set([
        ...(editingJournal?.teacherUids || []),
        ...mappedTeacherUids,
        targetClass.homeroomTeacherUid,
        firebaseUser.uid,
      ].filter((u) => Boolean(u) && u !== 'unassigned'))
    );

    try {
      if (editingJournal) {
        await updateTeachingJournal(editingJournal.id, {
          date: formDate,
          semester: formSemester,
          schoolClass: targetClass,
          subject: formSubject.trim(),
          lessonHours: formLessonHours.trim() || '1-2',
          topic: formTopic.trim(),
          activities: formActivities.trim(),
          method: formMethod.trim(),
          presentCount: formPresentCount,
          absentCount: formAbsentCount,
          absentNotes: formAbsentNotes.trim(),
          reflection: formReflection.trim(),
          status: formStatus,
          teacherUids: combinedTeacherUids,
          scheduleId: formScheduleId,
        });
        setFeedback('Entri jurnal mengajar berhasil diperbarui.');
      } else {
        await createTeachingJournal({
          date: formDate,
          semester: formSemester,
          schoolClass: targetClass,
          subject: formSubject.trim(),
          lessonHours: formLessonHours.trim() || '1-2',
          topic: formTopic.trim(),
          activities: formActivities.trim(),
          method: formMethod.trim(),
          presentCount: formPresentCount,
          absentCount: formAbsentCount,
          absentNotes: formAbsentNotes.trim(),
          reflection: formReflection.trim(),
          status: formStatus,
          teacherUid: firebaseUser.uid,
          teacherName: profile.displayName || 'Guru Madrasah',
          teacherUids: combinedTeacherUids,
          scheduleId: formScheduleId || undefined,
        });
        setFeedback('Entri jurnal mengajar baru berhasil disimpan.');
      }
      setModalOpen(false);
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Gagal menyimpan entri jurnal mengajar.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorFeedback(null);
    setFeedback(null);
    try {
      await deleteTeachingJournal(deleteTarget.id);
      setFeedback(`Jurnal tanggal ${deleteTarget.date} (${deleteTarget.subject}) berhasil dihapus.`);
      setDeleteTarget(null);
    } catch (err) {
      setErrorFeedback(
        err instanceof Error ? err.message : 'Gagal menghapus entri jurnal mengajar.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const rows = filteredJournals.map((j, idx) => [
      idx + 1,
      j.date,
      j.semester,
      j.className,
      j.subject,
      j.lessonHours,
      j.topic,
      j.activities,
      j.method || '-',
      j.presentCount,
      j.absentCount,
      j.absentNotes || '-',
      j.reflection || '-',
      j.status,
      j.teacherName,
    ]);

    const ws = XLSX.utils.aoa_to_sheet([
      [`JURNAL MENGAJAR HARIAN GURU — ${madrasahName || 'MADRASAH IBTIDAIYAH'}`],
      [`Tanggal Ekspor: ${new Date().toLocaleDateString('id-ID')} | Total Entri: ${rows.length}`],
      [],
      [
        'No',
        'Tanggal',
        'Semester',
        'Kelas',
        'Mata Pelajaran',
        'Jam Ke',
        'Materi Pokok / KD',
        'Kegiatan Pembelajaran',
        'Metode / Media',
        'Siswa Hadir',
        'Tidak Hadir',
        'Keterangan Ketidakhadiran',
        'Refleksi / Tindak Lanjut',
        'Status',
        'Guru Pengajar',
      ],
      ...rows,
    ]);

    ws['!cols'] = [
      { wch: 5 },
      { wch: 13 },
      { wch: 18 },
      { wch: 12 },
      { wch: 26 },
      { wch: 10 },
      { wch: 32 },
      { wch: 44 },
      { wch: 26 },
      { wch: 11 },
      { wch: 11 },
      { wch: 28 },
      { wch: 34 },
      { wch: 20 },
      { wch: 24 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Jurnal Mengajar');
    XLSX.writeFile(wb, `Jurnal_Mengajar_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#F3D88B]">
            <BookOpen className="w-4 h-4" />
            <span>Administrasi Pembelajaran Guru</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-1">
            Jurnal Mengajar Harian
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1">
            {isScopedTeacherAccount
              ? 'Catat agenda materi pembelajaran, metode, kehadiran siswa, dan refleksi khusus kelas yang Anda ampu.'
              : 'Rekapitulasi dan pengelolaan jurnal mengajar harian guru lintas kelas di madrasah.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredJournals.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-xs font-semibold hover:bg-[#104A39] transition-colors cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#F3D88B]" />
            <span>Ekspor Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={filteredJournals.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-xs font-semibold hover:bg-[#104A39] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-4 h-4 text-[#F3D88B]" />
            <span>Cetak Rekap</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={classes.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-xs sm:text-sm font-bold hover:bg-[#DFB763] transition-colors shadow-xs cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Jurnal</span>
          </button>
        </div>
      </div>

      {/* Print-only Header */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <h1 className="font-display text-lg font-bold text-slate-900">
          JURNAL MENGAJAR HARIAN GURU — {madrasahName || 'MADRASAH IBTIDAIYAH'}
        </h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Dicetak oleh: {profile?.displayName || '-'} · Tanggal: {new Date().toLocaleDateString('id-ID')}
        </p>
      </div>

      {classes.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs sm:text-sm text-amber-900 print:hidden">
          Belum ada rombongan belajar / kelas yang tersedia pada akun Anda. Hubungi Administrator Madrasah untuk penugasan kelas agar dapat mengisi jurnal mengajar.
        </div>
      )}

      {feedback && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3 print:hidden">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-700 hover:text-emerald-950 font-semibold cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorFeedback && !modalOpen && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-3 print:hidden">
          <span>{errorFeedback}</span>
          <button
            type="button"
            onClick={() => setErrorFeedback(null)}
            className="text-red-700 hover:text-red-950 font-semibold cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 print:hidden">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Pertemuan</span>
            <BookOpen className="w-4 h-4 text-[#064E3B]" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2">
            {stats.total}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Sesuai filter aktif</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Bulan Berjalan</span>
            <Calendar className="w-4 h-4 text-teal-700" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2">
            {stats.thisMonth}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Entri bulan {currentMonthPrefix}</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Terlaksana</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#064E3B] tabular-nums mt-2">
            {stats.completed}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Sesuai RPP / Modul Ajar</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Tindak Lanjut</span>
            <ClipboardCheck className="w-4 h-4 text-amber-700" />
          </div>
          <p className="font-mono text-2xl font-bold text-amber-800 tabular-nums mt-2">
            {stats.followUp}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Perlu pengayaan / remedial</p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 print:hidden">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-3">
          <Filter className="w-3.5 h-3.5 text-[#064E3B]" />
          <span>Filter &amp; Pencarian Jurnal</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari materi, mapel, guru..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
            />
          </div>

          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
          >
            <option value="">Semua Kelas</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>

          <select
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
          >
            <option value="semua">Semua Mata Pelajaran</option>
            {subjectOptions.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Filter Bulan"
            className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
          />

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
          >
            <option value="semua">Semua Status</option>
            <option value="Terlaksana">Terlaksana</option>
            <option value="Perlu Tindak Lanjut">Perlu Tindak Lanjut</option>
            <option value="Penugasan Mandiri">Penugasan Mandiri</option>
          </select>
        </div>
      </div>

      {/* Table Section */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
        {filteredJournals.length === 0 ? (
          <div className="p-10 text-center">
            <div className="w-12 h-12 rounded-xl bg-[#EAE6DB] text-[#064E3B] flex items-center justify-center mx-auto">
              <BookOpen className="w-6 h-6" />
            </div>
            <h2 className="font-display text-base font-bold text-slate-900 mt-3">
              Belum Ada Catatan Jurnal Mengajar
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md mx-auto">
              Mulai dokumentasikan materi pembelajaran, metode, kehadiran siswa, dan catatan refleksi harian Anda.
            </p>
            {classes.length > 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Jurnal Pertama</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F3EC] border-b border-[#EAE6DB] text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-3 px-4">Tanggal &amp; Jam</th>
                  <th className="py-3 px-4">Kelas &amp; Mapel</th>
                  <th className="py-3 px-4">Materi &amp; Kegiatan</th>
                  <th className="py-3 px-4">Kehadiran</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right print:hidden">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6DB] text-xs">
                {filteredJournals.map((j) => (
                  <tr key={j.id} className="hover:bg-[#FAF8F2] transition-colors align-top">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatIndonesianDate(j.date)}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1">
                        <Clock className="w-3 h-3" />
                        <span className="tabular-nums">Jam ke-{j.lessonHours}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{j.semester}</p>
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#064E3B] font-semibold text-[11px]">
                        {j.className}
                      </span>
                      <p className="font-semibold text-slate-900 mt-1">{j.subject}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{j.teacherName}</p>
                    </td>

                    <td className="py-3.5 px-4 max-w-md">
                      <p className="font-semibold text-slate-900">{j.topic}</p>
                      <p className="text-slate-600 mt-1 line-clamp-2">{j.activities}</p>
                      {j.method && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          Metode: {j.method}
                        </p>
                      )}
                      {j.reflection && (
                        <p className="text-[11px] text-amber-800 mt-1 line-clamp-1">
                          Refleksi: {j.reflection}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-mono tabular-nums text-slate-800">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{j.presentCount} Hadir</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono tabular-nums text-slate-500 mt-1">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        <span>{j.absentCount} Tidak Hadir</span>
                      </div>
                      {j.absentNotes && (
                        <p className="text-[11px] text-slate-500 mt-1 max-w-[160px] truncate" title={j.absentNotes}>
                          {j.absentNotes}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-1 rounded-md border text-[11px] font-semibold ${
                          STATUS_BADGE_MAP[j.status] || 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {j.status}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap print:hidden">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailJournal(j)}
                          title="Lihat Detail"
                          className="p-1.5 rounded-lg border border-[#DDD9CE] bg-white text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(j)}
                          title="Edit Jurnal"
                          className="p-1.5 rounded-lg border border-[#DDD9CE] bg-white text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(j)}
                          title="Hapus Jurnal"
                          className="p-1.5 rounded-lg border border-[#DDD9CE] bg-white text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C] shrink-0">
              <div className="flex items-center gap-2.5">
                <BookOpen className="w-5 h-5 text-[#F3D88B]" />
                <h2 className="font-display text-base font-bold">
                  {editingJournal ? 'Edit Entri Jurnal Mengajar' : 'Tambah Jurnal Mengajar Harian'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {errorFeedback && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {errorFeedback}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Mengajar
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => handleFormDateChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Semester
                  </label>
                  <select
                    value={formSemester}
                    onChange={(e) => setFormSemester(e.target.value as SemesterType)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="Ganjil 2026/2027">Ganjil 2026/2027</option>
                    <option value="Genap 2026/2027">Genap 2026/2027</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jam Pelajaran Ke
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={formLessonHours}
                    onChange={(e) => setFormLessonHours(e.target.value)}
                    placeholder="Contoh: 1-2"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                </div>
              </div>

              {matchingDateSchedules.length > 0 && (
                <div className="bg-[#E4EFE9]/70 border border-[#B8D5C6] rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#064E3B]">
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>Pilih Cepat dari Jadwal Hari {formWeekday}</span>
                    </span>
                    <span className="text-[11px] text-[#4A5550]">
                      Mengisi kelas, mapel, jam &amp; absensi otomatis
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {matchingDateSchedules.map((slot) => {
                      const activeSlot = formScheduleId === slot.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          onClick={() => applyScheduleSlot(slot, formDate)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                            activeSlot
                              ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                              : 'bg-white text-[#111C18] border-[#B8D5C6] hover:bg-[#D5E7DD]'
                          }`}
                        >
                          {slot.startTime} · Kelas {slot.className} · {slot.subject}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelas
                  </label>
                  <select
                    required
                    value={formClassId}
                    onChange={(e) => handleFormClassChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="" disabled>
                      Pilih Kelas
                    </option>
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} (Tahun {cls.academicYear})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mata Pelajaran
                  </label>
                  <input
                    type="text"
                    list="jurnal-subject-suggestions"
                    required
                    maxLength={80}
                    value={formSubject}
                    onChange={(e) => setFormSubject(e.target.value)}
                    placeholder="Pilih atau ketik mata pelajaran..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                  <datalist id="jurnal-subject-suggestions">
                    {subjectOptions.map((sub) => (
                      <option key={sub} value={sub} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Materi Pokok / Tujuan Pembelajaran
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={formTopic}
                  onChange={(e) => setFormTopic(e.target.value)}
                  placeholder="Contoh: Operasi Hitung Pecahan Campuran"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ringkasan Kegiatan Pembelajaran
                </label>
                <textarea
                  required
                  rows={3}
                  maxLength={1200}
                  value={formActivities}
                  onChange={(e) => setFormActivities(e.target.value)}
                  placeholder="Jelaskan langkah kegiatan inti pembelajaran, latihan, atau penugasan yang diberikan di kelas..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Metode / Media Pembelajaran
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={formMethod}
                    onChange={(e) => setFormMethod(e.target.value)}
                    placeholder="Contoh: Diskusi kelompok, LKPD, papan tulis"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Pelaksanaan
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as TeachingJournalStatus)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                  >
                    <option value="Terlaksana">Terlaksana</option>
                    <option value="Perlu Tindak Lanjut">Perlu Tindak Lanjut</option>
                    <option value="Penugasan Mandiri">Penugasan Mandiri</option>
                  </select>
                </div>
              </div>

              <div className="bg-[#F5F3EC] p-3.5 rounded-xl border border-[#EAE6DB] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-semibold ${
                      activeAttendanceSync.hasRecords ? 'text-[#064E3B]' : 'text-amber-800'
                    }`}
                  >
                    {activeAttendanceSync.hasRecords
                      ? `Tersinkron dengan Pantau Absensi (${activeAttendanceSync.present} Hadir · ${activeAttendanceSync.absent} Tidak Hadir)`
                      : 'Belum ada catatan Pantau Absensi untuk kelas & tanggal ini'}
                  </span>

                  <div className="flex items-center gap-2">
                    {activeAttendanceSync.hasRecords && (
                      <button
                        type="button"
                        onClick={() => applyAttendanceSync(formClassId, formDate)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#B8D5C6] bg-white text-[11px] font-semibold text-[#064E3B] hover:bg-[#E4EFE9] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Sinkron Ulang Absensi</span>
                      </button>
                    )}

                    {onOpenDailyAttendance && formClassId && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalOpen(false);
                          onOpenDailyAttendance(formClassId, formDate);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-white text-[11px] font-semibold text-[#111C18] hover:bg-[#FAF8F2] cursor-pointer"
                      >
                        <span>
                          {activeAttendanceSync.hasRecords ? 'Lihat Pantau Absensi' : 'Buka Link Pantau Absensi'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Siswa Hadir
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={formPresentCount}
                      onChange={(e) => setFormPresentCount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Tidak Hadir
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={formAbsentCount}
                      onChange={(e) => setFormAbsentCount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums text-slate-900"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Catatan Ketidakhadiran (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={formAbsentNotes}
                      onChange={(e) => setFormAbsentNotes(e.target.value)}
                      placeholder="Misal: Ahmad (Sakit), Siti (Izin)"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Refleksi / Tindak Lanjut Pertemuan Berikutnya (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={formReflection}
                  onChange={(e) => setFormReflection(e.target.value)}
                  placeholder="Catatan evaluasi pemahaman siswa atau rencana remedial/pengayaan..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingJournal
                    ? 'Simpan Perubahan'
                    : 'Simpan Jurnal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail View Modal */}
      {detailJournal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailJournal(null)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C]">
              <div>
                <p className="text-[11px] font-semibold text-[#F3D88B]">
                  {detailJournal.className} · {detailJournal.subject}
                </p>
                <h2 className="font-display text-base font-bold mt-0.5">
                  Detail Jurnal Mengajar
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailJournal(null)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-[#F5F3EC] p-3.5 rounded-xl border border-[#EAE6DB]">
                <div>
                  <span className="text-slate-500">Tanggal / Jam</span>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {formatIndonesianDate(detailJournal.date)} (Jam {detailJournal.lessonHours})
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Guru Pengajar</span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {detailJournal.teacherName}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Kehadiran Kelas</span>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {detailJournal.presentCount} Hadir · {detailJournal.absentCount} Tidak Hadir
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Status</span>
                  <p className="mt-0.5">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                        STATUS_BADGE_MAP[detailJournal.status] || ''
                      }`}
                    >
                      {detailJournal.status}
                    </span>
                  </p>
                </div>
              </div>

              <div>
                <p className="font-semibold text-slate-700">Materi Pokok / Tujuan Pembelajaran</p>
                <p className="text-slate-900 mt-1 text-sm font-semibold">{detailJournal.topic}</p>
              </div>

              <div>
                <p className="font-semibold text-slate-700">Kegiatan Pembelajaran</p>
                <p className="text-slate-700 mt-1 whitespace-pre-line leading-relaxed">
                  {detailJournal.activities}
                </p>
              </div>

              {detailJournal.method && (
                <div>
                  <p className="font-semibold text-slate-700">Metode &amp; Media</p>
                  <p className="text-slate-700 mt-1">{detailJournal.method}</p>
                </div>
              )}

              {detailJournal.absentNotes && (
                <div>
                  <p className="font-semibold text-slate-700">Keterangan Ketidakhadiran</p>
                  <p className="text-slate-700 mt-1">{detailJournal.absentNotes}</p>
                </div>
              )}

              {detailJournal.reflection && (
                <div>
                  <p className="font-semibold text-slate-700">Refleksi &amp; Tindak Lanjut</p>
                  <p className="text-slate-700 mt-1 whitespace-pre-line">{detailJournal.reflection}</p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => {
                    const j = detailJournal;
                    setDetailJournal(null);
                    openEditModal(j);
                  }}
                  className="px-4 py-2 rounded-lg border border-[#064E3B] text-[#064E3B] font-semibold hover:bg-emerald-50 cursor-pointer"
                >
                  Edit Entri
                </button>
                <button
                  type="button"
                  onClick={() => setDetailJournal(null)}
                  className="px-4 py-2 rounded-lg bg-[#064E3B] text-white font-semibold hover:bg-[#04392B] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-base font-bold text-slate-900">
              Hapus Entri Jurnal Mengajar?
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Anda akan menghapus jurnal kelas <strong>{deleteTarget.className}</strong> mata pelajaran{' '}
              <strong>{deleteTarget.subject}</strong> tanggal{' '}
              <span className="font-mono">{deleteTarget.date}</span>. Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Jurnal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
