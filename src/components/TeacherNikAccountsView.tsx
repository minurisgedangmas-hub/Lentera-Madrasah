import { FormEvent, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  extractNikFromAuthEmail,
  generateTeacherInitialPassword,
  isNikAuthEmail,
  isValidNikUsername,
  LIMITS,
  normalizeNikUsername,
} from '../lib/validation';
import {
  ProvisionedTeacherCredential,
  provisionTeacherNikAccount,
  provisionTeacherNikAccountsBatch,
  ProvisionTeacherBatchFailure,
  updateTeacherAssignedClasses,
} from '../services/schoolService';
import {
  SchoolClass,
  TeacherGender,
  TeacherRecord,
  UserProfile,
} from '../types/school';

interface TeacherNikAccountsViewProps {
  teachers: TeacherRecord[];
  classes: SchoolClass[];
  allUsers: UserProfile[];
  madrasahName?: string;
  initialTeacher?: TeacherRecord | null;
  onClearInitialTeacher?: () => void;
}

const MI_GRADE_ORDER: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
};

export function TeacherNikAccountsView({
  teachers,
  classes,
  allUsers,
  madrasahName = 'Madrasah Ibtidaiyah',
  initialTeacher = null,
  onClearInitialTeacher,
}: TeacherNikAccountsViewProps) {
  const { firebaseUser } = useAuth();

  // Create Form State
  const [sourceMode, setSourceMode] = useState<'directory' | 'new'>('directory');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [fullName, setFullName] = useState('');
  const [nikInput, setNikInput] = useState('');
  const [gender, setGender] = useState<TeacherGender>('Laki-laki');
  const [position, setPosition] = useState('Guru Kelas');
  const [phone, setPhone] = useState('');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [setAsHomeroom, setSetAsHomeroom] = useState(true);
  const [password, setPassword] = useState(() => generateTeacherInitialPassword());
  const [showPassword, setShowPassword] = useState(true);
  const [creatingSingle, setCreatingSingle] = useState(false);

  // Batch Mode State
  const [showBatchPanel, setShowBatchPanel] = useState(false);
  const [batchSelectedTeacherIds, setBatchSelectedTeacherIds] = useState<string[]>([]);
  const [batchClassMap, setBatchClassMap] = useState<Record<string, string>>({});
  const [batchHomeroom, setBatchHomeroom] = useState(true);
  const [batchPasswordMode, setBatchPasswordMode] = useState<'random' | 'uniform'>('random');
  const [batchUniformPassword, setBatchUniformPassword] = useState(() =>
    generateTeacherInitialPassword()
  );
  const [creatingBatch, setCreatingBatch] = useState(false);

  // Active Teacher Accounts Table & Edit Class Access Modal
  const [accountSearch, setAccountSearch] = useState('');
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editClassIds, setEditClassIds] = useState<string[]>([]);
  const [editSetAsHomeroom, setEditSetAsHomeroom] = useState(false);
  const [savingClassEdit, setSavingClassEdit] = useState(false);

  // Result Cards & Feedback
  const [createdCredentials, setCreatedCredentials] = useState<ProvisionedTeacherCredential[]>([]);
  const [failedItems, setFailedItems] = useState<ProvisionTeacherBatchFailure[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const sortedClasses = useMemo(() => {
    return [...classes].sort((a, b) => {
      const ga = MI_GRADE_ORDER[a.gradeLevel] ?? 99;
      const gb = MI_GRADE_ORDER[b.gradeLevel] ?? 99;
      return ga !== gb ? ga - gb : a.name.localeCompare(b.name, 'id-ID');
    });
  }, [classes]);

  const classMap = useMemo(() => new Map(sortedClasses.map((c) => [c.id, c])), [sortedClasses]);

  const teacherUsers = useMemo(() => {
    return allUsers
      .filter((u) => u.role === 'guru')
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id-ID'));
  }, [allUsers]);

  const nikAccountCount = useMemo(
    () => teacherUsers.filter((u) => isNikAuthEmail(u.email)).length,
    [teacherUsers]
  );

  const unassignedClassesCount = useMemo(
    () =>
      classes.filter((c) => !c.homeroomTeacherUid || c.homeroomTeacherUid === 'unassigned').length,
    [classes]
  );

  const directoryCandidatesWithoutAccount = useMemo(() => {
    const linkedUids = new Set(teacherUsers.map((u) => u.uid));
    return teachers.filter((t) => {
      if (t.teacherUid && linkedUids.has(t.teacherUid)) return false;
      return isValidNikUsername(t.nik || '');
    });
  }, [teachers, teacherUsers]);

  const selectedDirectoryTeacher = useMemo(
    () => teachers.find((t) => t.id === selectedTeacherId) || null,
    [teachers, selectedTeacherId]
  );

  // Sync initialTeacher trigger from Direktori table
  useEffect(() => {
    if (!initialTeacher) return;
    setSourceMode('directory');
    setSelectedTeacherId(initialTeacher.id);
    setFullName(initialTeacher.fullName);
    setNikInput(initialTeacher.nik || '');
    setPosition(initialTeacher.position || 'Guru Kelas');
    setPassword(generateTeacherInitialPassword());

    // Auto-select matching class if position mentions a class name
    const posLower = initialTeacher.position.toLowerCase();
    const matchedClass = sortedClasses.find((c) => posLower.includes(c.name.toLowerCase()));
    if (matchedClass) {
      setSelectedClassIds([matchedClass.id]);
    } else if (sortedClasses.length > 0 && selectedClassIds.length === 0) {
      setSelectedClassIds([sortedClasses[0].id]);
    }
  }, [initialTeacher, sortedClasses]);

  // Pre-fill default directory selection if empty
  useEffect(() => {
    if (sourceMode === 'directory' && !selectedTeacherId && teachers.length > 0 && !initialTeacher) {
      const first = teachers.find((t) => !t.teacherUid) || teachers[0];
      setSelectedTeacherId(first.id);
      setFullName(first.fullName);
      setNikInput(first.nik || '');
      setPosition(first.position || 'Guru Kelas');
    }
  }, [sourceMode, teachers, selectedTeacherId, initialTeacher]);

  // Pre-populate batch mapping
  useEffect(() => {
    if (sortedClasses.length === 0) return;
    setBatchClassMap((prev) => {
      const next = { ...prev };
      for (const t of directoryCandidatesWithoutAccount) {
        if (!next[t.id]) {
          const posLower = t.position.toLowerCase();
          const matched = sortedClasses.find((c) => posLower.includes(c.name.toLowerCase()));
          next[t.id] = matched ? matched.id : sortedClasses[0].id;
        }
      }
      return next;
    });
  }, [directoryCandidatesWithoutAccount, sortedClasses]);

  const handleSelectDirectoryTeacher = (tid: string) => {
    setSelectedTeacherId(tid);
    const found = teachers.find((t) => t.id === tid);
    if (found) {
      setFullName(found.fullName);
      setNikInput(found.nik || '');
      setPosition(found.position || 'Guru Kelas');
      const posLower = found.position.toLowerCase();
      const matched = sortedClasses.find((c) => posLower.includes(c.name.toLowerCase()));
      if (matched) {
        setSelectedClassIds([matched.id]);
      }
    }
  };

  const toggleClassId = (cid: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid]
    );
  };

  const handleCreateSingleAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFeedback(null);
    setFailedItems([]);

    const cleanNik = normalizeNikUsername(nikInput);
    if (!isValidNikUsername(cleanNik)) {
      setFeedback({
        type: 'error',
        text: 'NIK guru minimal 4 karakter huruf/angka (boleh tanpa spasi atau menggunakan tanda hubung).',
      });
      return;
    }

    const effectiveName =
      sourceMode === 'directory' && selectedDirectoryTeacher
        ? selectedDirectoryTeacher.fullName
        : fullName.trim();

    if (effectiveName.length < 2) {
      setFeedback({ type: 'error', text: 'Nama lengkap guru minimal 2 karakter.' });
      return;
    }

    if (selectedClassIds.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Pilih minimal 1 kelas yang diampu guru agar batasan akses kelas berfungsi.',
      });
      return;
    }

    if (password.trim().length < 6) {
      setFeedback({ type: 'error', text: 'Password awal guru minimal 6 karakter.' });
      return;
    }

    setCreatingSingle(true);
    try {
      const cred = await provisionTeacherNikAccount({
        teacher: sourceMode === 'directory' ? selectedDirectoryTeacher || undefined : undefined,
        fullName: effectiveName,
        nik: cleanNik,
        position: position.trim() || 'Guru Kelas',
        gender,
        phone: phone.trim(),
        nextOrderNo: teachers.length + 1,
        password: password.trim(),
        classIds: selectedClassIds,
        classes: sortedClasses,
        setAsHomeroom,
        actorUid: firebaseUser.uid,
      });

      setCreatedCredentials((prev) => [
        cred,
        ...prev.filter((item) => item.teacherUid !== cred.teacherUid),
      ]);
      setFeedback({
        type: 'success',
        text: `Akun login guru (NIK: ${cred.nik}) untuk "${cred.fullName}" berhasil dibuat dengan akses kelas: ${cred.classNames.join(', ')}.`,
      });
      setPassword(generateTeacherInitialPassword());
      if (sourceMode === 'new') {
        setFullName('');
        setNikInput('');
        setPhone('');
      }
      if (onClearInitialTeacher) onClearInitialTeacher();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat akun login guru.',
      });
    } finally {
      setCreatingSingle(false);
    }
  };

  const handleToggleBatchTeacher = (tid: string) => {
    setBatchSelectedTeacherIds((prev) =>
      prev.includes(tid) ? prev.filter((id) => id !== tid) : [...prev, tid]
    );
  };

  const handleRunBatchProvision = async () => {
    if (!firebaseUser) return;
    setFeedback(null);
    setFailedItems([]);

    const targets = directoryCandidatesWithoutAccount.filter((t) =>
      batchSelectedTeacherIds.includes(t.id)
    );
    if (targets.length === 0) {
      setFeedback({ type: 'error', text: 'Pilih minimal 1 guru dari daftar massal.' });
      return;
    }
    if (batchPasswordMode === 'uniform' && batchUniformPassword.trim().length < 6) {
      setFeedback({ type: 'error', text: 'Password seragam minimal 6 karakter.' });
      return;
    }

    const entries = targets
      .map((t) => ({
        teacher: t,
        classIds: batchClassMap[t.id] ? [batchClassMap[t.id]] : [],
        setAsHomeroom: batchHomeroom,
      }))
      .filter((item) => item.classIds.length > 0);

    if (entries.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Pastikan setiap guru terpilih sudah memiliki kelas yang dipilih.',
      });
      return;
    }

    setCreatingBatch(true);
    try {
      const result = await provisionTeacherNikAccountsBatch({
        entries,
        classes: sortedClasses,
        passwordMode: batchPasswordMode,
        uniformPassword: batchUniformPassword.trim(),
        actorUid: firebaseUser.uid,
      });

      if (result.created.length > 0) {
        setCreatedCredentials((prev) => {
          const map = new Map(prev.map((c) => [c.teacherUid, c]));
          for (const c of result.created) map.set(c.teacherUid, c);
          return Array.from(map.values());
        });
      }
      setFailedItems(result.failed);
      setBatchSelectedTeacherIds([]);

      if (result.created.length > 0) {
        setFeedback({
          type: 'success',
          text: `${result.created.length} akun guru (NIK) berhasil dibuat.${
            result.failed.length > 0 ? ` (${result.failed.length} gagal diproses)` : ''
          }`,
        });
      } else if (result.failed.length > 0) {
        setFeedback({ type: 'error', text: result.failed[0].reason });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses pembuatan akun guru massal.',
      });
    } finally {
      setCreatingBatch(false);
    }
  };

  const handleCopyCredential = async (cred: ProvisionedTeacherCredential) => {
    const text = `Kartu Login Guru ${madrasahName}\nNama: ${cred.fullName}\nKelas Diampu: ${cred.classNames.join(
      ', '
    )}\nUsername (NIK): ${cred.nik}\nPassword Awal: ${cred.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(cred.teacherUid);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleExportCredentialsExcel = () => {
    if (createdCredentials.length === 0) return;
    const rows = createdCredentials.map((c, idx) => ({
      No: idx + 1,
      'Nama Guru': c.fullName,
      'Username (NIK)': c.nik,
      'Kelas Diampu': c.classNames.join(', '),
      'Status Wali Kelas': c.isHomeroom ? 'Ya (Wali Kelas)' : 'Guru Kelas/Mapel',
      'Password Awal': c.password,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 6 }, { wch: 30 }, { wch: 22 }, { wch: 22 }, { wch: 18 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Akun Guru NIK');
    XLSX.writeFile(wb, `Akun_Login_NIK_Guru_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleDownloadCardsPdf = () => {
    if (createdCredentials.length === 0) return;
    const pdfDoc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = 210;
    const marginX = 12;
    const marginY = 12;
    const gapX = 6;
    const gapY = 6;
    const cardW = (pageW - marginX * 2 - gapX) / 2;
    const cardH = 62;

    createdCredentials.forEach((cred, index) => {
      const posInPage = index % 8;
      if (index > 0 && posInPage === 0) {
        pdfDoc.addPage();
      }
      const col = posInPage % 2;
      const row = Math.floor(posInPage / 2);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      pdfDoc.setDrawColor(6, 78, 59);
      pdfDoc.setLineWidth(0.4);
      pdfDoc.roundedRect(x, y, cardW, cardH, 2.5, 2.5);

      pdfDoc.setFillColor(6, 44, 33);
      pdfDoc.rect(x, y, cardW, 12, 'F');
      pdfDoc.setTextColor(243, 216, 139);
      pdfDoc.setFont('helvetica', 'bold');
      pdfDoc.setFontSize(8);
      pdfDoc.text('KARTU LOGIN PORTAL GURU & LMS', x + 4, y + 5.2);
      pdfDoc.setTextColor(255, 255, 255);
      pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.setFontSize(7.5);
      pdfDoc.text(madrasahName.slice(0, 42), x + 4, y + 9.5);

      pdfDoc.setTextColor(15, 23, 42);
      pdfDoc.setFont('helvetica', 'bold');
      pdfDoc.setFontSize(10);
      pdfDoc.text(cred.fullName.slice(0, 32), x + 4, y + 19);

      pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.setFontSize(8);
      pdfDoc.setTextColor(71, 85, 105);
      pdfDoc.text(
        `Kelas Diampu: ${cred.classNames.join(', ').slice(0, 36)}`,
        x + 4,
        y + 24.5
      );

      pdfDoc.setFillColor(245, 243, 236);
      pdfDoc.setDrawColor(212, 207, 194);
      pdfDoc.roundedRect(x + 4, y + 28, cardW - 8, 22, 1.5, 1.5, 'FD');

      pdfDoc.setFontSize(8);
      pdfDoc.setTextColor(71, 85, 105);
      pdfDoc.text('Username (NIK):', x + 7, y + 35);
      pdfDoc.setFont('courier', 'bold');
      pdfDoc.setFontSize(10);
      pdfDoc.setTextColor(6, 78, 59);
      pdfDoc.text(cred.nik.slice(0, 22), x + 36, y + 35);

      pdfDoc.setFont('helvetica', 'normal');
      pdfDoc.setFontSize(8);
      pdfDoc.setTextColor(71, 85, 105);
      pdfDoc.text('Password:', x + 7, y + 43.5);
      pdfDoc.setFont('courier', 'bold');
      pdfDoc.setFontSize(10.5);
      pdfDoc.setTextColor(15, 23, 42);
      pdfDoc.text(cred.password, x + 36, y + 43.5);

      pdfDoc.setFont('helvetica', 'italic');
      pdfDoc.setFontSize(7);
      pdfDoc.setTextColor(100, 116, 139);
      pdfDoc.text(
        'Login melalui tab "Guru (NIK)" · Segera ganti password setelah masuk',
        x + 4,
        y + 56.5
      );
    });

    pdfDoc.save(`Kartu_Login_Guru_NIK_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const openEditClassModal = (user: UserProfile) => {
    setEditingUser(user);
    const derivedHomeroomIds = sortedClasses
      .filter((c) => c.homeroomTeacherUid === user.uid)
      .map((c) => c.id);
    setEditClassIds(Array.from(new Set([...(user.classIds || []), ...derivedHomeroomIds])));
    setEditSetAsHomeroom(derivedHomeroomIds.length > 0);
  };

  const handleSaveClassAssignment = async () => {
    if (!editingUser) return;
    setSavingClassEdit(true);
    setFeedback(null);
    try {
      const linkedTeacher = teachers.find(
        (t) =>
          t.teacherUid === editingUser.uid ||
          t.fullName.trim().toLowerCase() === editingUser.displayName.trim().toLowerCase()
      );
      await updateTeacherAssignedClasses({
        user: editingUser,
        classes: sortedClasses,
        newClassIds: editClassIds,
        teacherRecord: linkedTeacher,
        setAsHomeroom: editSetAsHomeroom,
      });
      setFeedback({
        type: 'success',
        text: `Akses kelas untuk "${editingUser.displayName}" berhasil diperbarui.`,
      });
      setEditingUser(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui kelas diampu guru.',
      });
    } finally {
      setSavingClassEdit(false);
    }
  };

  const filteredTeacherUsers = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return teacherUsers;
    return teacherUsers.filter((u) => {
      const nikLabel = extractNikFromAuthEmail(u.email) || '';
      const classLabel = (u.classIds || [])
        .map((cid) => classMap.get(cid)?.name || '')
        .join(' ')
        .toLowerCase();
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        nikLabel.toLowerCase().includes(q) ||
        classLabel.includes(q)
      );
    });
  }, [teacherUsers, accountSearch, classMap]);

  return (
    <div className="space-y-6">
      {/* Banner Header */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F3D88B]">
            Submenu Data Guru · Login NIK &amp; Isolasi Kelas
          </p>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
            Akun Login Guru (NIK) &amp; Hak Akses Kelas
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Buat akun login guru menggunakan NIK dan tetapkan kelas yang diampu. Guru hanya dapat mengakses data siswa, pantau absensi, nilai, BK, dan Ujian CBT pada kelas yang diampunya.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {directoryCandidatesWithoutAccount.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBatchPanel((prev) => !prev)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-medium hover:bg-[#104A39] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Users className="w-4 h-4 text-[#F3D88B]" />
              <span>
                {showBatchPanel
                  ? 'Tutup Generate Massal'
                  : `Generate Massal (${directoryCandidatesWithoutAccount.length})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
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

      {/* 4-Column KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Akun Guru (NIK) Aktif</p>
          <p className="font-mono text-2xl font-bold text-[#064E3B] tabular-nums mt-1.5">
            {nikAccountCount} Akun
          </p>
          <p className="text-xs text-slate-500 mt-1">Login via tab Guru (NIK)</p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Akun Guru Portal</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
            {teacherUsers.length} Akun
          </p>
          <p className="text-xs text-slate-500 mt-1">NIK + akun Google guru</p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Guru Direktori</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
            {teachers.length} Guru
          </p>
          <p className="text-xs text-slate-500 mt-1">Tercatat di kepegawaian MI</p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Kelas Belum Ada Wali</p>
          <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1.5">
            {unassignedClassesCount} Kelas
          </p>
          <p className="text-xs text-slate-500 mt-1">Dari {sortedClasses.length} rombel aktif</p>
        </div>
      </div>

      {/* Warning if no classes exist yet */}
      {sortedClasses.length === 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-semibold">Belum Ada Rombel / Kelas Terdaftar</p>
            <p className="text-xs mt-0.5">
              Buat kelas MI terlebih dahulu di submenu <strong>Pengaturan Wali Kelas</strong> atau melalui impor data siswa sebelum membuat akun guru agar kelas dapat dipilih.
            </p>
          </div>
        </div>
      )}

      {/* Batch Provisioning Panel */}
      {showBatchPanel && directoryCandidatesWithoutAccount.length > 0 && (
        <div className="bg-[#FCFBF8] border border-emerald-800/30 rounded-xl overflow-hidden">
          <div className="px-6 py-4 bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#F3D88B]">Pembuatan Akun Massal</p>
              <h2 className="font-display text-base font-bold">
                Guru di Direktori dengan NIK Valid ({directoryCandidatesWithoutAccount.length} Guru)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowBatchPanel(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-xs font-medium text-[#FAF8F2] hover:bg-[#104A39] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#F5F3EC] p-4 rounded-xl border border-[#EAE6DB]">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mode Password Awal
                </label>
                <select
                  value={batchPasswordMode}
                  onChange={(e) => setBatchPasswordMode(e.target.value as 'random' | 'uniform')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                >
                  <option value="random">Acak Unik per Guru (Disarankan)</option>
                  <option value="uniform">Satu Password Awal Seragam</option>
                </select>
              </div>
              {batchPasswordMode === 'uniform' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password Seragam (min. 6 karakter)
                  </label>
                  <input
                    type="text"
                    value={batchUniformPassword}
                    onChange={(e) => setBatchUniformPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                  />
                </div>
              )}
              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={batchHomeroom}
                    onChange={(e) => setBatchHomeroom(e.target.checked)}
                    className="rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
                  />
                  <span>Tetapkan sekaligus sebagai Wali Kelas di kelas terpilih</span>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#EAE6DB] rounded-xl">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#F5F3EC] border-b border-[#EAE6DB] text-slate-700 font-semibold">
                    <th className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={
                          directoryCandidatesWithoutAccount.length > 0 &&
                          directoryCandidatesWithoutAccount.every((t) =>
                            batchSelectedTeacherIds.includes(t.id)
                          )
                        }
                        onChange={() => {
                          if (
                            directoryCandidatesWithoutAccount.every((t) =>
                              batchSelectedTeacherIds.includes(t.id)
                            )
                          ) {
                            setBatchSelectedTeacherIds([]);
                          } else {
                            setBatchSelectedTeacherIds(
                              directoryCandidatesWithoutAccount.map((t) => t.id)
                            );
                          }
                        }}
                        className="rounded border-slate-300 text-[#064E3B]"
                      />
                    </th>
                    <th className="px-3 py-2.5">Nama Guru</th>
                    <th className="px-3 py-2.5">NIK (Username)</th>
                    <th className="px-3 py-2.5">Jabatan</th>
                    <th className="px-3 py-2.5">Kelas Diampu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2]">
                  {directoryCandidatesWithoutAccount.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F5F3EC]/60">
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={batchSelectedTeacherIds.includes(t.id)}
                          onChange={() => handleToggleBatchTeacher(t.id)}
                          className="rounded border-slate-300 text-[#064E3B]"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {t.fullName}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-[#064E3B] font-bold whitespace-nowrap">
                        {normalizeNikUsername(t.nik || '')}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{t.position}</td>
                      <td className="px-3 py-2.5 min-w-[180px]">
                        <select
                          value={batchClassMap[t.id] || ''}
                          onChange={(e) =>
                            setBatchClassMap((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                        >
                          {sortedClasses.length === 0 && <option value="">Belum ada kelas</option>}
                          {sortedClasses.map((cls) => (
                            <option key={cls.id} value={cls.id}>
                              Kelas {cls.name} (Tingkat {cls.gradeLevel})
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={
                  creatingBatch || batchSelectedTeacherIds.length === 0 || sortedClasses.length === 0
                }
                onClick={() => void handleRunBatchProvision()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-semibold hover:bg-[#04392B] disabled:opacity-50 cursor-pointer"
              >
                {creatingBatch ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memproses {batchSelectedTeacherIds.length} Akun...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" />
                    <span>Buat {batchSelectedTeacherIds.length} Akun Guru Terpilih</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Creation Form Card */}
      <form
        onSubmit={handleCreateSingleAccount}
        className="bg-[#FCFBF8] border border-[#D8D3C6] rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#064E3B]" />
              <span>Buat Akun Guru Menggunakan NIK</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Pilih guru dari Direktori Data Guru atau buat data guru baru, lalu tetapkan kelas yang diampu.
            </p>
          </div>

          <div className="inline-flex rounded-lg bg-white border border-[#D4CFC2] p-0.5">
            <button
              type="button"
              onClick={() => setSourceMode('directory')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                sourceMode === 'directory'
                  ? 'bg-[#064E3B] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dari Direktori Guru ({teachers.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('new');
                if (onClearInitialTeacher) onClearInitialTeacher();
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                sourceMode === 'new'
                  ? 'bg-[#064E3B] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Guru Baru + Akun
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sourceMode === 'directory' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pilih Guru dari Direktori <span className="text-red-600">*</span>
                </label>
                <select
                  value={selectedTeacherId}
                  onChange={(e) => handleSelectDirectoryTeacher(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
                >
                  {teachers.length === 0 ? (
                    <option value="">Direktori guru masih kosong</option>
                  ) : (
                    teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} — {t.position}
                        {t.teacherUid ? ' (Sudah punya akun)' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Lengkap &amp; Gelar <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.DISPLAY_NAME_MAX}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Ustadz Ahmad Fauzi, S.Pd."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                NIK (Username Login Guru) <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={LIMITS.NIK_MAX}
                value={nikInput}
                onChange={(e) => setNikInput(e.target.value)}
                placeholder="Contoh: 3275011205900001"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
              />
              {nikInput.trim().length > 0 && (
                <p className="text-[11px] text-slate-500 mt-1 font-mono">
                  Username login:{' '}
                  <span className="font-bold text-[#064E3B]">
                    {normalizeNikUsername(nikInput) || '-'}
                  </span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password Awal <span className="text-red-600">*</span>
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-3.5 pr-9 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Tampilkan password"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPassword(generateTeacherInitialPassword())}
                  title="Buat password acak baru"
                  className="p-2.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {sourceMode === 'new' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Jenis Kelamin
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as TeacherGender)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Jabatan
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.TEACHER_POSITION_MAX}
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    placeholder="Wali Kelas 1 A / Guru Kelas"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    No. HP / WhatsApp (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.TEACHER_PHONE_MAX}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="081234567890"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                  />
                </div>
              </>
            )}
          </div>

          {/* Class Scope Multi-Selection */}
          <div className="bg-[#F5F3EC] border border-[#EAE6DB] rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Pilih Kelas yang Diampu Guru <span className="text-red-600">*</span>
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Guru hanya akan melihat data siswa, pantau absensi, nilai, BK, dan Ujian CBT pada kelas yang dicentang.
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-[#064E3B] whitespace-nowrap">
                {selectedClassIds.length} kelas dipilih
              </span>
            </div>

            {sortedClasses.length === 0 ? (
              <p className="text-xs text-amber-800">Belum ada kelas terdaftar di madrasah.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {sortedClasses.map((cls) => {
                  const active = selectedClassIds.includes(cls.id);
                  return (
                    <label
                      key={cls.id}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#064E3B] border-[#064E3B] text-white'
                          : 'bg-white border-[#D4CFC2] text-slate-700 hover:bg-emerald-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleClassId(cls.id)}
                        className="sr-only"
                      />
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                          active ? 'bg-white text-[#064E3B] border-white' : 'border-slate-300 bg-white'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                      <span className="truncate">Kelas {cls.name}</span>
                    </label>
                  );
                })}
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={setAsHomeroom}
                onChange={(e) => setSetAsHomeroom(e.target.checked)}
                className="rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
              />
              <span>
                Tetapkan guru ini sekaligus sebagai <strong>Wali Kelas</strong> pada kelas yang dipilih
              </span>
            </label>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#F5F3EC] border-t border-[#EAE6DB] flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={creatingSingle || sortedClasses.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-semibold hover:bg-[#04392B] transition-colors cursor-pointer disabled:opacity-50"
          >
            {creatingSingle ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Membuat Akun...</span>
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" />
                <span>Buat &amp; Aktifkan Akun Guru</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Created Credentials & Export Panel */}
      {createdCredentials.length > 0 && (
        <div className="bg-[#FCFBF8] border border-emerald-700/30 rounded-xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 bg-emerald-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#F3D88B]">
                Kredensial Baru Siap Dibagikan
              </p>
              <h3 className="font-display text-base font-bold">
                {createdCredentials.length} Kartu Login Guru (NIK)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCredentialsExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#F3D88B]" />
                <span>Ekspor Excel</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCardsPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4A74A] hover:bg-[#DFB763] text-[#062C21] text-xs font-bold cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Unduh Kartu Login (PDF)</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-[#F5F3EC] border-b border-[#EAE6DB] text-slate-700 font-semibold">
                  <th className="px-4 py-2.5">Nama Guru</th>
                  <th className="px-4 py-2.5">Username (NIK)</th>
                  <th className="px-4 py-2.5">Kelas Diampu</th>
                  <th className="px-4 py-2.5">Password Awal</th>
                  <th className="px-4 py-2.5 text-right">Salin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {createdCredentials.map((cred) => (
                  <tr key={cred.teacherUid} className="hover:bg-[#F5F3EC]/60">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {cred.fullName}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-[#064E3B] whitespace-nowrap">
                      {cred.nik}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      <span className="font-medium">{cred.classNames.join(', ')}</span>
                      {cred.isHomeroom && (
                        <span className="ml-2 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          Wali Kelas
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {cred.password}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleCopyCredential(cred)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 hover:bg-emerald-50 cursor-pointer"
                      >
                        {copiedKey === cred.teacherUid ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            <span className="text-emerald-700">Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {failedItems.length > 0 && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
          <p className="font-bold">Sebagian akun gagal diproses:</p>
          {failedItems.map((f) => (
            <p key={f.teacherId}>
              • {f.fullName} (NIK {f.nik}): {f.reason}
            </p>
          ))}
        </div>
      )}

      {/* Active Teacher Accounts Table */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
        <div className="px-5 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
            <h2 className="text-base font-semibold text-slate-900">
              Daftar Akun Guru &amp; Kelas yang Diampu ({teacherUsers.length})
            </h2>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={accountSearch}
              onChange={(e) => setAccountSearch(e.target.value)}
              placeholder="Cari nama guru, NIK, atau kelas..."
              className="pl-9 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 w-64"
            />
          </div>
        </div>

        {teacherUsers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada akun portal guru yang aktif. Gunakan formulir di atas untuk membuat akun guru menggunakan NIK.
          </div>
        ) : filteredTeacherUsers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Tidak ada akun guru yang cocok dengan pencarian &ldquo;{accountSearch}&rdquo;.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-[#FAF9F5] border-b border-[#EAE6DB] text-slate-600 text-xs font-semibold">
                  <th className="px-4 py-3">Nama Guru</th>
                  <th className="px-4 py-3">Login (NIK / Email)</th>
                  <th className="px-4 py-3">Metode Login</th>
                  <th className="px-4 py-3">Kelas Diampu (Hak Akses)</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {filteredTeacherUsers.map((u) => {
                  const isNik = isNikAuthEmail(u.email);
                  const nikVal = extractNikFromAuthEmail(u.email);
                  const homeroomClasses = sortedClasses.filter(
                    (c) => c.homeroomTeacherUid === u.uid
                  );
                  const allAssignedIds = Array.from(
                    new Set([...(u.classIds || []), ...homeroomClasses.map((c) => c.id)])
                  );
                  const assignedClasses = allAssignedIds
                    .map((cid) => classMap.get(cid))
                    .filter((c): c is SchoolClass => Boolean(c));

                  return (
                    <tr key={u.uid} className="hover:bg-[#F5F3EC]/70">
                      <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                        {u.displayName}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                        {isNik ? (
                          <span className="font-bold text-[#064E3B]">NIK: {nikVal}</span>
                        ) : (
                          <span>{u.email}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isNik ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                            NIK Guru
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold">
                            Google Workspace
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {assignedClasses.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {assignedClasses.map((cls) => (
                              <span
                                key={cls.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#064E3B]/10 text-[#064E3B] border border-[#064E3B]/20 text-xs font-semibold"
                              >
                                Kelas {cls.name}
                                {cls.homeroomTeacherUid === u.uid && ' (Wali)'}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                            Belum Ada Kelas Diampu
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditClassModal(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Atur Kelas Diampu</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Class Assignment Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FCFBF8] border border-[#D8D3C6] rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#062C21] text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-[#F3D88B]">Pengaturan Akses Kelas Guru</p>
                <h3 className="font-display text-base font-bold">{editingUser.displayName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg text-emerald-100 hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                Pilih kelas yang dapat dikelola oleh guru ini. Data siswa, pantau absensi, nilai, pelanggaran BK, dan Ujian CBT pada kelas lain akan disembunyikan.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {sortedClasses.map((cls) => {
                  const checked = editClassIds.includes(cls.id);
                  return (
                    <label
                      key={cls.id}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                        checked
                          ? 'bg-[#064E3B] border-[#064E3B] text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-emerald-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEditClassIds((prev) =>
                            prev.includes(cls.id)
                              ? prev.filter((id) => id !== cls.id)
                              : [...prev, cls.id]
                          )
                        }
                        className="sr-only"
                      />
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                          checked ? 'bg-white text-[#064E3B] border-white' : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                      <span className="truncate">Kelas {cls.name}</span>
                    </label>
                  );
                })}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editSetAsHomeroom}
                  onChange={(e) => setEditSetAsHomeroom(e.target.checked)}
                  className="rounded border-slate-300 text-[#064E3B]"
                />
                <span>Tetapkan sekaligus sebagai Wali Kelas di kelas terpilih</span>
              </label>
            </div>

            <div className="px-5 py-4 bg-[#F5F3EC] border-t border-[#EAE6DB] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingClassEdit}
                onClick={() => void handleSaveClassAssignment()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] disabled:opacity-50 cursor-pointer"
              >
                {savingClassEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Simpan Akses Kelas</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
