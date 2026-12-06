import { FormEvent, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  extractNikFromAuthEmail,
  generateStudentInitialPassword,
  generateTeacherInitialPassword,
  isValidNikUsername,
  isValidNisnUsername,
  normalizeNikUsername,
  normalizeNisnUsername,
} from '../lib/validation';
import {
  batchResetStudentPasswords,
  clearStudentPassword,
  clearStudentPasswordsBatch,
  resetManagedAccountPassword,
  ResetManagedPasswordResult,
} from '../services/schoolService';
import {
  SchoolClass,
  StudentRecord,
  TeacherRecord,
  UserProfile,
} from '../types/school';

export type ResetPasswordTab = 'guru' | 'siswa' | 'sendiri';

interface ResetPasswordManagementViewProps {
  teachers: TeacherRecord[];
  students: StudentRecord[];
  classes: SchoolClass[];
  allUsers: UserProfile[];
  madrasahName?: string;
  isAdmin: boolean;
  isScopedTeacher: boolean;
  assignedClassIds?: Set<string> | null;
  defaultTab?: ResetPasswordTab;
}

export function ResetPasswordManagementView({
  teachers,
  students,
  classes,
  allUsers,
  madrasahName = 'Madrasah Ibtidaiyah',
  isAdmin,
  isScopedTeacher,
  assignedClassIds,
  defaultTab = 'guru',
}: ResetPasswordManagementViewProps) {
  const { firebaseUser, profile, changeOwnPassword } = useAuth();

  const canManageStudents = isAdmin || isScopedTeacher;

  // Active Tab: sync with defaultTab when navigating between Kelola Password and Ganti Password Akun
  const [activeTab, setActiveTab] = useState<ResetPasswordTab>(() => {
    if (!canManageStudents) return 'sendiri';
    if (!isAdmin && isScopedTeacher && defaultTab !== 'sendiri') return 'siswa';
    return defaultTab;
  });

  useEffect(() => {
    if (!canManageStudents) {
      setActiveTab('sendiri');
    } else if (!isAdmin && isScopedTeacher) {
      setActiveTab(defaultTab === 'sendiri' ? 'sendiri' : 'siswa');
    } else {
      setActiveTab(defaultTab);
    }
  }, [defaultTab, canManageStudents, isAdmin, isScopedTeacher]);

  // ---------------------------------------------------------------------------
  // Tab 1: Guru (NIK) State
  // ---------------------------------------------------------------------------
  const [teacherSearch, setTeacherSearch] = useState('');
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<'semua' | 'aktif' | 'belum'>(
    'semua'
  );
  const [selectedTeacherForReset, setSelectedTeacherForReset] = useState<TeacherRecord | null>(
    null
  );
  const [newTeacherPassword, setNewTeacherPassword] = useState('');
  const [showTeacherPassword, setShowTeacherPassword] = useState(true);
  const [resettingTeacher, setResettingTeacher] = useState(false);
  const [teacherResetSuccess, setTeacherResetSuccess] = useState<ResetManagedPasswordResult | null>(
    null
  );
  const [teacherResetError, setTeacherResetError] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Tab 2: Siswa (NISN) State
  // ---------------------------------------------------------------------------
  const [selectedClassId, setSelectedClassId] = useState<string>('semua');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState<'semua' | 'aktif' | 'belum'>(
    'semua'
  );
  const [selectedStudentForReset, setSelectedStudentForReset] = useState<StudentRecord | null>(
    null
  );
  const [newStudentPassword, setNewStudentPassword] = useState('');
  const [showStudentPassword, setShowStudentPassword] = useState(true);
  const [resettingStudent, setResettingStudent] = useState(false);
  const [studentResetSuccess, setStudentResetSuccess] = useState<ResetManagedPasswordResult | null>(
    null
  );
  const [studentResetError, setStudentResetError] = useState<string | null>(null);

  // Batch Siswa Reset Modal State
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchClassTarget, setBatchClassTarget] = useState<string>('');
  const [batchPasswordMode, setBatchPasswordMode] = useState<'random' | 'uniform'>('random');
  const [batchUniformPassword, setBatchUniformPassword] = useState(() =>
    generateStudentInitialPassword()
  );
  const [showBatchUniformPassword, setShowBatchUniformPassword] = useState(true);
  const [batchResetting, setBatchResetting] = useState(false);
  const [batchResults, setBatchResults] = useState<{
    successCount: number;
    failedCount: number;
    items: ResetManagedPasswordResult[];
  } | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  // Student Password Deletion & Feedback State
  const [confirmClearStudentId, setConfirmClearStudentId] = useState<string | null>(null);
  const [clearingStudentId, setClearingStudentId] = useState<string | null>(null);
  const [bulkClearModalOpen, setBulkClearModalOpen] = useState(false);
  const [bulkClearScope, setBulkClearScope] = useState<'filtered' | 'all'>('all');
  const [bulkClearing, setBulkClearing] = useState(false);
  const [studentActionBanner, setStudentActionBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // ---------------------------------------------------------------------------
  // Tab 3: Ganti Password Akun Saya State
  // ---------------------------------------------------------------------------
  const [selfOldPw, setSelfOldPw] = useState('');
  const [selfNewPw, setSelfNewPw] = useState('');
  const [selfConfirmPw, setSelfConfirmPw] = useState('');
  const [showSelfPw, setShowSelfPw] = useState(false);
  const [selfChanging, setSelfChanging] = useState(false);
  const [selfFeedback, setSelfFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Shared copied state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2500);
  };

  // Teacher user profiles map
  const teacherUsersMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of allUsers) {
      if (u.role === 'guru') {
        map.set(u.uid, u);
        const nik = extractNikFromAuthEmail(u.email);
        if (nik) map.set(nik.toLowerCase(), u);
      }
    }
    return map;
  }, [allUsers]);

  // Filtered and scoped classes
  const availableClasses = useMemo(() => {
    if (assignedClassIds) {
      return classes.filter((c) => assignedClassIds.has(c.id));
    }
    return classes;
  }, [classes, assignedClassIds]);

  // ---------------------------------------------------------------------------
  // Filtered Teachers
  // ---------------------------------------------------------------------------
  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    return teachers.filter((t) => {
      const cleanNik = normalizeNikUsername(t.nik || t.nuptkNpkPegId || '');
      const userProfile = t.teacherUid
        ? teacherUsersMap.get(t.teacherUid)
        : teacherUsersMap.get(cleanNik.toLowerCase());
      const hasAccount = Boolean(t.teacherUid || userProfile);

      if (teacherStatusFilter === 'aktif' && !hasAccount) return false;
      if (teacherStatusFilter === 'belum' && hasAccount) return false;

      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        cleanNik.toLowerCase().includes(q) ||
        (t.position || '').toLowerCase().includes(q)
      );
    });
  }, [teachers, teacherSearch, teacherStatusFilter, teacherUsersMap]);

  const teacherStats = useMemo(() => {
    let active = 0;
    for (const t of teachers) {
      const cleanNik = normalizeNikUsername(t.nik || t.nuptkNpkPegId || '');
      if (t.teacherUid || teacherUsersMap.has(cleanNik.toLowerCase())) {
        active++;
      }
    }
    return {
      total: teachers.length,
      active,
      unlinked: Math.max(0, teachers.length - active),
    };
  }, [teachers, teacherUsersMap]);

  // ---------------------------------------------------------------------------
  // Filtered Students
  // ---------------------------------------------------------------------------
  const scopedStudents = useMemo(() => {
    if (assignedClassIds) {
      return students.filter((s) => assignedClassIds.has(s.classId));
    }
    return students;
  }, [students, assignedClassIds]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return scopedStudents.filter((s) => {
      if (selectedClassId !== 'semua' && s.classId !== selectedClassId) return false;

      const hasAccount = Boolean(s.studentUid);
      if (studentStatusFilter === 'aktif' && !hasAccount) return false;
      if (studentStatusFilter === 'belum' && hasAccount) return false;

      if (!q) return true;
      const cleanNisn = normalizeNisnUsername(s.nisn);
      return (
        s.fullName.toLowerCase().includes(q) ||
        cleanNisn.toLowerCase().includes(q) ||
        (s.className || '').toLowerCase().includes(q)
      );
    });
  }, [scopedStudents, selectedClassId, studentSearch, studentStatusFilter]);

  const studentStats = useMemo(() => {
    let active = 0;
    for (const s of scopedStudents) {
      if (s.studentUid) active++;
    }
    return {
      total: scopedStudents.length,
      active,
      unlinked: Math.max(0, scopedStudents.length - active),
    };
  }, [scopedStudents]);

  // ---------------------------------------------------------------------------
  // Reset Handlers
  // ---------------------------------------------------------------------------

  const openTeacherResetModal = (teacher: TeacherRecord) => {
    setSelectedTeacherForReset(teacher);
    setNewTeacherPassword(generateTeacherInitialPassword());
    setShowTeacherPassword(true);
    setTeacherResetError(null);
    setTeacherResetSuccess(null);
  };

  const handleExecuteTeacherReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTeacherForReset || !firebaseUser) return;
    const cleanNik = normalizeNikUsername(
      selectedTeacherForReset.nik || selectedTeacherForReset.nuptkNpkPegId || ''
    );
    if (!isValidNikUsername(cleanNik)) {
      setTeacherResetError('NIK guru tidak valid (minimal 4 karakter angka/huruf).');
      return;
    }

    setResettingTeacher(true);
    setTeacherResetError(null);
    try {
      const res = await resetManagedAccountPassword({
        role: 'guru',
        teacherId: selectedTeacherForReset.id,
        newPassword: newTeacherPassword,
      });
      setTeacherResetSuccess(res);
    } catch (err) {
      setTeacherResetError(err instanceof Error ? err.message : 'Gagal mereset password guru.');
    } finally {
      setResettingTeacher(false);
    }
  };

  const openStudentResetModal = (student: StudentRecord) => {
    setSelectedStudentForReset(student);
    setNewStudentPassword(generateStudentInitialPassword());
    setShowStudentPassword(true);
    setStudentResetError(null);
    setStudentResetSuccess(null);
  };

  const handleExecuteStudentReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForReset || !firebaseUser) return;
    const cleanNisn = normalizeNisnUsername(selectedStudentForReset.nisn);
    if (!isValidNisnUsername(cleanNisn)) {
      setStudentResetError('NISN siswa tidak valid (minimal 4 karakter angka/huruf).');
      return;
    }

    setResettingStudent(true);
    setStudentResetError(null);
    try {
      const res = await resetManagedAccountPassword({
        role: 'siswa',
        studentId: selectedStudentForReset.id,
        newPassword: newStudentPassword,
      });
      setStudentResetSuccess(res);
    } catch (err) {
      setStudentResetError(err instanceof Error ? err.message : 'Gagal menyimpan password siswa.');
    } finally {
      setResettingStudent(false);
    }
  };

  const handleConfirmClearStudent = async (student: StudentRecord) => {
    setClearingStudentId(student.id);
    setStudentActionBanner(null);
    try {
      await clearStudentPassword({ student });
      setConfirmClearStudentId(null);
      setStudentActionBanner({
        type: 'success',
        text: `Password login siswa "${student.fullName}" (NISN ${student.nisn}) telah dihapus. Anda dapat membuat password baru kapan saja.`,
      });
    } catch (err) {
      setStudentActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus password siswa.',
      });
    } finally {
      setClearingStudentId(null);
    }
  };

  const activeStudentsInSelectedClass = useMemo(() => {
    const base =
      selectedClassId === 'semua'
        ? scopedStudents
        : scopedStudents.filter((s) => s.classId === selectedClassId);
    return base.filter((s) => Boolean(s.studentUid));
  }, [scopedStudents, selectedClassId]);

  const activeStudentsAllScoped = useMemo(() => {
    return scopedStudents.filter((s) => Boolean(s.studentUid));
  }, [scopedStudents]);

  const handleOpenBulkClearModal = () => {
    setBulkClearScope(selectedClassId !== 'semua' ? 'filtered' : 'all');
    setBulkClearModalOpen(true);
  };

  const handleExecuteBulkClear = async () => {
    const targets =
      bulkClearScope === 'filtered' ? activeStudentsInSelectedClass : activeStudentsAllScoped;
    if (targets.length === 0) {
      setBulkClearModalOpen(false);
      return;
    }

    setBulkClearing(true);
    setStudentActionBanner(null);
    try {
      const { clearedCount, failedCount } = await clearStudentPasswordsBatch({
        students: targets,
      });
      setBulkClearModalOpen(false);
      setStudentActionBanner({
        type: failedCount > 0 && clearedCount === 0 ? 'error' : 'success',
        text:
          failedCount > 0
            ? `${clearedCount} password siswa berhasil dihapus (${failedCount} gagal).`
            : `${clearedCount} password login siswa berhasil dihapus.`,
      });
    } catch (err) {
      setStudentActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus password siswa secara masal.',
      });
      setBulkClearModalOpen(false);
    } finally {
      setBulkClearing(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Batch Siswa Reset Handler
  // ---------------------------------------------------------------------------
  const handleOpenBatchModal = () => {
    setBatchClassTarget(
      selectedClassId !== 'semua' ? selectedClassId : availableClasses[0]?.id || 'SEMUA_KELAS'
    );
    setBatchPasswordMode('random');
    setBatchUniformPassword(generateStudentInitialPassword());
    setShowBatchUniformPassword(true);
    setBatchResults(null);
    setBatchError(null);
    setBatchModalOpen(true);
  };

  const handleExecuteBatchReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!batchClassTarget || !firebaseUser) return;
    const targetStudents = scopedStudents.filter(
      (s) =>
        (batchClassTarget === 'SEMUA_KELAS' || s.classId === batchClassTarget) &&
        isValidNisnUsername(normalizeNisnUsername(s.nisn))
    );

    if (targetStudents.length === 0) {
      setBatchError('Tidak ada siswa dengan NISN valid pada kelas yang dipilih.');
      return;
    }

    setBatchResetting(true);
    setBatchError(null);
    try {
      const { results, failures } = await batchResetStudentPasswords({
        students: targetStudents,
        passwordMode: batchPasswordMode,
        uniformPassword: batchUniformPassword,
      });
      setBatchResults({
        successCount: results.length,
        failedCount: failures.length,
        items: results,
      });
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Gagal melakukan pengaturan password siswa.');
    } finally {
      setBatchResetting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Self Change Password Handler
  // ---------------------------------------------------------------------------
  const handleSelfChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setSelfFeedback(null);
    if (!selfOldPw.trim()) {
      setSelfFeedback({ type: 'error', text: 'Masukkan password lama Anda saat ini.' });
      return;
    }
    if (selfNewPw.length < 6) {
      setSelfFeedback({ type: 'error', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (selfNewPw !== selfConfirmPw) {
      setSelfFeedback({ type: 'error', text: 'Konfirmasi password baru tidak cocok.' });
      return;
    }

    setSelfChanging(true);
    try {
      await changeOwnPassword(selfOldPw, selfNewPw);
      setSelfOldPw('');
      setSelfNewPw('');
      setSelfConfirmPw('');
      setSelfFeedback({
        type: 'success',
        text: 'Password akun Anda berhasil diperbarui dan disinkronkan.',
      });
    } catch (err) {
      setSelfFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui password.',
      });
    } finally {
      setSelfChanging(false);
    }
  };

  // ---------------------------------------------------------------------------
  // PDF Slip & Excel Export
  // ---------------------------------------------------------------------------
  const downloadResetSlipPdf = (res: ResetManagedPasswordResult) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a6' });
    const isGuru = res.role === 'guru';

    // Header Background
    doc.setFillColor(16, 112, 70); // Emerald 800
    doc.rect(0, 0, 105, 24, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(madrasahName.toUpperCase(), 52.5, 9, { align: 'center' });
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('BUKTI RESET PASSWORD AKUN PORTAL', 52.5, 16, { align: 'center' });

    // Body content
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('KREDENSIAL LOGIN BARU', 8, 32);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(8, 35, 89, 44, 2, 2, 'S');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Nama Lengkap', 12, 42);
    doc.text('Peran Akun', 12, 49);
    doc.text(isGuru ? 'Username (NIK)' : 'Username (NISN)', 12, 56);
    doc.text('Password Baru', 12, 63);
    doc.text('Tanggal Reset', 12, 70);

    doc.text(':', 38, 42);
    doc.text(':', 38, 49);
    doc.text(':', 38, 56);
    doc.text(':', 38, 63);
    doc.text(':', 38, 70);

    doc.setFont('helvetica', 'bold');
    doc.text(res.fullName.slice(0, 30), 41, 42);
    doc.text(isGuru ? 'Guru / Pendidik' : 'Siswa / Peserta Didik', 41, 49);
    doc.setFont('courier', 'bold');
    doc.setFontSize(9);
    doc.text(res.identifier, 41, 56);
    doc.setTextColor(16, 112, 70);
    doc.text(res.newPassword, 41, 63);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(new Date().toLocaleString('id-ID'), 41, 70);

    // Instructions Box
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(8, 83, 89, 28, 2, 2, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(8, 83, 89, 28, 2, 2, 'S');

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('CARA MASUK PORTAL & UJIAN LMS:', 12, 88);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('1. Buka aplikasi / website Lentera Madrasah.', 12, 93);
    doc.text(
      isGuru ? '2. Klik tab "Guru (NIK)" pada form login portal.' : '2. Klik tab "Siswa (NISN)" pada form login portal.',
      12,
      97
    );
    doc.text('3. Masukkan NIK / NISN dan password baru di atas.', 12, 101);
    doc.text('4. Simpan slip ini dengan aman dan jangan disebarkan.', 12, 105);

    // Footer
    doc.setTextColor(148, 163, 184);
    doc.setFontSize(6.5);
    doc.text('Dicetak otomatis dari Sistem Administrasi Madrasah', 52.5, 120, { align: 'center' });

    doc.save(`Slip_Reset_Password_${res.role.toUpperCase()}_${res.identifier}.pdf`);
  };

  const exportBatchResultsExcel = () => {
    if (!batchResults || batchResults.items.length === 0) return;
    const rows = batchResults.items.map((item, idx) => ({
      No: idx + 1,
      'Nama Siswa': item.fullName,
      'Username (NISN)': item.identifier,
      'Password Baru': item.newPassword,
      'Status Reset': item.authUpdated ? 'Aktif Firebase Auth' : 'Tersimpan Sistem',
      'Tanggal Reset': new Date().toLocaleDateString('id-ID'),
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Reset Password Siswa');
    XLSX.writeFile(wb, `Rekap_Reset_Password_Siswa_${Date.now()}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                Reset & Kelola Password Akun
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Pusat pemulihan, reset darurat, dan pembaruan password untuk akun Guru (NIK), Siswa
                (NISN), serta akun pribadi Anda.
              </p>
            </div>
          </div>

          {/* Quick Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <UserCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              {teacherStats.active} Akun Guru
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Users className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
              {studentStats.active} Akun Siswa
            </span>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('guru')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                activeTab === 'guru'
                  ? 'bg-emerald-700 text-white shadow-sm dark:bg-emerald-600'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              <KeyRound className="h-4 w-4" />
              Password Guru (NIK)
              <span
                className={`ml-1 rounded px-1.5 py-0.5 text-xs ${
                  activeTab === 'guru'
                    ? 'bg-emerald-800 text-white dark:bg-emerald-700'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                {teacherStats.total}
              </span>
            </button>
          )}

          {canManageStudents && (
            <button
              type="button"
              onClick={() => setActiveTab('siswa')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                activeTab === 'siswa'
                  ? 'bg-emerald-700 text-white shadow-sm dark:bg-emerald-600'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              <Users className="h-4 w-4" />
              Password Siswa (NISN)
              <span
                className={`ml-1 rounded px-1.5 py-0.5 text-xs ${
                  activeTab === 'siswa'
                    ? 'bg-emerald-800 text-white dark:bg-emerald-700'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                {studentStats.total}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('sendiri')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition cursor-pointer ${
              activeTab === 'sendiri'
                ? 'bg-emerald-700 text-white shadow-sm dark:bg-emerald-600'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            <Lock className="h-4 w-4" />
            Ganti Password Akun Saya
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: RESET PASSWORD GURU (NIK)                                      */}
      {/* ===================================================================== */}
      {activeTab === 'guru' && isAdmin && (
        <div className="space-y-4">
          {/* Controls Ribbon */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama guru, NIK, atau posisi..."
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <select
                  value={teacherStatusFilter}
                  onChange={(e) =>
                    setTeacherStatusFilter(e.target.value as 'semua' | 'aktif' | 'belum')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="semua">Semua Status Akun</option>
                  <option value="aktif">Sudah Ada Akun NIK ({teacherStats.active})</option>
                  <option value="belum">Belum Ada Akun ({teacherStats.unlinked})</option>
                </select>
              </div>

              <div className="flex items-center justify-end text-xs text-slate-600 dark:text-slate-400">
                Menampilkan <strong className="mx-1 text-slate-900 dark:text-white">{filteredTeachers.length}</strong> dari {teachers.length} guru
              </div>
            </div>
          </div>

          {/* Teacher Accounts Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600 dark:text-slate-300">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-3">No</th>
                    <th scope="col" className="px-4 py-3">Nama Lengkap & Jabatan</th>
                    <th scope="col" className="px-4 py-3">Username (NIK)</th>
                    <th scope="col" className="px-4 py-3">Status Akun</th>
                    <th scope="col" className="px-4 py-3">Keamanan Akun</th>
                    <th scope="col" className="px-4 py-3 text-right">Aksi Reset</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredTeachers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada data guru yang sesuai dengan kriteria pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredTeachers.map((t, idx) => {
                      const cleanNik = normalizeNikUsername(t.nik || t.nuptkNpkPegId || '');
                      const hasAccount = Boolean(
                        t.teacherUid || teacherUsersMap.get(cleanNik.toLowerCase())
                      );

                      return (
                        <tr
                          key={t.id}
                          className="hover:bg-slate-50/80 transition dark:hover:bg-slate-800/40"
                        >
                          <td className="px-4 py-3 text-xs text-slate-500">{idx + 1}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {t.fullName}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {t.position || 'Guru Madrasah'}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {cleanNik || '-'}
                          </td>
                          <td className="px-4 py-3">
                            {hasAccount ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" /> Akun Aktif
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                <AlertCircle className="h-3 w-3" /> Belum Dibuat
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {hasAccount ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Terenkripsi di Server Auth
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                Belum Diatur
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openTeacherResetModal(t)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition cursor-pointer dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              {hasAccount ? 'Ubah Password' : 'Buat Password'}
                            </button>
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

      {/* ===================================================================== */}
      {/* TAB 2: KELOLA & RESET PASSWORD SISWA (NISN)                           */}
      {/* ===================================================================== */}
      {activeTab === 'siswa' && canManageStudents && (
        <div className="space-y-4">
          {/* Role Permission Notice */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
              <div>
                <span className="font-semibold">
                  {isAdmin
                    ? 'Hak Akses Penuh Administrator Madrasah'
                    : availableClasses.length > 0
                    ? `Hak Akses Guru Kelas (${availableClasses.map((c) => c.name).join(', ')})`
                    : 'Hak Akses Guru (Belum Ada Kelas Diampu)'}
                </span>
                <p className="mt-0.5 text-emerald-800/90 dark:text-emerald-300/90">
                  {isAdmin
                    ? 'Anda dapat membuat, mengubah, mereset masal, atau menghapus password login seluruh siswa (NISN).'
                    : availableClasses.length > 0
                    ? 'Anda berwenang penuh untuk membuat, mengubah, mereset, maupun menghapus password login siswa pada kelas yang Anda ampu.'
                    : 'Hubungi Admin Madrasah untuk menetapkan kelas diampu / status Wali Kelas agar dapat mengelola password siswa.'}
                </p>
              </div>
            </div>
            <div className="shrink-0 font-mono text-[11px] font-semibold bg-white/80 dark:bg-slate-900/60 border border-emerald-200 dark:border-emerald-800 rounded-md px-2.5 py-1">
              {studentStats.active}/{studentStats.total} Password Aktif
            </div>
          </div>

          {studentActionBanner && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
                studentActionBanner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {studentActionBanner.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{studentActionBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStudentActionBanner(null)}
                className="rounded p-1 hover:bg-black/5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Controls Ribbon */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama siswa atau NISN..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="semua">Semua Kelas</option>
                  {availableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  value={studentStatusFilter}
                  onChange={(e) =>
                    setStudentStatusFilter(e.target.value as 'semua' | 'aktif' | 'belum')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="semua">Semua Status Akun</option>
                  <option value="aktif">Password Aktif ({studentStats.active})</option>
                  <option value="belum">Belum Ada Password ({studentStats.unlinked})</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
                {studentStats.active > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenBulkClearModal}
                    className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition cursor-pointer dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus Masal
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenBatchModal}
                  disabled={scopedStudents.length === 0}
                  className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-800 transition cursor-pointer disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Atur / Reset 1 Kelas
                </button>
              </div>
            </div>
          </div>

          {/* Student Accounts Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600 dark:text-slate-300">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-3">No</th>
                    <th scope="col" className="px-4 py-3">Nama Siswa</th>
                    <th scope="col" className="px-4 py-3">Kelas</th>
                    <th scope="col" className="px-4 py-3">Username (NISN)</th>
                    <th scope="col" className="px-4 py-3">Status Password</th>
                    <th scope="col" className="px-4 py-3">Keamanan Akun</th>
                    <th scope="col" className="px-4 py-3 text-right">Aksi Kelola Password</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada siswa yang sesuai dengan filter.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((s, idx) => {
                      const cleanNisn = normalizeNisnUsername(s.nisn);
                      const validNisn = isValidNisnUsername(cleanNisn);
                      const hasAccount = Boolean(s.studentUid);
                      const isConfirmingClear = confirmClearStudentId === s.id;
                      const isClearingThis = clearingStudentId === s.id;

                      return (
                        <tr
                          key={s.id}
                          className="hover:bg-slate-50/80 transition dark:hover:bg-slate-800/40"
                        >
                          <td className="px-4 py-3 text-xs text-slate-500">{idx + 1}</td>
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                            {s.fullName}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                            {s.className || '-'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {cleanNisn || '-'}
                          </td>
                          <td className="px-4 py-3">
                            {hasAccount ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" /> Password Aktif
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                <AlertCircle className="h-3 w-3" /> Belum Diatur
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {hasAccount ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Terenkripsi di Server Auth
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                Belum Diatur
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!validNisn ? (
                                <span className="text-[11px] font-medium text-slate-400">
                                  NISN Belum Valid
                                </span>
                              ) : isConfirmingClear ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isClearingThis}
                                    onClick={() => void handleConfirmClearStudent(s)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                                  >
                                    {isClearingThis ? (
                                      <RefreshCw className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Trash2 className="h-3 w-3" />
                                    )}
                                    {isClearingThis ? 'Menghapus...' : 'Ya, Hapus'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isClearingThis}
                                    onClick={() => setConfirmClearStudentId(null)}
                                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openStudentResetModal(s)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition cursor-pointer dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-950"
                                  >
                                    <KeyRound className="h-3.5 w-3.5" />
                                    {hasAccount ? 'Ubah Password' : 'Buat Password'}
                                  </button>
                                  {hasAccount && (
                                    <button
                                      type="button"
                                      title="Hapus Password Siswa"
                                      onClick={() => setConfirmClearStudentId(s.id)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition cursor-pointer dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      Hapus
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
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

      {/* ===================================================================== */}
      {/* TAB 3: GANTI PASSWORD AKUN SAYA                                        */}
      {/* ===================================================================== */}
      {activeTab === 'sendiri' && (
        <div className="mx-auto max-w-xl">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Ganti Password Akun Saya
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Login saat ini: <strong className="text-slate-700 dark:text-slate-300">{profile?.displayName}</strong> ({firebaseUser?.email || '-'})
                </p>
              </div>
            </div>

            {selfFeedback && (
              <div
                className={`mt-4 rounded-lg p-3 text-sm flex items-start gap-2 ${
                  selfFeedback.type === 'success'
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                    : 'border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                }`}
              >
                {selfFeedback.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{selfFeedback.text}</span>
              </div>
            )}

            <form onSubmit={handleSelfChangePassword} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Password Saat Ini
                </label>
                <div className="relative mt-1">
                  <input
                    type={showSelfPw ? 'text' : 'password'}
                    required
                    value={selfOldPw}
                    onChange={(e) => setSelfOldPw(e.target.value)}
                    placeholder="Masukkan password lama Anda"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSelfPw((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showSelfPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Password Baru (Minimal 6 karakter)
                </label>
                <input
                  type={showSelfPw ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={selfNewPw}
                  onChange={(e) => setSelfNewPw(e.target.value)}
                  placeholder="Masukkan password baru"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Konfirmasi Password Baru
                </label>
                <input
                  type={showSelfPw ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={selfConfirmPw}
                  onChange={(e) => setSelfConfirmPw(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={selfChanging}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50 transition dark:bg-emerald-600 dark:hover:bg-emerald-700"
                >
                  {selfChanging ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Memperbarui Password...
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" />
                      Perbarui Password Saya
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL RESET PASSWORD GURU                                             */}
      {/* ===================================================================== */}
      {selectedTeacherForReset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Reset Password Guru (NIK)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedTeacherForReset.fullName} · NIK:{' '}
                    <span className="font-mono font-semibold">
                      {selectedTeacherForReset.nik || selectedTeacherForReset.nuptkNpkPegId}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeacherForReset(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {teacherResetSuccess ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                    Password Guru Berhasil Direset!
                  </div>
                  <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                    {teacherResetSuccess.message}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Username (NIK):
                  </div>
                  <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {teacherResetSuccess.identifier}
                  </div>
                  <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Password Baru:
                  </div>
                  <div className="flex items-center justify-between rounded-md bg-white px-3 py-2 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                    <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                      {teacherResetSuccess.newPassword}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          `Username (NIK): ${teacherResetSuccess.identifier}\nPassword Baru: ${teacherResetSuccess.newPassword}`,
                          'copy-teacher-reset'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {copiedKey === 'copy-teacher-reset' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" /> Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Salin
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => downloadResetSlipPdf(teacherResetSuccess)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition dark:bg-emerald-600 dark:hover:bg-emerald-700"
                  >
                    <Download className="h-4 w-4" />
                    Unduh Slip Reset PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTeacherForReset(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleExecuteTeacherReset} className="mt-4 space-y-4">
                {teacherResetError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{teacherResetError}</span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Password Baru Guru
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setNewTeacherPassword(generateTeacherInitialPassword())}
                        className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Acak Password
                      </button>
                      <span className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => setNewTeacherPassword('Madrasah2026!')}
                        className="text-xs font-semibold text-slate-600 hover:underline dark:text-slate-400"
                      >
                        Standar (Madrasah2026!)
                      </button>
                    </div>
                  </div>

                  <div className="relative mt-1">
                    <input
                      type={showTeacherPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newTeacherPassword}
                      onChange={(e) => setNewTeacherPassword(e.target.value)}
                      placeholder="Masukkan password baru"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 font-mono text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowTeacherPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showTeacherPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                  Password diperbarui langsung di server autentikasi tanpa menyimpan password teks biasa di database. Catat atau salin password baru sebelum menutup jendela ini.
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTeacherForReset(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={resettingTeacher}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 transition dark:bg-emerald-600 dark:hover:bg-emerald-700"
                  >
                    {resettingTeacher ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        Mereset Password...
                      </>
                    ) : (
                      <>
                        <KeyRound className="h-3.5 w-3.5" />
                        Terapkan Reset Password
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL RESET PASSWORD SISWA                                            */}
      {/* ===================================================================== */}
      {selectedStudentForReset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-400">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Reset Password Siswa (NISN)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedStudentForReset.fullName} · {selectedStudentForReset.className} · NISN:{' '}
                    <span className="font-mono font-semibold">{selectedStudentForReset.nisn}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentForReset(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {studentResetSuccess ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                    Password Siswa Berhasil Direset!
                  </div>
                  <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">
                    {studentResetSuccess.message}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Username (NISN):
                  </div>
                  <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {studentResetSuccess.identifier}
                  </div>
                  <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Password Baru:
                  </div>
                  <div className="flex items-center justify-between rounded-md bg-white px-3 py-2 border border-slate-200 dark:border-slate-700 dark:bg-slate-900">
                    <span className="font-mono text-base font-bold text-teal-700 dark:text-teal-400">
                      {studentResetSuccess.newPassword}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          `Nama: ${studentResetSuccess.fullName}\nUsername (NISN): ${studentResetSuccess.identifier}\nPassword Baru: ${studentResetSuccess.newPassword}`,
                          'copy-student-reset'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {copiedKey === 'copy-student-reset' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-teal-600" /> Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Salin
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => downloadResetSlipPdf(studentResetSuccess)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition dark:bg-teal-600 dark:hover:bg-teal-700"
                  >
                    <Download className="h-4 w-4" />
                    Unduh Slip Reset PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStudentForReset(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleExecuteStudentReset} className="mt-4 space-y-4">
                {studentResetError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{studentResetError}</span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Password Baru Siswa
                    </label>
                    <button
                      type="button"
                      onClick={() => setNewStudentPassword(generateStudentInitialPassword())}
                      className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                    >
                      Acak Password Baru
                    </button>
                  </div>

                  <div className="relative mt-1">
                    <input
                      type={showStudentPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newStudentPassword}
                      onChange={(e) => setNewStudentPassword(e.target.value)}
                      placeholder="Masukkan password baru siswa"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 font-mono text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowStudentPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showStudentPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-[11px] text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-300">
                  Password diperbarui langsung di server autentikasi tanpa menyimpan password teks biasa di database. Catat atau unduh slip PDF setelah disimpan.
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedStudentForReset(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={resettingStudent}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition dark:bg-teal-600 dark:hover:bg-teal-700"
                  >
                    {resettingStudent ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        Mereset Password...
                      </>
                    ) : (
                      <>
                        <KeyRound className="h-3.5 w-3.5" />
                        Terapkan Reset Password
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL RESET BATCH 1 KELAS                                              */}
      {/* ===================================================================== */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-400">
                  <RefreshCw className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Reset Password Siswa 1 Kelas Sekaligus
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Perbarui seluruh password siswa di kelas yang dipilih untuk kebutuhan awal semester atau pemulihan masal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {batchResults ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                    Reset Password Masal Selesai!
                  </div>
                  <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">
                    Berhasil mereset <strong>{batchResults.successCount}</strong> siswa.
                    {batchResults.failedCount > 0 && ` (${batchResults.failedCount} gagal).`}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={exportBatchResultsExcel}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition dark:bg-teal-600 dark:hover:bg-teal-700"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    Unduh Rekap Password (Excel)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleExecuteBatchReset} className="mt-4 space-y-4">
                {batchError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{batchError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Pilih Kelas Target
                  </label>
                  <select
                    required
                    value={batchClassTarget}
                    onChange={(e) => setBatchClassTarget(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {availableClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    {availableClasses.length > 1 && (
                      <option value="SEMUA_KELAS">
                        Semua Kelas Akses Saya ({scopedStudents.length} Siswa)
                      </option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Metode Password Baru
                  </label>
                  <div className="mt-2 space-y-2">
                    <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="radio"
                        name="batch_pw_mode"
                        value="random"
                        checked={batchPasswordMode === 'random'}
                        onChange={() => setBatchPasswordMode('random')}
                        className="text-teal-600 focus:ring-teal-500"
                      />
                      <span>Acak Unik Tiap Siswa (Sangat Aman · 8 karakter unik)</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="radio"
                        name="batch_pw_mode"
                        value="uniform"
                        checked={batchPasswordMode === 'uniform'}
                        onChange={() => setBatchPasswordMode('uniform')}
                        className="text-teal-600 focus:ring-teal-500"
                      />
                      <span>Password Seragam 1 Kelas (Praktis dibagikan guru kelas)</span>
                    </label>
                  </div>
                </div>

                {batchPasswordMode === 'uniform' && (
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Password Seragam (Minimal 6 karakter)
                      </label>
                      <button
                        type="button"
                        onClick={() => setBatchUniformPassword(generateStudentInitialPassword())}
                        className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                      >
                        Acak Password
                      </button>
                    </div>

                    <div className="relative mt-1">
                      <input
                        type={showBatchUniformPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={batchUniformPassword}
                        onChange={(e) => setBatchUniformPassword(e.target.value)}
                        placeholder="Contoh: Madrasah2026!"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 font-mono text-sm text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBatchUniformPassword((p) => !p)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showBatchUniformPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setBatchModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={batchResetting}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition dark:bg-teal-600 dark:hover:bg-teal-700"
                  >
                    {batchResetting ? (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        Memproses Batch...
                      </>
                    ) : (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Mulai Reset 1 Kelas
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL KONFIRMASI HAPUS PASSWORD SISWA MASAL                           */}
      {/* ===================================================================== */}
      {bulkClearModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Hapus Password Siswa Masal
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Cabut password lama agar dapat dibuat ulang oleh Admin atau Guru.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkClearing}
                onClick={() => setBulkClearModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                Setelah dihapus, siswa tidak lagi dapat masuk menggunakan password lamanya sampai
                Admin atau Guru menetapkan password baru.
              </div>

              <div className="space-y-2">
                {selectedClassId !== 'semua' && (
                  <label className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs cursor-pointer hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
                    <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        name="bulk_clear_scope"
                        checked={bulkClearScope === 'filtered'}
                        onChange={() => setBulkClearScope('filtered')}
                        className="text-rose-600 focus:ring-rose-500"
                      />
                      Kelas yang Dipilih di Filter
                    </span>
                    <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                      {activeStudentsInSelectedClass.length} Akun
                    </span>
                  </label>
                )}

                <label className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs cursor-pointer hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
                  <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                    <input
                      type="radio"
                      name="bulk_clear_scope"
                      checked={bulkClearScope === 'all'}
                      onChange={() => setBulkClearScope('all')}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    {isAdmin ? 'Seluruh Siswa di Madrasah' : 'Semua Siswa di Kelas Diampu'}
                  </span>
                  <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                    {activeStudentsAllScoped.length} Akun
                  </span>
                </label>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkClearing}
                onClick={() => setBulkClearModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:text-slate-300"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  bulkClearing ||
                  (bulkClearScope === 'filtered'
                    ? activeStudentsInSelectedClass.length === 0
                    : activeStudentsAllScoped.length === 0)
                }
                onClick={() => void handleExecuteBulkClear()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {bulkClearing ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Menghapus...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus Password Sekarang
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
