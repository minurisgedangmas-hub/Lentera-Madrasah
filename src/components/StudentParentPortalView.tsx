import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Download,
  ExternalLink,
  GraduationCap,
  Link2,
  Megaphone,
  Printer,
  Shield,
  ShieldAlert,
  ShieldCheck,
  User,
  FileText,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { todayIsoDate } from '../lib/validation';
import { AttendancePermitRequestRecord } from '../types/chatAndPermit';
import { submitParentPermitRequest } from '../services/chatAndPermitService';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import * as XLSX from 'xlsx';
import {
  AnnouncementRecord,
  AssessmentType,
  AttendanceRecord,
  AttendanceReportLink,
  ClassScheduleRecord,
  GradeRecord,
  SchoolClass,
  SemesterType,
  StudentRecord,
  StudentViolationRecord,
} from '../types/school';
import { ClassScheduleView } from './ClassScheduleView';
import {
  AttendanceClassRombelPicker,
  AttendanceReportIframeBox,
  formatCurrentMonthIndonesian,
  matchAttendanceLinkForStudent,
} from './TeacherPortalViews';

const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  UH: 'Ulangan Harian (UH)',
  UTS: 'Sumatif Tengah Semester (STS / UTS)',
  UAS: 'Sumatif Akhir Semester (SAS / UAS)',
  Tugas: 'Tugas',
  Praktik: 'Praktik',
};

const ASSESSMENT_TYPE_BADGES: Record<AssessmentType, string> = {
  UH: 'bg-blue-50 text-blue-800 border-blue-200',
  UTS: 'bg-purple-50 text-purple-800 border-purple-200',
  UAS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Tugas: 'bg-amber-50 text-amber-800 border-amber-200',
  Praktik: 'bg-teal-50 text-teal-800 border-teal-200',
};

export function StudentParentPortalView({
  mode,
  students,
  attendance,
  announcements,
  grades = [],
  studentViolations = [],
  attendanceReportLinks = [],
  classes = [],
  classSchedules = [],
  fallbackAbsensiReportUrl,
  initialTab = 'overview',
}: {
  mode: 'siswa' | 'orangtua';
  students: StudentRecord[];
  attendance: AttendanceRecord[];
  announcements: AnnouncementRecord[];
  grades?: GradeRecord[];
  studentViolations?: StudentViolationRecord[];
  attendanceReportLinks?: AttendanceReportLink[];
  classes?: SchoolClass[];
  classSchedules?: ClassScheduleRecord[];
  fallbackAbsensiReportUrl?: string;
  initialTab?: 'overview' | 'schedule' | 'attendance_monitor' | 'grades' | 'violations' | 'permits';
}) {
  const [activeTab, setActiveTab] = useState<'overview' | 'schedule' | 'attendance_monitor' | 'grades' | 'violations' | 'permits'>(initialTab as any);
  const { firebaseUser, profile } = useAuth();
  const [permits, setPermits] = useState<AttendancePermitRequestRecord[]>([]);
  const [permitDate, setPermitDate] = useState<string>(() => todayIsoDate());
  const [permitStatus, setPermitStatus] = useState<'Izin' | 'Sakit'>('Izin');
  const [permitReason, setPermitReason] = useState('');
  const [submittingPermit, setSubmittingPermit] = useState(false);
  const [permitFeedback, setPermitFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'attendancePermitRequests'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...(d.data() as AttendancePermitRequestRecord), id: d.id }));
        setPermits(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'attendancePermitRequests')
    );
    return () => unsub();
  }, []);

  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [showAllClassLinks, setShowAllClassLinks] = useState(false);

  useEffect(() => {
    if (students.length > 0 && !students.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(students[0].id);
    }
  }, [students, selectedStudentId]);

  const activeStudent = students.find((s) => s.id === selectedStudentId) || null;

  const studentPermits = useMemo(
    () => permits.filter((p) => p.studentId === activeStudent?.id),
    [permits, activeStudent]
  );

  const handleSubmitPermit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile || !activeStudent) return;
    const cleanReason = permitReason.trim();
    if (!cleanReason || cleanReason.length < 3) {
      setPermitFeedback({ type: 'error', text: 'Kolom alasan wajib diisi (minimal 3 karakter).' });
      return;
    }
    setSubmittingPermit(true);
    setPermitFeedback(null);
    try {
      await submitParentPermitRequest({
        student: activeStudent,
        parentUid: profile.uid,
        parentName: profile.displayName || (mode === 'siswa' ? activeStudent.fullName : 'Orang Tua Murid'),
        date: permitDate,
        status: permitStatus,
        reason: cleanReason,
      });
      setPermitReason('');
      setPermitFeedback({ type: 'success', text: 'Pengajuan izin / sakit berhasil dikirim dan menunggu verifikasi guru.' });
    } catch (err) {
      setPermitFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengirim pengajuan.' });
    } finally {
      setSubmittingPermit(false);
    }
  };

  // Sync initial tab if parent navigation changes
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Filters for grades
  const [selectedSemester, setSelectedSemester] = useState<string>('semua');
  const [selectedAssessmentType, setSelectedAssessmentType] = useState<string>('semua');



  // Filtered student attendance
  const studentAttendance = useMemo(
    () => attendance.filter((a) => a.studentId === activeStudent?.id),
    [attendance, activeStudent]
  );

  // Filtered student grades
  const studentGrades = useMemo(
    () => grades.filter((g) => g.studentId === activeStudent?.id),
    [grades, activeStudent]
  );

  const filteredStudentGrades = useMemo(() => {
    return studentGrades.filter((g) => {
      if (selectedSemester !== 'semua' && g.semester !== selectedSemester) return false;
      if (selectedAssessmentType !== 'semua' && g.assessmentType !== selectedAssessmentType) return false;
      return true;
    });
  }, [studentGrades, selectedSemester, selectedAssessmentType]);

  // Filtered student violations
  const studentVioList = useMemo(
    () => studentViolations.filter((v) => v.studentId === activeStudent?.id),
    [studentViolations, activeStudent]
  );

  const totalViolationPoints = useMemo(
    () => studentVioList.reduce((sum, v) => sum + v.points, 0),
    [studentVioList]
  );

  // Attendance stats
  const stats = useMemo(() => {
    const hadirCount = studentAttendance.filter((a) => a.status === 'Hadir').length;
    const attendanceRate =
      studentAttendance.length > 0
        ? Math.round((hadirCount / studentAttendance.length) * 100)
        : 100;
    const nonHadirCount = studentAttendance.filter((a) => a.status !== 'Hadir').length;
    return { attendanceRate, hadirCount, nonHadirCount };
  }, [studentAttendance]);

  // Grade stats
  const gradeStats = useMemo(() => {
    if (studentGrades.length === 0) return { avg: 0, highest: 0, lowest: 0, passed: 0 };
    const total = studentGrades.reduce((sum, g) => sum + g.score, 0);
    const passed = studentGrades.filter((g) => g.score >= 75).length;
    const scores = studentGrades.map((g) => g.score);
    return {
      avg: Math.round((total / studentGrades.length) * 10) / 10,
      highest: Math.max(...scores),
      lowest: Math.min(...scores),
      passed,
    };
  }, [studentGrades]);

  const relevantAnnouncements = useMemo(
    () =>
      announcements.filter((a) =>
        mode === 'orangtua'
          ? a.targetAudience === 'Semua' || a.targetAudience === 'Orang Tua'
          : a.targetAudience === 'Semua' || a.targetAudience === 'Siswa'
      ),
    [announcements, mode]
  );

  const currentMonthLabel = useMemo(() => formatCurrentMonthIndonesian(), []);

  const classAttendanceMatch = useMemo(
    () => matchAttendanceLinkForStudent(activeStudent, classes, attendanceReportLinks),
    [activeStudent, classes, attendanceReportLinks]
  );

  if (students.length === 0) {
    return (
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-10 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center mx-auto mb-3.5">
          <User className="w-5 h-5" />
        </div>
        <h2 className="font-display text-lg font-semibold text-[#111C18]">
          {mode === 'orangtua'
            ? 'Belum Ada Data Anak yang Terhubung'
            : 'Data Siswa Belum Terhubung ke Akun Anda'}
        </h2>
        <p className="text-sm text-[#4A5550] max-w-md mx-auto mt-2">
          Hubungi Admin Madrasah atau Wali Kelas MI untuk menautkan akun login NISN Anda dengan data siswa di sistem.
        </p>
      </div>
    );
  }

  const handlePrint = () => {
    window.print();
  };

  const handleExportTranscriptExcel = () => {
    if (!activeStudent) return;
    const wb = XLSX.utils.book_new();

    const rows = filteredStudentGrades.map((g, idx) => [
      idx + 1,
      g.subject,
      g.semester,
      ASSESSMENT_TYPE_LABELS[g.assessmentType] || g.assessmentType,
      g.title,
      g.score,
      100,
      g.score >= 75 ? 'TUNTAS' : 'REMEDIAL',
      g.teacherName,
      g.notes || '-',
    ]);

    const ws = XLSX.utils.aoa_to_sheet([
      ['TRANSKRIP NILAI AKADEMIK SISWA MADRASAH'],
      [`Nama Siswa: ${activeStudent.fullName} | NISN: ${activeStudent.nisn} | Kelas: ${activeStudent.className}`],
      [`Rata-rata Nilai: ${gradeStats.avg} | Tanggal Unduh: ${new Date().toLocaleDateString('id-ID')}`],
      [],
      [
        'No',
        'Mata Pelajaran',
        'Semester',
        'Jenis Asesmen',
        'Materi / Judul Penilaian',
        'Nilai',
        'Skala',
        'Status KKM',
        'Guru Pengampu',
        'Catatan Guru',
      ],
      ...rows,
    ]);

    ws['!cols'] = [
      { wch: 5 },
      { wch: 26 },
      { wch: 18 },
      { wch: 28 },
      { wch: 30 },
      { wch: 10 },
      { wch: 8 },
      { wch: 14 },
      { wch: 22 },
      { wch: 30 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Transkrip Nilai');
    XLSX.writeFile(wb, `Transkrip_Nilai_${activeStudent.fullName.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Executive Header Banner + Child/Student Selector */}
      <div className="bg-[#062C21] border border-[#144D3C] rounded-xl p-6 text-[#FAF8F2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0B3A2C] text-[#F3D88B] text-xs font-semibold mb-2">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>{mode === 'orangtua' ? 'Portal Orang Tua Murid MI' : 'Portal Akademik Siswa MI'}</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2]">
            {activeStudent?.fullName}
          </h1>
          <p className="text-sm text-[#C6DDD4] mt-1">
            Kelas {activeStudent?.className} · NISN{' '}
            <span className="font-mono tabular-nums text-[#FAF8F2] font-semibold">
              {activeStudent?.nisn}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {students.length > 1 && (
            <div>
              <label className="block text-xs font-medium text-[#C6DDD4] mb-1">
                {mode === 'orangtua' ? 'Pilih Anak' : 'Pilih Profil Siswa'}
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="px-3.5 py-2 rounded-lg border border-[#22624E] bg-[#0B3A2C] text-sm text-[#FAF8F2] focus:outline-none focus:ring-2 focus:ring-[#D4A74A]"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.className})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Modern Student Portal Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#EAE6DB] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'overview'
              ? 'bg-[#064E3B] text-white shadow-sm'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          <CalendarCheck className="w-3.5 h-3.5" />
          <span>Ringkasan &amp; Presensi</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('schedule')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'schedule'
              ? 'bg-[#064E3B] text-white shadow-sm'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          <span>Jadwal Pelajaran</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('attendance_monitor')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'attendance_monitor'
              ? 'bg-[#064E3B] text-white shadow-sm'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Pantau Absensi Bulanan</span>
          {classAttendanceMatch.matchedLink && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-[#064E3B] text-[10px] font-bold">
              Aktif
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('grades')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'grades'
              ? 'bg-[#064E3B] text-white shadow-sm'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>Transkrip Nilai Akademik ({studentGrades.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('violations')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'violations'
              ? 'bg-[#064E3B] text-white shadow-sm'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Buku Kedisiplinan &amp; Pelanggaran ({studentVioList.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('permits')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'permits'
              ? 'bg-[#064E3B] text-white shadow-sm'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Pengajuan Izin / Sakit ({studentPermits.length})</span>
        </button>
      </div>

      {activeTab === 'schedule' && (
        <ClassScheduleView
          classes={classes}
          schedules={classSchedules}
          readOnly
          lockedClassId={activeStudent?.classId}
        />
      )}

      {/* TAB 1: RINGKASAN & PRESENSI */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {(classAttendanceMatch.matchedLink || attendanceReportLinks.length > 0 || fallbackAbsensiReportUrl) && (
            <div className="bg-[#FCFBF8] border border-[#B8D5C6] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#064E3B] text-[#F3D88B] flex items-center justify-center shrink-0">
                  <CalendarCheck className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#064E3B]">
                    Pantau Absensi Bulan Berjalan · {currentMonthLabel}
                  </p>
                  <p className="text-sm font-bold text-[#111C18] mt-0.5">
                    {classAttendanceMatch.matchedLink
                      ? `Rekap Kehadiran Kelas ${activeStudent?.className} (${classAttendanceMatch.matchedLink.classLevel} · Rombel ${classAttendanceMatch.matchedLink.rombel}) Tersedia`
                      : `Pantauan Absensi Bulanan Madrasah (${attendanceReportLinks.length} Kelas Terhubung)`}
                  </p>
                  <p className="text-xs text-[#5C6660] mt-0.5">
                    Pantau kehadiran harian selama 1 bulan berjalan secara langsung dari tautan kelas Anda.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('attendance_monitor')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Buka Pantauan Absensi</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#F3D88B]" />
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
              <p className="text-xs font-medium text-[#5C6660]">Tingkat Kehadiran</p>
              <p className="font-mono text-2xl font-bold text-[#064E3B] tabular-nums mt-1.5">
                {stats.attendanceRate}%
              </p>
              <p className="text-xs text-[#6B746E] mt-1">
                {stats.hadirCount} dari {studentAttendance.length} pertemuan tercatat
              </p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
              <p className="text-xs font-medium text-[#5C6660]">Rata-rata Nilai Akademik</p>
              <p className="font-mono text-2xl font-bold text-[#111C18] tabular-nums mt-1.5">
                {gradeStats.avg > 0 ? gradeStats.avg : '-'}
              </p>
              <p className="text-xs text-[#6B746E] mt-1">
                {studentGrades.length} Asesmen &amp; Ujian
              </p>
            </div>

            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
              <p className="text-xs font-medium text-[#5C6660]">Status Kedisiplinan Siswa</p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-1.5">
                <span className={totalViolationPoints > 0 ? 'text-amber-700' : 'text-[#064E3B]'}>
                  {totalViolationPoints} Poin
                </span>
              </p>
              <p className="text-xs text-[#6B746E] mt-1">
                {totalViolationPoints === 0 ? 'Sangat Tertib & Berakhlak' : 'Ada catatan pembinaan'}
              </p>
            </div>
          </div>

          {/* Announcements & Attendance Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
              <div className="px-6 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#064E3B]" />
                <h2 className="text-base font-semibold text-[#111C18]">
                  Pengumuman Terkait {mode === 'orangtua' ? 'Orang Tua' : 'Siswa'}
                </h2>
              </div>
              <div className="p-6">
                {relevantAnnouncements.length === 0 ? (
                  <p className="text-sm text-[#5C6660] py-6 text-center">Belum ada pengumuman terbaru.</p>
                ) : (
                  <div className="divide-y divide-[#EFECE2]">
                    {relevantAnnouncements.slice(0, 5).map((ann) => (
                      <div key={ann.id} className="py-3.5 first:pt-0 last:pb-0">
                        <div className="text-xs text-[#5C6660] mb-1">
                          <span className="font-semibold text-[#064E3B]">{ann.category}</span>
                          {ann.eventDate && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span className="font-mono tabular-nums">{ann.eventDate}</span>
                            </>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#111C18]">{ann.title}</p>
                        <p className="text-xs text-[#4A5550] mt-1 line-clamp-2">{ann.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
              <div className="px-5 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-[#064E3B]" />
                <h2 className="text-base font-semibold text-[#111C18]">Riwayat Kehadiran Siswa</h2>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-medium text-[#5C6660]">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Status Kehadiran</th>
                      <th className="py-3 px-4">Dicatat Oleh</th>
                      <th className="py-3 px-4">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE2] text-sm">
                    {studentAttendance.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-[#5C6660]">
                          Belum ada catatan absensi untuk siswa ini.
                        </td>
                      </tr>
                    ) : (
                      studentAttendance.map((a) => (
                        <tr key={a.id} className="hover:bg-[#F5F3EC]/70">
                          <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#4A5550]">
                            {a.date}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                                a.status === 'Hadir'
                                  ? 'text-[#064E3B]'
                                  : a.status === 'Alpha'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {a.status === 'Hadir' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <AlertCircle className="w-3.5 h-3.5" />
                              )}
                              <span>{a.status}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#4A5550]">{a.teacherName}</td>
                          <td className="py-3 px-4 text-[#4A5550]">{a.notes || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1b: PANTAU ABSENSI BULAN BERJALAN PER KELAS */}
      {activeTab === 'attendance_monitor' && (
        <div className="space-y-5">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[#064E3B] text-xs font-semibold mb-1.5">
                <CalendarCheck className="w-3.5 h-3.5" />
                <span>Bulan Berjalan: {currentMonthLabel}</span>
              </div>
              <h2 className="font-display text-lg font-bold text-[#111C18]">
                Pantau Absensi Siswa — Kelas {activeStudent?.className}
              </h2>
              <p className="text-xs text-[#5C6660] mt-1">
                {classAttendanceMatch.matchedLink
                  ? `Menampilkan tautan rekap absensi resmi untuk ${classAttendanceMatch.matchedLink.classLevel} · Rombel ${classAttendanceMatch.matchedLink.rombel}.`
                  : 'Menampilkan tautan pantauan absensi siswa untuk 1 bulan berjalan.'}
              </p>
            </div>

            {attendanceReportLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {classAttendanceMatch.matchedLink && (
                  <a
                    href={classAttendanceMatch.matchedLink.reportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F3D88B]" />
                    <span>Buka Link Absensi Kelas</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setShowAllClassLinks((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <span>{showAllClassLinks ? 'Fokus Kelas Saya' : 'Pilih Kelas Lain'}</span>
                </button>
              </div>
            )}
          </div>

          {!showAllClassLinks && classAttendanceMatch.matchedLink ? (
            <AttendanceReportIframeBox
              reportUrl={classAttendanceMatch.matchedLink.reportUrl}
              titleLabel={`Pantau Absensi ${currentMonthLabel} · ${classAttendanceMatch.matchedLink.classLevel} — Rombel ${classAttendanceMatch.matchedLink.rombel}`}
            />
          ) : attendanceReportLinks.length > 0 ? (
            <AttendanceClassRombelPicker
              links={attendanceReportLinks}
              preferredLinkId={classAttendanceMatch.matchedLink?.id}
            />
          ) : fallbackAbsensiReportUrl ? (
            <AttendanceReportIframeBox
              reportUrl={fallbackAbsensiReportUrl}
              titleLabel={`Pantau Absensi ${currentMonthLabel} · Madrasah`}
            />
          ) : (
            <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-8 text-center">
              <div className="w-12 h-12 mx-auto rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center mb-3">
                <CalendarCheck className="w-6 h-6" />
              </div>
              <h3 className="font-display text-base font-bold text-[#111C18]">
                Link Pantau Absensi Kelas {activeStudent?.className} Belum Tersedia
              </h3>
              <p className="text-xs text-[#4A5550] max-w-md mx-auto mt-1.5 leading-relaxed">
                Wali Kelas atau Admin Madrasah belum menempelkan tautan pantauan absensi bulan {currentMonthLabel} untuk kelas Anda. Silakan hubungi Wali Kelas Anda.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TRANSKRIP NILAI AKADEMIK */}
      {activeTab === 'grades' && (
        <div className="space-y-5">
          {/* Top Grade Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
              <p className="text-xs text-[#5C6660]">Rata-rata Nilai Anda</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
                {gradeStats.avg > 0 ? gradeStats.avg : '-'}
              </p>
            </div>
            <div className="p-4 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
              <p className="text-xs text-[#5C6660]">Nilai Tertinggi</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1">
                {gradeStats.highest > 0 ? gradeStats.highest : '-'}
              </p>
            </div>
            <div className="p-4 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
              <p className="text-xs text-[#5C6660]">Ketuntasan KKM (&ge;75)</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
                {studentGrades.length > 0 ? `${gradeStats.passed} / ${studentGrades.length}` : '-'}
              </p>
            </div>
            <div className="p-4 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
              <p className="text-xs text-[#5C6660]">Total Penilaian</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1">
                {studentGrades.length}
              </p>
            </div>
          </div>

          {/* Filters & Export Toolbar */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[#111C18]">Semester:</span>
                <select
                  value={selectedSemester}
                  onChange={(e) => setSelectedSemester(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white font-medium text-[#111C18]"
                >
                  <option value="semua">Semua Semester</option>
                  <option value="Ganjil 2026/2027">Ganjil 2026/2027</option>
                  <option value="Genap 2026/2027">Genap 2026/2027</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[#111C18]">Jenis Asesmen:</span>
                <select
                  value={selectedAssessmentType}
                  onChange={(e) => setSelectedAssessmentType(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white font-medium text-[#111C18]"
                >
                  <option value="semua">Semua Penilaian</option>
                  <option value="UH">Ulangan Harian (UH)</option>
                  <option value="UTS">Sumatif Tengah Semester (STS/UTS)</option>
                  <option value="UAS">Sumatif Akhir Semester (SAS/UAS)</option>
                  <option value="Tugas">Tugas</option>
                  <option value="Praktik">Praktik</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportTranscriptExcel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#064E3B]" />
                <span>Unduh Excel</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Transkrip</span>
              </button>
            </div>
          </div>

          {/* Grades Table */}
          <div className="overflow-x-auto border border-[#DDD9CE] rounded-xl bg-white shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-semibold text-[#5C6660]">
                  <th className="py-3 px-4">No</th>
                  <th className="py-3 px-4">Mata Pelajaran</th>
                  <th className="py-3 px-4">Jenis Penilaian</th>
                  <th className="py-3 px-4">Judul / Materi Asesmen</th>
                  <th className="py-3 px-4 text-center">Nilai</th>
                  <th className="py-3 px-4 text-center">Status KKM</th>
                  <th className="py-3 px-4">Catatan Guru</th>
                  <th className="py-3 px-4">Pengampu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2] text-sm">
                {filteredStudentGrades.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#5C6660]">
                      Belum ada data nilai yang dipublikasikan untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredStudentGrades.map((g, idx) => {
                    const passed = g.score >= 75;
                    return (
                      <tr key={g.id} className="hover:bg-[#FAF8F2] transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-[#5C6660]">{idx + 1}</td>
                        <td className="py-3 px-4 font-semibold text-[#111C18]">{g.subject}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${ASSESSMENT_TYPE_BADGES[g.assessmentType]}`}>
                            {ASSESSMENT_TYPE_LABELS[g.assessmentType]}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#4A5550]">{g.title}</td>
                        <td className="py-3 px-4 text-center font-mono tabular-nums font-bold text-base text-[#111C18]">
                          {g.score}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${passed ? 'text-[#064E3B] bg-[#E4EFE9]' : 'text-red-700 bg-red-50'}`}>
                            {passed ? 'TUNTAS' : 'REMEDIAL'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#5C6660] max-w-xs">{g.notes || '-'}</td>
                        <td className="py-3 px-4 text-xs text-[#4A5550]">{g.teacherName}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: BUKU KEDISIPLINAN & PELANGGARAN */}
      {activeTab === 'violations' && (
        <div className="space-y-6">
          {/* Conduct Status Banner */}
          <div
            className={`p-6 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              totalViolationPoints === 0
                ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                : totalViolationPoints <= 20
                ? 'bg-amber-50/80 border-amber-300 text-amber-950'
                : 'bg-red-50/80 border-red-300 text-red-950'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                  totalViolationPoints === 0
                    ? 'bg-emerald-600 text-white'
                    : totalViolationPoints <= 20
                    ? 'bg-amber-600 text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                {totalViolationPoints === 0 ? (
                  <ShieldCheck className="w-6 h-6" />
                ) : (
                  <ShieldAlert className="w-6 h-6" />
                )}
              </div>
              <div>
                <h3 className="font-display text-lg font-bold">
                  {totalViolationPoints === 0
                    ? 'Alhamdulillah, Catatan Kedisiplinan Bersih!'
                    : `Catatan Kedisiplinan: ${totalViolationPoints} Poin Pelanggaran`}
                </h3>
                <p className="text-xs mt-0.5 opacity-90 leading-relaxed max-w-xl">
                  {totalViolationPoints === 0
                    ? 'Anda tidak memiliki catatan pelanggaran tata tertib selama tahun ajaran 2026/2027. Pertahankan akhlak terpuji dan kedisiplinan madrasah.'
                    : 'Perhatikan tata tertib madrasah. Setiap pelanggaran dicatat untuk pembinaan akhlak siswa madrasah.'}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0 bg-white/70 px-4 py-2.5 rounded-lg border border-current/20">
              <p className="text-[11px] font-semibold opacity-75">Tahun Ajaran</p>
              <p className="font-mono font-bold text-sm">2026/2027</p>
            </div>
          </div>

          {/* Violations Table */}
          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#111C18]">
              Riwayat Catatan Pelanggaran &amp; Pembinaan Siswa
            </h3>

            <div className="overflow-x-auto border border-[#DDD9CE] rounded-xl bg-white shadow-sm">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-semibold text-[#5C6660]">
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Kategori Pelanggaran</th>
                    <th className="py-3 px-4">Deskripsi Kejadian</th>
                    <th className="py-3 px-4 text-center">Poin</th>
                    <th className="py-3 px-4">Tindak Lanjut / Pembinaan Guru</th>
                    <th className="py-3 px-4 text-center">Status Pembinaan</th>
                    <th className="py-3 px-4">Dicatat Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {studentVioList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[#064E3B] font-semibold">
                        Tidak ada catatan pelanggaran. Siswa tertib dan mematuhi tata tertib madrasah.
                      </td>
                    </tr>
                  ) : (
                    studentVioList.map((v) => (
                      <tr key={v.id} className="hover:bg-[#FAF8F2] transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-[#5C6660] whitespace-nowrap">
                          {v.date}
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[#111C18]">{v.category}</td>
                        <td className="py-3 px-4 text-xs text-[#4A5550] max-w-xs">{v.description}</td>
                        <td className="py-3 px-4 text-center font-mono font-bold text-red-700 text-sm">
                          +{v.points}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#5C6660] max-w-xs">
                          {v.sanction || '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                              v.status === 'Selesai'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-amber-50 text-amber-900 border-amber-300'
                            }`}
                          >
                            {v.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#4A5550]">{v.reportedByName}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'permits' && (
        <div className="space-y-6">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6">
            <h3 className="font-display text-base font-bold text-[#111C18] mb-1">
              Formulir Pengajuan Izin / Sakit
            </h3>
            <p className="text-xs text-[#5C6660] mb-4">
              Kirimkan pengajuan izin atau sakit untuk siswa. Kolom alasan wajib diisi (minimal 3 karakter) agar dapat diverifikasi oleh guru.
            </p>

            {permitFeedback && (
              <div
                className={`p-3 rounded-lg text-xs font-medium mb-4 ${
                  permitFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                {permitFeedback.text}
              </div>
            )}

            <form onSubmit={handleSubmitPermit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#111C18] mb-1">
                  Tanggal Pengajuan Izin
                </label>
                <input
                  type="date"
                  value={permitDate}
                  onChange={(e) => setPermitDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111C18] mb-1">
                  Status Keterangan
                </label>
                <select
                  value={permitStatus}
                  onChange={(e) => setPermitStatus(e.target.value as 'Izin' | 'Sakit')}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm"
                >
                  <option value="Izin">Izin (Keperluan Keluarga/Lainnya)</option>
                  <option value="Sakit">Sakit (Berhalangan Hadir)</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-[#111C18] mb-1">
                  Alasan / Keterangan <span className="text-red-600">* (Wajib diisi)</span>
                </label>
                <textarea
                  value={permitReason}
                  onChange={(e) => setPermitReason(e.target.value)}
                  placeholder="Tuliskan alasan izin atau sakit secara jelas (contoh: Mengikuti acara keluarga di luar kota / Sakit demam)..."
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm"
                  required
                />
              </div>

              <div>
                <button
                  type="submit"
                  disabled={submittingPermit}
                  className="px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submittingPermit ? 'Mengirim...' : 'Kirim Pengajuan Izin'}
                </button>
              </div>
            </form>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#111C18]">
              Riwayat Pengajuan Izin / Sakit
            </h3>
            <div className="overflow-x-auto border border-[#DDD9CE] rounded-xl bg-white shadow-sm">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-semibold text-[#5C6660]">
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Alasan</th>
                    <th className="py-3 px-4 text-center">Persetujuan</th>
                    <th className="py-3 px-4">Ditinjau Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {studentPermits.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#5C6660]">
                        Belum ada riwayat pengajuan izin atau sakit untuk siswa ini.
                      </td>
                    </tr>
                  ) : (
                    studentPermits.map((p) => (
                      <tr key={p.id} className="hover:bg-[#FAF8F2]">
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#4A5550]">
                          {p.date}
                        </td>
                        <td className="py-3 px-4 font-semibold text-xs text-[#111C18]">
                          {p.status}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#4A5550] max-w-xs">{p.reason}</td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                              p.approvalStatus === 'Disetujui'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : p.approvalStatus === 'Ditolak'
                                ? 'bg-red-50 text-red-800 border border-red-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {p.approvalStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#4A5550]">
                          {p.reviewedByName || 'Menunggu verifikasi guru'}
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
