import { useEffect, useMemo, useState } from 'react';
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
  FileText,
  KeyRound,
  Loader2,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import {
  generateStudentInitialPassword,
  isValidNisnUsername,
  normalizeNisnUsername,
} from '../lib/validation';
import {
  ProvisionedStudentCredential,
  provisionStudentNisnAccount,
  provisionStudentNisnAccountsBatch,
  ProvisionStudentBatchFailure,
} from '../services/schoolService';
import { SchoolClass, StudentRecord } from '../types/school';

interface StudentNisnAccountModalProps {
  open: boolean;
  onClose: () => void;
  students: StudentRecord[];
  classes: SchoolClass[];
  initialStudent: StudentRecord | null;
  madrasahName?: string;
}

export function StudentNisnAccountModal({
  open,
  onClose,
  students,
  classes,
  initialStudent,
  madrasahName = 'Madrasah Ibtidaiyah',
}: StudentNisnAccountModalProps) {
  const [mode, setMode] = useState<'single' | 'batch'>('batch');

  // Single mode state
  const [singleStudentId, setSingleStudentId] = useState('');
  const [singlePassword, setSinglePassword] = useState('');
  const [showSinglePassword, setShowSinglePassword] = useState(true);
  const [singleSaving, setSingleSaving] = useState(false);

  // Batch mode state
  const [batchClassFilter, setBatchClassFilter] = useState<string>('Semua');
  const [onlyUnlinked, setOnlyUnlinked] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [passwordMode, setPasswordMode] = useState<'random' | 'uniform'>('random');
  const [uniformPassword, setUniformPassword] = useState('');
  const [showUniformPassword, setShowUniformPassword] = useState(true);
  const [batchSaving, setBatchSaving] = useState(false);

  // Shared results / feedback
  const [createdCredentials, setCreatedCredentials] = useState<ProvisionedStudentCredential[]>([]);
  const [failedItems, setFailedItems] = useState<ProvisionStudentBatchFailure[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeStudents = useMemo(
    () =>
      [...students]
        .filter((s) => (s.status || 'Aktif') === 'Aktif')
        .sort((a, b) => {
          const cls = a.className.localeCompare(b.className, 'id-ID');
          return cls !== 0 ? cls : a.fullName.localeCompare(b.fullName, 'id-ID');
        }),
    [students]
  );

  const sortedClasses = useMemo(() => {
    const order: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
    return [...classes].sort((a, b) => {
      const ga = order[a.gradeLevel] ?? 99;
      const gb = order[b.gradeLevel] ?? 99;
      return ga !== gb ? ga - gb : a.name.localeCompare(b.name, 'id-ID');
    });
  }, [classes]);

  useEffect(() => {
    if (!open) return;
    setCreatedCredentials([]);
    setFailedItems([]);
    setErrorMsg(null);
    setCopiedKey(null);
    setSinglePassword(generateStudentInitialPassword());
    setUniformPassword(generateStudentInitialPassword());

    if (initialStudent) {
      setMode('single');
      setSingleStudentId(initialStudent.id);
    } else {
      setMode('batch');
      const unlinked = activeStudents.filter((s) => !s.studentUid && isValidNisnUsername(s.nisn));
      setSelectedIds(unlinked.map((s) => s.id));
      if (activeStudents.length > 0) {
        setSingleStudentId(activeStudents[0].id);
      }
    }
  }, [open, initialStudent]);

  const batchCandidates = useMemo(() => {
    return activeStudents.filter((s) => {
      if (batchClassFilter !== 'Semua' && s.classId !== batchClassFilter) return false;
      if (onlyUnlinked && Boolean(s.studentUid)) return false;
      return true;
    });
  }, [activeStudents, batchClassFilter, onlyUnlinked]);

  const eligibleBatchCandidates = useMemo(
    () => batchCandidates.filter((s) => isValidNisnUsername(s.nisn)),
    [batchCandidates]
  );

  const selectedSingleStudent = useMemo(
    () => activeStudents.find((s) => s.id === singleStudentId) || null,
    [activeStudents, singleStudentId]
  );

  if (!open) return null;

  const toggleSelectBatch = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allEligibleSelected =
    eligibleBatchCandidates.length > 0 &&
    eligibleBatchCandidates.every((s) => selectedIds.includes(s.id));

  const handleToggleAllBatch = () => {
    const candidateIds = eligibleBatchCandidates.map((s) => s.id);
    if (allEligibleSelected) {
      const candidateSet = new Set(candidateIds);
      setSelectedIds((prev) => prev.filter((id) => !candidateSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...candidateIds])));
    }
  };

  const handleCreateSingle = async () => {
    if (!selectedSingleStudent) return;
    setErrorMsg(null);
    setCreatedCredentials([]);
    setFailedItems([]);

    if (singlePassword.trim().length < 6) {
      setErrorMsg('Password awal siswa minimal 6 karakter.');
      return;
    }

    setSingleSaving(true);
    try {
      const cred = await provisionStudentNisnAccount({
        student: selectedSingleStudent,
        password: singlePassword.trim(),
      });
      setCreatedCredentials([cred]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat akun login siswa.');
    } finally {
      setSingleSaving(false);
    }
  };

  const handleCreateBatch = async () => {
    setErrorMsg(null);
    setCreatedCredentials([]);
    setFailedItems([]);

    const targets = eligibleBatchCandidates.filter((s) => selectedIds.includes(s.id));
    if (targets.length === 0) {
      setErrorMsg('Pilih minimal 1 siswa yang memiliki NISN valid untuk dibuatkan akun.');
      return;
    }
    if (passwordMode === 'uniform' && uniformPassword.trim().length < 6) {
      setErrorMsg('Password seragam minimal 6 karakter.');
      return;
    }

    setBatchSaving(true);
    try {
      const result = await provisionStudentNisnAccountsBatch({
        students: targets,
        passwordMode,
        uniformPassword: uniformPassword.trim(),
      });
      setCreatedCredentials(result.created);
      setFailedItems(result.failed);
      if (result.created.length === 0 && result.failed.length > 0) {
        setErrorMsg(result.failed[0].reason);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses pembuatan akun massal.');
    } finally {
      setBatchSaving(false);
    }
  };

  const handleCopyCredential = async (cred: ProvisionedStudentCredential) => {
    const text = `Kartu Login Portal & Ujian LMS ${madrasahName}\nNama: ${cred.fullName}\nKelas: ${cred.className}\nUsername (NISN): ${cred.nisn}\nPassword: ${cred.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(cred.studentId);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleExportCredentialsExcel = () => {
    if (createdCredentials.length === 0) return;
    const rows = createdCredentials.map((c, idx) => ({
      No: idx + 1,
      'Nama Lengkap': c.fullName,
      Kelas: c.className,
      'Username (NISN)': c.nisn,
      'Password Awal': c.password,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 6 }, { wch: 30 }, { wch: 12 }, { wch: 18 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Akun Login Siswa');
    XLSX.writeFile(wb, `Akun_Login_NISN_Siswa_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleDownloadCardsPdf = () => {
    if (createdCredentials.length === 0) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = 210;
    const marginX = 12;
    const marginY = 12;
    const gapX = 6;
    const gapY = 6;
    const cardW = (pageW - marginX * 2 - gapX) / 2;
    const cardH = 60;

    createdCredentials.forEach((cred, index) => {
      const posInPage = index % 8;
      if (index > 0 && posInPage === 0) {
        doc.addPage();
      }
      const col = posInPage % 2;
      const row = Math.floor(posInPage / 2);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      doc.setDrawColor(6, 78, 59);
      doc.setLineWidth(0.4);
      doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5);

      // Header strip
      doc.setFillColor(6, 44, 33);
      doc.rect(x, y, cardW, 12, 'F');
      doc.setTextColor(243, 216, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('KARTU LOGIN PORTAL & UJIAN LMS', x + 4, y + 5.2);
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(madrasahName.slice(0, 42), x + 4, y + 9.5);

      // Body
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(cred.fullName.slice(0, 32), x + 4, y + 19);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Kelas: ${cred.className}`, x + 4, y + 24.5);

      // Credential Box
      doc.setFillColor(245, 243, 236);
      doc.setDrawColor(212, 207, 194);
      doc.roundedRect(x + 4, y + 28, cardW - 8, 20, 1.5, 1.5, 'FD');

      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('Username (NISN):', x + 7, y + 34.5);
      doc.setFont('courier', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(6, 78, 59);
      doc.text(cred.nisn, x + 40, y + 34.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('Password:', x + 7, y + 43);
      doc.setFont('courier', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(cred.password, x + 40, y + 43);

      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text('Masuk melalui menu "Masuk Portal" → Tab "Siswa (NISN)"', x + 4, y + 54.5);
    });

    doc.save(`Kartu_Login_Ujian_Siswa_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] px-6 py-4 flex items-center justify-between gap-4 border-b border-[#144D3C] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#D4A74A]/20 border border-[#D4A74A]/40 text-[#F3D88B] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F3D88B]">
                Kredensial Portal &amp; Ujian LMS Siswa
              </p>
              <h2 className="font-display text-lg font-bold text-white truncate">
                Buat Akun Login Siswa (Username NISN &amp; Password)
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#C6DDD4] hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-6 py-3 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex rounded-lg bg-[#EAE6DB] p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                setMode('single');
                setErrorMsg(null);
              }}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'single'
                  ? 'bg-[#064E3B] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Satu Siswa
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('batch');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'batch'
                  ? 'bg-[#064E3B] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Buat Massal (Banyak Siswa)</span>
            </button>
          </div>

          <p className="text-xs text-slate-600">
            Siswa login menggunakan <span className="font-mono font-semibold text-slate-900">NISN</span> sebagai Username.
          </p>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'single' && (
            <div className="bg-white border border-[#E5E1D6] rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Pilih Siswa Aktif
                  </label>
                  <select
                    value={singleStudentId}
                    onChange={(e) => {
                      setSingleStudentId(e.target.value);
                      setErrorMsg(null);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    {activeStudents.length === 0 ? (
                      <option value="">Belum ada siswa aktif</option>
                    ) : (
                      activeStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} — Kelas {s.className} (NISN: {s.nisn})
                          {s.studentUid ? ' [Sudah Terhubung]' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Username Login Siswa (NISN)
                  </label>
                  <div className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-[#F5F3EC] font-mono text-sm font-bold text-[#064E3B] tabular-nums">
                    {selectedSingleStudent
                      ? normalizeNisnUsername(selectedSingleStudent.nisn) || '-'
                      : '-'}
                  </div>
                </div>
              </div>

              {selectedSingleStudent && !isValidNisnUsername(selectedSingleStudent.nisn) && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  NISN siswa ini kurang dari 4 karakter atau belum valid. Perbarui biodata NISN siswa terlebih dahulu.
                </div>
              )}

              {selectedSingleStudent?.studentUid && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  Siswa ini sudah tertaut dengan akun portal (<span className="font-mono">{selectedSingleStudent.studentUid}</span>). Jika Anda mengaktifkan ulang dengan password yang sama, tautan akan diperbarui otomatis.
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password Awal Siswa (Minimal 6 karakter)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <input
                      type={showSinglePassword ? 'text' : 'password'}
                      minLength={6}
                      maxLength={32}
                      value={singlePassword}
                      onChange={(e) => setSinglePassword(e.target.value)}
                      placeholder="Masukkan password awal"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSinglePassword((p) => !p)}
                      aria-label="Tampilkan atau sembunyikan password"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      {showSinglePassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSinglePassword(generateStudentInitialPassword())}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-[#F5F3EC] text-xs font-semibold text-slate-800 hover:bg-[#EAE6DB] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Acak Password</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      singleSaving ||
                      !selectedSingleStudent ||
                      !isValidNisnUsername(selectedSingleStudent.nisn)
                    }
                    onClick={() => void handleCreateSingle()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                  >
                    {singleSaving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <KeyRound className="w-4 h-4 text-[#F3D88B]" />
                    )}
                    <span>{singleSaving ? 'Membuat Akun...' : 'Aktifkan Akun NISN'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {mode === 'batch' && (
            <div className="bg-white border border-[#E5E1D6] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={batchClassFilter}
                    onChange={(e) => setBatchClassFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800"
                  >
                    <option value="Semua">Semua Kelas</option>
                    {sortedClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name}
                      </option>
                    ))}
                  </select>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyUnlinked}
                      onChange={(e) => setOnlyUnlinked(e.target.checked)}
                      className="rounded border-slate-300 text-[#064E3B]"
                    />
                    <span>Hanya siswa yang belum punya akun login</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleToggleAllBatch}
                  disabled={eligibleBatchCandidates.length === 0}
                  className="text-xs font-semibold text-[#064E3B] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {allEligibleSelected
                    ? 'Batal Pilih Semua'
                    : `Pilih Semua (${eligibleBatchCandidates.length})`}
                </button>
              </div>

              <div className="max-h-52 overflow-y-auto border border-[#EAE6DB] rounded-lg divide-y divide-[#EFECE2]">
                {batchCandidates.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Tidak ada siswa yang sesuai filter saat ini.
                  </p>
                ) : (
                  batchCandidates.map((stu) => {
                    const validNisn = isValidNisnUsername(stu.nisn);
                    const checked = selectedIds.includes(stu.id);
                    return (
                      <label
                        key={stu.id}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                          validNisn
                            ? 'hover:bg-[#F5F3EC]/70 cursor-pointer'
                            : 'bg-red-50/40 opacity-70 cursor-not-allowed'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!validNisn}
                            checked={checked}
                            onChange={() => toggleSelectBatch(stu.id)}
                            className="rounded border-slate-300 text-[#064E3B]"
                          />
                          <span className="font-semibold text-slate-900 truncate">
                            {stu.fullName}
                          </span>
                          <span className="text-slate-500 shrink-0">({stu.className})</span>
                        </span>
                        <span className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                          <span className={validNisn ? 'text-[#064E3B] font-semibold' : 'text-red-700'}>
                            NISN: {stu.nisn || '-'}
                          </span>
                          {stu.studentUid && (
                            <span className="text-[11px] font-sans text-emerald-700">
                              Sudah Aktif
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {/* Password Mode Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label
                  className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                    passwordMode === 'random'
                      ? 'border-[#064E3B] bg-emerald-50/60'
                      : 'border-[#E5E1D6] bg-[#FAF9F5]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="batchPasswordMode"
                      checked={passwordMode === 'random'}
                      onChange={() => setPasswordMode('random')}
                      className="text-[#064E3B]"
                    />
                    <span className="text-xs font-bold text-slate-900">
                      Password Acak Unik per Siswa (Disarankan)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 pl-5">
                    Setiap siswa mendapat kode password awal unik 8 karakter.
                  </p>
                </label>

                <label
                  className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                    passwordMode === 'uniform'
                      ? 'border-[#064E3B] bg-emerald-50/60'
                      : 'border-[#E5E1D6] bg-[#FAF9F5]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="batchPasswordMode"
                      checked={passwordMode === 'uniform'}
                      onChange={() => setPasswordMode('uniform')}
                      className="text-[#064E3B]"
                    />
                    <span className="text-xs font-bold text-slate-900">
                      Password Awal Seragam
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 pl-5">
                    Semua siswa terpilih memakai 1 password awal yang sama.
                  </p>
                </label>
              </div>

              {passwordMode === 'uniform' && (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 max-w-xs">
                    <input
                      type={showUniformPassword ? 'text' : 'password'}
                      minLength={6}
                      maxLength={32}
                      value={uniformPassword}
                      onChange={(e) => setUniformPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="w-full pl-3.5 pr-10 py-2 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUniformPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                    >
                      {showUniformPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <span className="text-xs text-slate-500">
                    Siswa dapat menggantinya sendiri setelah masuk portal.
                  </span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={
                    batchSaving ||
                    eligibleBatchCandidates.filter((s) => selectedIds.includes(s.id)).length === 0
                  }
                  onClick={() => void handleCreateBatch()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                >
                  {batchSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4 text-[#F3D88B]" />
                  )}
                  <span>
                    {batchSaving
                      ? 'Membuat Akun Siswa...'
                      : `Buat ${
                          eligibleBatchCandidates.filter((s) => selectedIds.includes(s.id)).length
                        } Akun Login NISN`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Created Credentials Output */}
          {createdCredentials.length > 0 && (
            <div className="bg-emerald-50/70 border border-emerald-300 rounded-xl overflow-hidden">
              <div className="px-5 py-4 bg-emerald-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#F3D88B] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{createdCredentials.length} Akun Login NISN Berhasil Diaktifkan</span>
                  </p>
                  <p className="text-xs text-emerald-100 mt-0.5">
                    Unduh kartu login PDF atau Excel sekarang. Demi keamanan, password tidak disimpan di server.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadCardsPdf}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-xs font-bold hover:bg-[#DFB763] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Unduh Kartu Login (.pdf)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCredentialsExcel}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-400/40 bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Excel (.xlsx)</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto bg-white">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F5F3EC] border-b border-[#EAE6DB] text-slate-700 font-semibold">
                      <th className="px-4 py-2.5">Nama Siswa</th>
                      <th className="px-4 py-2.5">Kelas</th>
                      <th className="px-4 py-2.5">Username (NISN)</th>
                      <th className="px-4 py-2.5">Password Awal</th>
                      <th className="px-4 py-2.5 text-right">Salin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE2]">
                    {createdCredentials.map((cred) => (
                      <tr key={cred.studentId} className="hover:bg-[#FAF9F5]">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {cred.fullName}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{cred.className}</td>
                        <td className="px-4 py-2.5 font-mono font-bold text-[#064E3B] tabular-nums">
                          {cred.nisn}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-900 tabular-nums">
                          {cred.password}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleCopyCredential(cred)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4CFC2] bg-[#FAF9F5] text-slate-700 hover:bg-[#EAE6DB] cursor-pointer"
                          >
                            {copiedKey === cred.studentId ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span className="text-emerald-800 font-semibold">Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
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
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-2">
              <p className="text-xs font-bold text-red-900">
                {failedItems.length} Akun Gagal Diproses:
              </p>
              <ul className="space-y-1 text-xs text-red-800">
                {failedItems.map((item) => (
                  <li key={item.studentId}>
                    <span className="font-semibold">{item.fullName}</span> (NISN {item.nisn}):{' '}
                    {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
