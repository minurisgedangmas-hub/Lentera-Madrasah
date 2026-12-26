import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  Filter,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import { todayIsoDate } from '../lib/validation';
import {
  batchCreateClassSchedules,
  createClassSchedule,
  deleteClassSchedule,
  updateClassSchedule,
} from '../services/schoolService';
import {
  ClassScheduleRecord,
  ScheduleDay,
  SchoolClass,
  SemesterType,
  TeacherRecord,
  TeachingJournalRecord,
} from '../types/school';

export const SCHEDULE_DAYS: ScheduleDay[] = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

const CORE_MI_SUBJECTS = [
  "Al-Qur'an Hadis",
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

export function getIndonesianDayFromIsoDate(isoDate: string): ScheduleDay | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dayIdx = dt.getDay(); // 0 = Minggu, 1 = Senin, ... 6 = Sabtu
  const map: Record<number, ScheduleDay | undefined> = {
    1: 'Senin',
    2: 'Selasa',
    3: 'Rabu',
    4: 'Kamis',
    5: 'Jumat',
    6: 'Sabtu',
  };
  return map[dayIdx] || null;
}

export function ClassScheduleView({
  classes,
  schedules,
  teachers = [],
  journals = [],
  madrasahName,
  readOnly = false,
  lockedClassId,
  isAdmin = false,
  isScopedTeacherAccount = false,
  classTeacherUidsMap = {},
  onOpenJournalFromSchedule,
}: {
  classes: SchoolClass[];
  schedules: ClassScheduleRecord[];
  teachers?: TeacherRecord[];
  journals?: TeachingJournalRecord[];
  madrasahName?: string;
  readOnly?: boolean;
  lockedClassId?: string;
  isAdmin?: boolean;
  isScopedTeacherAccount?: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
  onOpenJournalFromSchedule?: (schedule: ClassScheduleRecord, date: string) => void;
}) {
  const { firebaseUser, profile } = useAuth();
  const todayDate = useMemo(() => todayIsoDate(), []);
  const todayDay = useMemo(() => getIndonesianDayFromIsoDate(todayDate), [todayDate]);

  const [selectedClassId, setSelectedClassId] = useState<string>(lockedClassId || 'semua');
  const [selectedDay, setSelectedDay] = useState<string>('semua');
  const [selectedSemester, setSelectedSemester] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ClassScheduleRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClassScheduleRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [seedingSchedule, setSeedingSchedule] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Modal Form State
  const [formClassId, setFormClassId] = useState('');
  const [formDay, setFormDay] = useState<ScheduleDay>('Senin');
  const [formLessonHours, setFormLessonHours] = useState('1-2');
  const [formStartTime, setFormStartTime] = useState('07:00');
  const [formEndTime, setFormEndTime] = useState('08:10');
  const [formSubject, setFormSubject] = useState(CORE_MI_SUBJECTS[0]);
  const [formTeacherName, setFormTeacherName] = useState('');
  const [formTeacherUid, setFormTeacherUid] = useState('');
  const [formRoom, setFormRoom] = useState('');
  const [formSemester, setFormSemester] = useState<SemesterType>('Ganjil 2026/2027');
  const [formIsActive, setFormIsActive] = useState(true);

  useEffect(() => {
    if (lockedClassId) {
      setSelectedClassId(lockedClassId);
    }
  }, [lockedClassId]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>(CORE_MI_SUBJECTS);
    for (const c of classes) {
      for (const s of c.subjects || []) {
        if (s.trim()) set.add(s.trim());
      }
    }
    for (const sch of schedules) {
      if (sch.subject.trim()) set.add(sch.subject.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [classes, schedules]);

  const activeTeachers = useMemo(
    () =>
      teachers
        .filter((t) => t.isActive)
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id-ID')),
    [teachers]
  );

  const visibleSchedules = useMemo(() => {
    const allowedClassIds = new Set(classes.map((c) => c.id));
    return schedules.filter((sch) => {
      if (lockedClassId && sch.classId !== lockedClassId) return false;
      if (!lockedClassId && isScopedTeacherAccount && !allowedClassIds.has(sch.classId)) {
        return false;
      }
      if (readOnly && !sch.isActive) return false;
      if (selectedClassId !== 'semua' && sch.classId !== selectedClassId) return false;
      if (selectedDay !== 'semua' && sch.dayOfWeek !== selectedDay) return false;
      if (selectedSemester !== 'semua' && sch.semester !== selectedSemester) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          sch.subject.toLowerCase().includes(q) ||
          sch.teacherName.toLowerCase().includes(q) ||
          sch.className.toLowerCase().includes(q) ||
          sch.room.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    schedules,
    classes,
    lockedClassId,
    isScopedTeacherAccount,
    readOnly,
    selectedClassId,
    selectedDay,
    selectedSemester,
    searchQuery,
  ]);

  // Today's active slots + cross-reference with Teaching Journals on today's date
  const todayScheduleStatuses = useMemo(() => {
    if (!todayDay) return [];
    const allowedClassIds = new Set(classes.map((c) => c.id));
    const todaysSlots = schedules.filter((s) => {
      if (!s.isActive || s.dayOfWeek !== todayDay) return false;
      if (lockedClassId && s.classId !== lockedClassId) return false;
      if (!lockedClassId && isScopedTeacherAccount && !allowedClassIds.has(s.classId)) return false;
      if (selectedClassId !== 'semua' && s.classId !== selectedClassId) return false;
      return true;
    });

    const todaysJournals = journals.filter((j) => j.date === todayDate);

    return todaysSlots.map((slot) => {
      const matchedJournal = todaysJournals.find(
        (j) =>
          (j.scheduleId && j.scheduleId === slot.id) ||
          (j.classId === slot.classId &&
            j.subject.trim().toLowerCase() === slot.subject.trim().toLowerCase())
      );
      return { slot, matchedJournal };
    });
  }, [
    todayDay,
    todayDate,
    schedules,
    journals,
    classes,
    lockedClassId,
    isScopedTeacherAccount,
    selectedClassId,
  ]);

  const schedulesByDay = useMemo(() => {
    const daysToShow =
      selectedDay === 'semua' ? SCHEDULE_DAYS : SCHEDULE_DAYS.filter((d) => d === selectedDay);
    return daysToShow
      .map((day) => ({
        day,
        items: visibleSchedules
          .filter((s) => s.dayOfWeek === day)
          .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || '')),
      }))
      .filter((grp) => grp.items.length > 0 || selectedDay !== 'semua');
  }, [visibleSchedules, selectedDay]);

  const canModifySchedule = (sch: ClassScheduleRecord): boolean => {
    if (readOnly) return false;
    if (isAdmin) return true;
    const uid = firebaseUser?.uid || '';
    if (!uid) return false;
    return (
      sch.createdBy === uid ||
      sch.teacherUid === uid ||
      (sch.teacherUids || []).includes(uid) ||
      classes.some((c) => c.id === sch.classId)
    );
  };

  const openCreateModal = (presetDay?: ScheduleDay) => {
    setFeedback(null);
    const defaultClass =
      (selectedClassId !== 'semua' ? classes.find((c) => c.id === selectedClassId) : null) ||
      classes[0] ||
      null;
    setEditingSchedule(null);
    setFormClassId(defaultClass?.id || '');
    setFormDay(presetDay || todayDay || 'Senin');
    setFormLessonHours('1-2');
    setFormStartTime('07:00');
    setFormEndTime('08:10');
    setFormSubject(defaultClass?.subjects?.[0] || CORE_MI_SUBJECTS[0]);
    setFormTeacherName(
      defaultClass?.homeroomTeacherName || profile?.displayName || ''
    );
    setFormTeacherUid(
      defaultClass?.homeroomTeacherUid && defaultClass.homeroomTeacherUid !== 'unassigned'
        ? defaultClass.homeroomTeacherUid
        : firebaseUser?.uid || 'unassigned'
    );
    setFormRoom(defaultClass ? `Ruang ${defaultClass.name}` : '');
    setFormSemester('Ganjil 2026/2027');
    setFormIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (sch: ClassScheduleRecord) => {
    setFeedback(null);
    setEditingSchedule(sch);
    setFormClassId(sch.classId);
    setFormDay(sch.dayOfWeek);
    setFormLessonHours(sch.lessonHours);
    setFormStartTime(sch.startTime);
    setFormEndTime(sch.endTime);
    setFormSubject(sch.subject);
    setFormTeacherName(sch.teacherName);
    setFormTeacherUid(sch.teacherUid);
    setFormRoom(sch.room || '');
    setFormSemester(sch.semester);
    setFormIsActive(sch.isActive);
    setModalOpen(true);
  };

  const handleTeacherPick = (name: string) => {
    setFormTeacherName(name);
    const matched = activeTeachers.find(
      (t) => t.fullName.trim().toLowerCase() === name.trim().toLowerCase()
    );
    if (matched?.teacherUid) {
      setFormTeacherUid(matched.teacherUid);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile || readOnly) return;

    const targetClass = classes.find((c) => c.id === formClassId);
    if (!targetClass) {
      setFeedback({ type: 'error', text: 'Pilih kelas terlebih dahulu.' });
      return;
    }
    if (formSubject.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Nama mata pelajaran wajib diisi.' });
      return;
    }
    if (!formTeacherName.trim()) {
      setFeedback({ type: 'error', text: 'Nama guru pengampu wajib diisi.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    const mappedTeacherUids = classTeacherUidsMap[targetClass.id] || [];
    const combinedTeacherUids = Array.from(
      new Set(
        [
          ...(editingSchedule?.teacherUids || []),
          ...mappedTeacherUids,
          targetClass.homeroomTeacherUid,
          formTeacherUid,
          firebaseUser.uid,
        ].filter((u) => Boolean(u) && u !== 'unassigned')
      )
    );

    try {
      if (editingSchedule) {
        await updateClassSchedule(editingSchedule.id, {
          schoolClass: targetClass,
          dayOfWeek: formDay,
          lessonHours: formLessonHours.trim() || '1-2',
          startTime: formStartTime,
          endTime: formEndTime,
          subject: formSubject.trim(),
          teacherUid: formTeacherUid || targetClass.homeroomTeacherUid || firebaseUser.uid,
          teacherName: formTeacherName.trim(),
          teacherUids: combinedTeacherUids,
          room: formRoom.trim() || `Ruang ${targetClass.name}`,
          academicYear: targetClass.academicYear || '2026/2027',
          semester: formSemester,
          isActive: formIsActive,
        });
        setFeedback({
          type: 'success',
          text: `Jadwal ${formDay} · ${formSubject.trim()} (Kelas ${targetClass.name}) berhasil diperbarui.`,
        });
      } else {
        await createClassSchedule({
          schoolClass: targetClass,
          dayOfWeek: formDay,
          lessonHours: formLessonHours.trim() || '1-2',
          startTime: formStartTime,
          endTime: formEndTime,
          subject: formSubject.trim(),
          teacherUid: formTeacherUid || targetClass.homeroomTeacherUid || firebaseUser.uid,
          teacherName: formTeacherName.trim(),
          teacherUids: combinedTeacherUids,
          room: formRoom.trim() || `Ruang ${targetClass.name}`,
          academicYear: targetClass.academicYear || '2026/2027',
          semester: formSemester,
          isActive: formIsActive,
          createdBy: firebaseUser.uid,
        });
        setFeedback({
          type: 'success',
          text: `Slot jadwal ${formDay} · ${formSubject.trim()} untuk Kelas ${targetClass.name} berhasil ditambahkan.`,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'Gagal menyimpan jadwal pelajaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteClassSchedule(deleteTarget.id);
      setFeedback({
        type: 'success',
        text: `Jadwal ${deleteTarget.dayOfWeek} · ${deleteTarget.subject} dihapus.`,
      });
      setDeleteTarget(null);
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menghapus slot jadwal pelajaran.' });
    } finally {
      setDeleting(false);
    }
  };

  const handleGenerateStarterTemplate = async () => {
    if (!firebaseUser || !profile || readOnly) return;
    const targetClass =
      (selectedClassId !== 'semua' ? classes.find((c) => c.id === selectedClassId) : null) ||
      classes[0];
    if (!targetClass) {
      setFeedback({ type: 'error', text: 'Belum ada kelas untuk membuat template jadwal.' });
      return;
    }

    setSeedingSchedule(true);
    setFeedback(null);

    const subjectPool =
      targetClass.subjects && targetClass.subjects.length >= 6
        ? targetClass.subjects
        : CORE_MI_SUBJECTS.slice(0, 10);

    const templateSlots: Array<{
      day: ScheduleDay;
      hours: string;
      start: string;
      end: string;
      idx: number;
    }> = [
      { day: 'Senin', hours: '1-2', start: '07:15', end: '08:25', idx: 0 },
      { day: 'Senin', hours: '3-4', start: '08:25', end: '09:35', idx: 6 },
      { day: 'Selasa', hours: '1-2', start: '07:00', end: '08:10', idx: 7 },
      { day: 'Selasa', hours: '3-4', start: '08:10', end: '09:20', idx: 1 },
      { day: 'Rabu', hours: '1-2', start: '07:00', end: '08:10', idx: 2 },
      { day: 'Rabu', hours: '3-4', start: '08:10', end: '09:20', idx: 8 },
      { day: 'Kamis', hours: '1-2', start: '07:00', end: '08:10', idx: 4 },
      { day: 'Kamis', hours: '3-4', start: '08:10', end: '09:20', idx: 5 },
      { day: 'Jumat', hours: '1-2', start: '07:00', end: '08:10', idx: 3 },
      { day: 'Sabtu', hours: '1-2', start: '07:00', end: '08:10', idx: 10 },
    ];

    const mappedTeacherUids = classTeacherUidsMap[targetClass.id] || [];
    const combinedUids = Array.from(
      new Set([
        ...mappedTeacherUids,
        targetClass.homeroomTeacherUid,
        firebaseUser.uid,
      ].filter((u) => Boolean(u) && u !== 'unassigned'))
    );

    try {
      const count = await batchCreateClassSchedules(
        templateSlots.map((slot) => ({
          schoolClass: targetClass,
          dayOfWeek: slot.day,
          lessonHours: slot.hours,
          startTime: slot.start,
          endTime: slot.end,
          subject: subjectPool[slot.idx % subjectPool.length],
          teacherUid:
            targetClass.homeroomTeacherUid && targetClass.homeroomTeacherUid !== 'unassigned'
              ? targetClass.homeroomTeacherUid
              : firebaseUser.uid,
          teacherName: targetClass.homeroomTeacherName || profile.displayName,
          teacherUids: combinedUids,
          room: `Ruang ${targetClass.name}`,
          academicYear: targetClass.academicYear || '2026/2027',
          semester: 'Ganjil 2026/2027',
          createdBy: firebaseUser.uid,
        }))
      );
      setSelectedClassId(targetClass.id);
      setFeedback({
        type: 'success',
        text: `${count} slot template jadwal mingguan MI untuk Kelas ${targetClass.name} berhasil dibuat. Anda dapat mengedit jam dan pengampu tiap mapel.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal membuat template jadwal. Periksa hak akses kelas Anda.',
      });
    } finally {
      setSeedingSchedule(false);
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const rows = visibleSchedules.map((s, idx) => [
      idx + 1,
      s.dayOfWeek,
      s.className,
      s.lessonHours,
      `${s.startTime} - ${s.endTime}`,
      s.subject,
      s.teacherName,
      s.room || '-',
      s.semester,
      s.isActive ? 'Aktif' : 'Nonaktif',
    ]);
    const ws = XLSX.utils.aoa_to_sheet([
      [`JADWAL PELAJARAN MADRASAH — ${madrasahName || 'MADRASAH IBTIDAIYAH'}`],
      [`Total Slot: ${visibleSchedules.length} | Tanggal Unduh: ${todayDate}`],
      [],
      ['No', 'Hari', 'Kelas', 'Jam Ke-', 'Waktu', 'Mata Pelajaran', 'Guru Pengampu', 'Ruang', 'Semester', 'Status'],
      ...rows,
    ]);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 10 },
      { wch: 12 },
      { wch: 10 },
      { wch: 15 },
      { wch: 28 },
      { wch: 24 },
      { wch: 14 },
      { wch: 18 },
      { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Jadwal Pelajaran');
    XLSX.writeFile(wb, `Jadwal_Pelajaran_MI_${todayDate}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#111C18]">
            {readOnly ? 'Jadwal Pelajaran Mingguan' : 'Jadwal Pelajaran Terpadu'}
          </h1>
          <p className="text-sm text-[#4A5550] mt-1">
            {readOnly
              ? 'Jadwal mata pelajaran mingguan per hari untuk kelas Anda di madrasah.'
              : 'Atur jadwal mingguan per kelas & jam pelajaran yang terhubung langsung dengan pengisian Jurnal Mengajar dan Link Pantau Absensi.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={visibleSchedules.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#064E3B]" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak</span>
          </button>

          {!readOnly && classes.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void handleGenerateStarterTemplate()}
                disabled={seedingSchedule}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#B8D5C6] bg-[#E4EFE9] text-xs font-semibold text-[#064E3B] hover:bg-[#D5E7DD] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{seedingSchedule ? 'Membuat Template...' : 'Isi Template MI'}</span>
              </button>

              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Jadwal</span>
              </button>
            </>
          )}
        </div>
      </div>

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

      {/* Today's Agenda + Teaching Journal Readiness Panel (Teachers / Admin) */}
      {!readOnly && (
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#062C21] text-[#F3D88B] flex items-center justify-center shrink-0">
                <CalendarDays className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[#111C18]">
                  Agenda Mengajar Hari Ini ({todayDay || 'Hari Libur / Minggu'})
                </h2>
                <p className="text-xs text-[#5C6660]">
                  Tanggal <span className="font-mono tabular-nums">{todayDate}</span> · Status keterisian Jurnal Mengajar otomatis terpantau dari jadwal hari ini.
                </p>
              </div>
            </div>

            {todayDay && todayScheduleStatuses.length > 0 && (
              <span className="font-mono text-xs font-semibold text-[#064E3B] tabular-nums">
                {todayScheduleStatuses.filter((x) => Boolean(x.matchedJournal)).length}/
                {todayScheduleStatuses.length} Sesi Terisi Jurnal
              </span>
            )}
          </div>

          {!todayDay ? (
            <p className="text-xs text-[#5C6660] bg-[#F5F3EC] rounded-lg px-3.5 py-2.5 border border-[#EAE6DB]">
              Hari ini adalah hari Minggu (akhir pekan). Anda tetap dapat meninjau atau menyusun jadwal Senin–Sabtu di bawah.
            </p>
          ) : todayScheduleStatuses.length === 0 ? (
            <p className="text-xs text-[#5C6660] bg-[#F5F3EC] rounded-lg px-3.5 py-2.5 border border-[#EAE6DB]">
              Belum ada slot jadwal aktif untuk hari {todayDay}. Tambahkan slot jadwal atau gunakan tombol &ldquo;Isi Template MI&rdquo;.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {todayScheduleStatuses.map(({ slot, matchedJournal }) => (
                <div
                  key={slot.id}
                  className="rounded-xl border border-[#DDD9CE] bg-white p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#5C6660]">
                      <span className="font-mono font-semibold text-[#111C18] tabular-nums">
                        {slot.startTime}–{slot.endTime} · Jam {slot.lessonHours}
                      </span>
                      <span
                        className={`font-semibold ${
                          matchedJournal ? 'text-[#064E3B]' : 'text-amber-700'
                        }`}
                      >
                        {matchedJournal ? 'Jurnal Terisi' : 'Belum Isi Jurnal'}
                      </span>
                    </div>
                    <p className="font-semibold text-sm text-[#111C18]">{slot.subject}</p>
                    <p className="text-xs text-[#4A5550]">
                      Kelas {slot.className} · {slot.teacherName}
                    </p>
                  </div>

                  {onOpenJournalFromSchedule && (
                    <button
                      type="button"
                      onClick={() => onOpenJournalFromSchedule(slot, todayDate)}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        matchedJournal
                          ? 'border border-[#B8D5C6] bg-[#E4EFE9] text-[#064E3B] hover:bg-[#D5E7DD]'
                          : 'bg-[#064E3B] text-[#FAF8F2] hover:bg-[#04392B]'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>
                        {matchedJournal ? 'Buat Jurnal Sesi Berikutnya' : 'Isi Jurnal Mengajar'}
                      </span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          {!lockedClassId && (
            <div>
              <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                Filter Kelas
              </label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
              >
                <option value="semua">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#3A4540] mb-1">
              Semester
            </label>
            <select
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
            >
              <option value="semua">Semua Semester</option>
              <option value="Ganjil 2026/2027">Ganjil 2026/2027</option>
              <option value="Genap 2026/2027">Genap 2026/2027</option>
            </select>
          </div>

          <div className={lockedClassId ? 'lg:col-span-3' : 'lg:col-span-2'}>
            <label className="block text-xs font-semibold text-[#3A4540] mb-1">
              Cari Mata Pelajaran / Guru / Ruang
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#5C6660] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari mapel, nama guru, kelas..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
              />
            </div>
          </div>
        </div>

        {/* Day Selector Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EFECE2]">
          <Filter className="w-3.5 h-3.5 text-[#5C6660] mr-1" />
          <button
            type="button"
            onClick={() => setSelectedDay('semua')}
            className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
              selectedDay === 'semua'
                ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                : 'bg-white text-[#4A5550] border-[#D4CFC2] hover:bg-[#F5F3EC]'
            }`}
          >
            Semua Hari
          </button>
          {SCHEDULE_DAYS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDay(d)}
              className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                selectedDay === d
                  ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                  : d === todayDay
                  ? 'bg-[#E4EFE9] text-[#064E3B] border-[#B8D5C6] hover:bg-[#D5E7DD]'
                  : 'bg-white text-[#4A5550] border-[#D4CFC2] hover:bg-[#F5F3EC]'
              }`}
            >
              {d}
              {d === todayDay ? ' (Hari Ini)' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Schedule Days Grid */}
      {schedulesByDay.length === 0 ? (
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center mx-auto mb-3">
            <CalendarDays className="w-6 h-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-[#111C18]">
            Belum Ada Jadwal Pelajaran Terstruktur
          </h2>
          <p className="text-sm text-[#4A5550] max-w-md mx-auto mt-1.5">
            {readOnly
              ? 'Jadwal pelajaran untuk kelas Anda belum dipublikasikan oleh Wali Kelas atau Admin Madrasah.'
              : 'Tambahkan jadwal pelajaran harian per kelas atau klik "Isi Template MI" untuk memulai dengan cepat.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {schedulesByDay.map(({ day, items }) => (
            <div
              key={day}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden"
            >
              <div className="px-5 py-3 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-bold text-[#111C18]">
                    {day}
                  </span>
                  {day === todayDay && (
                    <span className="text-xs font-semibold text-[#064E3B]">· Hari Ini</span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-[#5C6660] tabular-nums">
                    {items.length} sesi
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => openCreateModal(day)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] hover:text-[#04392B] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah</span>
                    </button>
                  )}
                </div>
              </div>

              {items.length === 0 ? (
                <div className="px-5 py-6 text-xs text-[#5C6660] text-center">
                  Belum ada jadwal pelajaran pada hari {day}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#EAE6DB] bg-white text-[11px] font-semibold uppercase tracking-wide text-[#5C6660]">
                        <th className="py-2.5 px-4">Waktu &amp; Jam Ke-</th>
                        <th className="py-2.5 px-4">Kelas</th>
                        <th className="py-2.5 px-4">Mata Pelajaran</th>
                        <th className="py-2.5 px-4">Guru Pengampu</th>
                        <th className="py-2.5 px-4">Ruang</th>
                        {!readOnly && <th className="py-2.5 px-4 text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE2] text-sm">
                      {items.map((sch) => {
                        const editable = canModifySchedule(sch);
                        return (
                          <tr
                            key={sch.id}
                            className={`hover:bg-[#F5F3EC]/50 transition-colors ${
                              !sch.isActive ? 'opacity-60' : ''
                            }`}
                          >
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#111C18] tabular-nums">
                                <Clock className="w-3.5 h-3.5 text-[#064E3B]" />
                                <span>
                                  {sch.startTime}–{sch.endTime}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#5C6660] font-mono tabular-nums mt-0.5">
                                Jam ke-{sch.lessonHours}
                              </p>
                            </td>
                            <td className="py-3 px-4 font-semibold text-[#111C18] whitespace-nowrap">
                              Kelas {sch.className}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-semibold text-[#111C18]">{sch.subject}</p>
                              <p className="text-[11px] text-[#5C6660]">
                                {sch.semester}
                                {!sch.isActive ? ' · Nonaktif' : ''}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-xs text-[#3A4540]">
                              <div className="inline-flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-[#064E3B] shrink-0" />
                                <span>{sch.teacherName}</span>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-[#5C6660]">
                              {sch.room || '-'}
                            </td>
                            {!readOnly && (
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {onOpenJournalFromSchedule && sch.isActive && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenJournalFromSchedule(sch, todayDate)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#B8D5C6] bg-[#E4EFE9] text-xs font-semibold text-[#064E3B] hover:bg-[#D5E7DD] cursor-pointer"
                                    >
                                      <BookOpen className="w-3 h-3" />
                                      <span>Isi Jurnal</span>
                                    </button>
                                  )}
                                  {editable && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(sch)}
                                        title="Edit jadwal"
                                        className="p-1.5 rounded-md border border-[#D4CFC2] bg-white text-[#064E3B] hover:bg-[#F5F3EC] cursor-pointer"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget(sch)}
                                        title="Hapus jadwal"
                                        className="p-1.5 rounded-md border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C]">
              <div className="flex items-center gap-2.5">
                <CalendarDays className="w-5 h-5 text-[#F3D88B]" />
                <h2 className="font-display text-base font-bold">
                  {editingSchedule ? 'Edit Slot Jadwal Pelajaran' : 'Tambah Slot Jadwal Pelajaran'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Kelas / Rombel <span className="text-red-600">*</span>
                  </label>
                  <select
                    required
                    value={formClassId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setFormClassId(cid);
                      const cls = classes.find((c) => c.id === cid);
                      if (cls && !editingSchedule) {
                        setFormRoom(`Ruang ${cls.name}`);
                        if (cls.homeroomTeacherName) {
                          setFormTeacherName(cls.homeroomTeacherName);
                        }
                        if (cls.homeroomTeacherUid && cls.homeroomTeacherUid !== 'unassigned') {
                          setFormTeacherUid(cls.homeroomTeacherUid);
                        }
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name} ({c.academicYear})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Hari <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={formDay}
                    onChange={(e) => setFormDay(e.target.value as ScheduleDay)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  >
                    {SCHEDULE_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Jam Ke-
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={formLessonHours}
                    onChange={(e) => setFormLessonHours(e.target.value)}
                    placeholder="1-2"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Waktu Mulai
                  </label>
                  <input
                    type="time"
                    required
                    value={formStartTime}
                    onChange={(e) => setFormStartTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Waktu Selesai
                  </label>
                  <input
                    type="time"
                    required
                    value={formEndTime}
                    onChange={(e) => setFormEndTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Mata Pelajaran <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  list="mi-schedule-subjects"
                  value={formSubject}
                  onChange={(e) => setFormSubject(e.target.value)}
                  placeholder="Contoh: Matematika / Akidah Akhlak"
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                />
                <datalist id="mi-schedule-subjects">
                  {subjectOptions.map((sub) => (
                    <option key={sub} value={sub} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Guru Pengampu <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    list="mi-schedule-teachers"
                    value={formTeacherName}
                    onChange={(e) => handleTeacherPick(e.target.value)}
                    placeholder="Nama guru pengampu..."
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  />
                  <datalist id="mi-schedule-teachers">
                    {activeTeachers.map((t) => (
                      <option key={t.id} value={t.fullName} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Ruang / Lokasi
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={formRoom}
                    onChange={(e) => setFormRoom(e.target.value)}
                    placeholder="Contoh: Ruang IV A / Lab"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Semester
                  </label>
                  <select
                    value={formSemester}
                    onChange={(e) => setFormSemester(e.target.value as SemesterType)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  >
                    <option value="Ganjil 2026/2027">Ganjil 2026/2027</option>
                    <option value="Genap 2026/2027">Genap 2026/2027</option>
                  </select>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#111C18] pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="rounded border-[#D4CFC2] text-[#064E3B]"
                  />
                  <span>Tampilkan jadwal sebagai aktif</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#4A5550] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingSchedule
                    ? 'Simpan Perubahan'
                    : 'Simpan Jadwal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold text-[#111C18]">
              Hapus Slot Jadwal Pelajaran?
            </h3>
            <p className="text-sm text-[#4A5550]">
              Anda akan menghapus jadwal{' '}
              <span className="font-semibold text-[#111C18]">
                {deleteTarget.dayOfWeek} · {deleteTarget.subject} (Kelas {deleteTarget.className})
              </span>
              . Jurnal mengajar yang sudah dibuat sebelumnya tetap tersimpan.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#4A5550] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Menghapus...' : 'Hapus Jadwal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
