import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Coins,
  Download,
  Edit3,
  PiggyBank,
  Plus,
  Printer,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import { LIMITS, todayIsoDate } from '../lib/validation';
import {
  createClassCashTransaction,
  createStudentSavingsTransaction,
  deleteClassCashTransaction,
  deleteStudentSavingsTransaction,
  updateClassCashTransaction,
  updateStudentSavingsTransaction,
} from '../services/schoolService';
import {
  ClassCashCategory,
  ClassCashRecord,
  ClassCashTransactionType,
  SchoolClass,
  StudentRecord,
  StudentSavingsRecord,
  StudentSavingsTransactionType,
} from '../types/school';
import { AnimatedMetricValue } from './MotionPrimitives';

const CASH_CATEGORIES: ClassCashCategory[] = [
  'Iuran KAS',
  'Sumbangan',
  'Kegiatan Kelas',
  'Perlengkapan Kelas',
  'Sosial / Santunan',
  'Lainnya',
];

const QUICK_AMOUNTS = [2000, 5000, 10000, 20000, 50000, 100000];

function formatRupiah(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(abs);
  return amount < 0 ? `-${formatted}` : formatted;
}

function formatIndoDateShort(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  return `${String(d).padStart(2, '0')} ${months[(m - 1) % 12]} ${y}`;
}

export function TeacherSavingsCashView({
  classes,
  students,
  savingsTransactions,
  cashTransactions,
  madrasahName,
  isScopedTeacherAccount = false,
  classTeacherUidsMap = {},
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  savingsTransactions: StudentSavingsRecord[];
  cashTransactions: ClassCashRecord[];
  madrasahName?: string;
  isScopedTeacherAccount?: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
}) {
  const { firebaseUser, profile } = useAuth();

  const [activeSubtab, setActiveSubtab] = useState<'savings' | 'kas'>('savings');
  const [selectedClassId, setSelectedClassId] = useState<string>(() =>
    classes.length === 1 ? classes[0].id : 'semua'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('semua');

  // Savings filters
  const [savingsTypeFilter, setSavingsTypeFilter] = useState<'semua' | StudentSavingsTransactionType>('semua');
  const [focusedStudentId, setFocusedStudentId] = useState<string>('');

  // Cash filters
  const [cashTypeFilter, setCashTypeFilter] = useState<'semua' | ClassCashTransactionType>('semua');
  const [cashCategoryFilter, setCashCategoryFilter] = useState<'semua' | ClassCashCategory>('semua');

  // Feedback & inline delete confirmation
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteSavingsId, setConfirmDeleteSavingsId] = useState<string | null>(null);
  const [confirmDeleteCashId, setConfirmDeleteCashId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Savings Modal State
  const [savingsModalOpen, setSavingsModalOpen] = useState(false);
  const [editingSavings, setEditingSavings] = useState<StudentSavingsRecord | null>(null);
  const [savClassId, setSavClassId] = useState<string>(classes[0]?.id || '');
  const [savStudentId, setSavStudentId] = useState<string>('');
  const [savType, setSavType] = useState<StudentSavingsTransactionType>('Setor');
  const [savDate, setSavDate] = useState<string>(() => todayIsoDate());
  const [savAmount, setSavAmount] = useState<string>('');
  const [savNotes, setSavNotes] = useState<string>('');
  const [savSubmitting, setSavSubmitting] = useState(false);

  // Cash Modal State
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [editingCash, setEditingCash] = useState<ClassCashRecord | null>(null);
  const [cashClassId, setCashClassId] = useState<string>(classes[0]?.id || '');
  const [cashType, setCashType] = useState<ClassCashTransactionType>('Masuk');
  const [cashCategory, setCashCategory] = useState<ClassCashCategory>('Iuran KAS');
  const [cashDate, setCashDate] = useState<string>(() => todayIsoDate());
  const [cashTitle, setCashTitle] = useState<string>('');
  const [cashStudentId, setCashStudentId] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<string>('');
  const [cashNotes, setCashNotes] = useState<string>('');
  const [cashSubmitting, setCashSubmitting] = useState(false);

  useEffect(() => {
    if (classes.length === 1 && selectedClassId === 'semua') {
      setSelectedClassId(classes[0].id);
    } else if (
      selectedClassId !== 'semua' &&
      classes.length > 0 &&
      !classes.some((c) => c.id === selectedClassId)
    ) {
      setSelectedClassId(classes.length === 1 ? classes[0].id : 'semua');
    }
  }, [classes, selectedClassId]);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => !s.status || s.status === 'Aktif')
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id-ID')),
    [students]
  );

  const scopedClassStudents = useMemo(() => {
    if (selectedClassId === 'semua') return activeStudents;
    return activeStudents.filter((s) => s.classId === selectedClassId);
  }, [activeStudents, selectedClassId]);

  const monthOptions = useMemo(() => {
    const months = new Set<string>();
    savingsTransactions.forEach((tx) => {
      if (tx.date?.length >= 7) months.add(tx.date.slice(0, 7));
    });
    cashTransactions.forEach((tx) => {
      if (tx.date?.length >= 7) months.add(tx.date.slice(0, 7));
    });
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [savingsTransactions, cashTransactions]);

  // Per-student savings balances across ALL recorded transactions
  const studentBalanceMap = useMemo(() => {
    const map = new Map<string, { setor: number; tarik: number; saldo: number; count: number }>();
    for (const tx of savingsTransactions) {
      const prev = map.get(tx.studentId) || { setor: 0, tarik: 0, saldo: 0, count: 0 };
      if (tx.transactionType === 'Setor') {
        prev.setor += tx.amount;
        prev.saldo += tx.amount;
      } else {
        prev.tarik += tx.amount;
        prev.saldo -= tx.amount;
      }
      prev.count += 1;
      map.set(tx.studentId, prev);
    }
    return map;
  }, [savingsTransactions]);

  // Class-scoped savings transactions (before search/month/type filters for KPIs)
  const classScopedSavings = useMemo(() => {
    if (selectedClassId === 'semua') return savingsTransactions;
    return savingsTransactions.filter((tx) => tx.classId === selectedClassId);
  }, [savingsTransactions, selectedClassId]);

  const savingsSummary = useMemo(() => {
    let totalSetor = 0;
    let totalTarik = 0;
    const activeSaverIds = new Set<string>();
    const perStudentNet = new Map<string, number>();

    for (const tx of classScopedSavings) {
      if (tx.transactionType === 'Setor') {
        totalSetor += tx.amount;
        perStudentNet.set(tx.studentId, (perStudentNet.get(tx.studentId) || 0) + tx.amount);
      } else {
        totalTarik += tx.amount;
        perStudentNet.set(tx.studentId, (perStudentNet.get(tx.studentId) || 0) - tx.amount);
      }
    }
    perStudentNet.forEach((bal, sid) => {
      if (bal > 0) activeSaverIds.add(sid);
    });

    return {
      totalSetor,
      totalTarik,
      saldoTotal: totalSetor - totalTarik,
      activeSavers: activeSaverIds.size,
      txCount: classScopedSavings.length,
    };
  }, [classScopedSavings]);

  const filteredSavings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classScopedSavings.filter((tx) => {
      if (focusedStudentId && tx.studentId !== focusedStudentId) return false;
      if (savingsTypeFilter !== 'semua' && tx.transactionType !== savingsTypeFilter) return false;
      if (monthFilter !== 'semua' && !tx.date.startsWith(monthFilter)) return false;
      if (q) {
        const matchText = `${tx.studentName} ${tx.className} ${tx.notes} ${tx.teacherName}`.toLowerCase();
        if (!matchText.includes(q)) return false;
      }
      return true;
    });
  }, [classScopedSavings, focusedStudentId, savingsTypeFilter, monthFilter, searchQuery]);

  const studentRecapRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedClassStudents
      .map((s) => {
        const stats = studentBalanceMap.get(s.id) || { setor: 0, tarik: 0, saldo: 0, count: 0 };
        return {
          student: s,
          ...stats,
        };
      })
      .filter((row) => {
        if (!q) return true;
        return `${row.student.fullName} ${row.student.nisn} ${row.student.className}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (b.saldo !== a.saldo) return b.saldo - a.saldo;
        return a.student.fullName.localeCompare(b.student.fullName, 'id-ID');
      });
  }, [scopedClassStudents, studentBalanceMap, searchQuery]);

  // Class-scoped KAS transactions
  const classScopedCash = useMemo(() => {
    if (selectedClassId === 'semua') return cashTransactions;
    return cashTransactions.filter((tx) => tx.classId === selectedClassId);
  }, [cashTransactions, selectedClassId]);

  const cashSummary = useMemo(() => {
    let totalMasuk = 0;
    let totalKeluar = 0;
    const byCategory: Record<string, { masuk: number; keluar: number }> = {};
    for (const cat of CASH_CATEGORIES) {
      byCategory[cat] = { masuk: 0, keluar: 0 };
    }

    for (const tx of classScopedCash) {
      const bucket = byCategory[tx.category] || { masuk: 0, keluar: 0 };
      if (tx.transactionType === 'Masuk') {
        totalMasuk += tx.amount;
        bucket.masuk += tx.amount;
      } else {
        totalKeluar += tx.amount;
        bucket.keluar += tx.amount;
      }
      byCategory[tx.category] = bucket;
    }

    return {
      totalMasuk,
      totalKeluar,
      saldoKas: totalMasuk - totalKeluar,
      txCount: classScopedCash.length,
      byCategory,
    };
  }, [classScopedCash]);

  const filteredCash = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classScopedCash.filter((tx) => {
      if (cashTypeFilter !== 'semua' && tx.transactionType !== cashTypeFilter) return false;
      if (cashCategoryFilter !== 'semua' && tx.category !== cashCategoryFilter) return false;
      if (monthFilter !== 'semua' && !tx.date.startsWith(monthFilter)) return false;
      if (q) {
        const matchText = `${tx.title} ${tx.category} ${tx.className} ${tx.studentName} ${tx.notes} ${tx.teacherName}`.toLowerCase();
        if (!matchText.includes(q)) return false;
      }
      return true;
    });
  }, [classScopedCash, cashTypeFilter, cashCategoryFilter, monthFilter, searchQuery]);

  const savModalStudents = useMemo(
    () => activeStudents.filter((s) => !savClassId || s.classId === savClassId),
    [activeStudents, savClassId]
  );

  const cashModalStudents = useMemo(
    () => activeStudents.filter((s) => !cashClassId || s.classId === cashClassId),
    [activeStudents, cashClassId]
  );

  const selectedSavStudentBalance = useMemo(() => {
    if (!savStudentId) return 0;
    const base = studentBalanceMap.get(savStudentId)?.saldo || 0;
    if (!editingSavings || editingSavings.studentId !== savStudentId) return base;
    // Remove effect of the transaction being edited to compute true available balance before edit
    return editingSavings.transactionType === 'Setor'
      ? base - editingSavings.amount
      : base + editingSavings.amount;
  }, [savStudentId, studentBalanceMap, editingSavings]);

  const openCreateSavingsModal = (preset?: {
    student?: StudentRecord;
    type?: StudentSavingsTransactionType;
  }) => {
    setFeedback(null);
    setEditingSavings(null);
    const defaultClassId =
      preset?.student?.classId ||
      (selectedClassId !== 'semua' ? selectedClassId : classes[0]?.id || '');
    setSavClassId(defaultClassId);
    const studentsInCls = activeStudents.filter((s) => s.classId === defaultClassId);
    setSavStudentId(preset?.student?.id || studentsInCls[0]?.id || '');
    setSavType(preset?.type || 'Setor');
    setSavDate(todayIsoDate());
    setSavAmount('');
    setSavNotes('');
    setSavingsModalOpen(true);
  };

  const openEditSavingsModal = (tx: StudentSavingsRecord) => {
    setFeedback(null);
    setEditingSavings(tx);
    setSavClassId(tx.classId);
    setSavStudentId(tx.studentId);
    setSavType(tx.transactionType);
    setSavDate(tx.date);
    setSavAmount(String(tx.amount));
    setSavNotes(tx.notes || '');
    setSavingsModalOpen(true);
  };

  const handleSavingsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFeedback(null);

    const parsedAmount = Math.round(Number(savAmount.replace(/[^0-9]/g, '')));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFeedback({ type: 'error', text: 'Masukkan nominal tabungan yang valid (lebih dari Rp 0).' });
      return;
    }
    if (parsedAmount > LIMITS.SAVINGS_AMOUNT_MAX) {
      setFeedback({ type: 'error', text: 'Nominal tabungan melebihi batas maksimal transaksi.' });
      return;
    }

    if (savType === 'Tarik' && parsedAmount > selectedSavStudentBalance) {
      setFeedback({
        type: 'error',
        text: `Saldo tabungan siswa tidak mencukupi untuk penarikan ini. Saldo tersedia: ${formatRupiah(
          Math.max(0, selectedSavStudentBalance)
        )}.`,
      });
      return;
    }

    setSavSubmitting(true);
    try {
      if (editingSavings) {
        await updateStudentSavingsTransaction(editingSavings.id, {
          date: savDate,
          transactionType: savType,
          amount: parsedAmount,
          notes: savNotes,
          teacherUids: classTeacherUidsMap[editingSavings.classId] || editingSavings.teacherUids,
        });
        setFeedback({ type: 'success', text: 'Transaksi tabungan siswa berhasil diperbarui.' });
      } else {
        const studentObj = activeStudents.find((s) => s.id === savStudentId);
        if (!studentObj) {
          setFeedback({ type: 'error', text: 'Pilih siswa terlebih dahulu.' });
          setSavSubmitting(false);
          return;
        }
        await createStudentSavingsTransaction({
          student: studentObj,
          date: savDate,
          transactionType: savType,
          amount: parsedAmount,
          notes: savNotes,
          teacherUid: firebaseUser.uid,
          teacherName: profile?.displayName || 'Guru',
          teacherUids: classTeacherUidsMap[studentObj.classId],
        });
        setFeedback({
          type: 'success',
          text: `${savType === 'Setor' ? 'Setoran' : 'Penarikan'} tabungan ${
            studentObj.fullName
          } sebesar ${formatRupiah(parsedAmount)} berhasil dicatat.`,
        });
      }
      setSavingsModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan transaksi tabungan.',
      });
    } finally {
      setSavSubmitting(false);
    }
  };

  const handleDeleteSavings = async (txId: string) => {
    setBusyId(txId);
    setFeedback(null);
    try {
      await deleteStudentSavingsTransaction(txId);
      setConfirmDeleteSavingsId(null);
      setFeedback({ type: 'success', text: 'Transaksi tabungan berhasil dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus transaksi tabungan.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const openCreateCashModal = (presetType?: ClassCashTransactionType) => {
    setFeedback(null);
    setEditingCash(null);
    const defaultClassId = selectedClassId !== 'semua' ? selectedClassId : classes[0]?.id || '';
    const nextType = presetType || 'Masuk';
    setCashClassId(defaultClassId);
    setCashType(nextType);
    setCashCategory(nextType === 'Masuk' ? 'Iuran KAS' : 'Kegiatan Kelas');
    setCashDate(todayIsoDate());
    setCashTitle('');
    setCashStudentId('');
    setCashAmount('');
    setCashNotes('');
    setCashModalOpen(true);
  };

  const openEditCashModal = (tx: ClassCashRecord) => {
    setFeedback(null);
    setEditingCash(tx);
    setCashClassId(tx.classId);
    setCashType(tx.transactionType);
    setCashCategory(tx.category);
    setCashDate(tx.date);
    setCashTitle(tx.title);
    setCashStudentId(tx.studentId || '');
    setCashAmount(String(tx.amount));
    setCashNotes(tx.notes || '');
    setCashModalOpen(true);
  };

  const handleCashSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFeedback(null);

    const parsedAmount = Math.round(Number(cashAmount.replace(/[^0-9]/g, '')));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFeedback({ type: 'error', text: 'Masukkan nominal KAS yang valid (lebih dari Rp 0).' });
      return;
    }
    if (cashTitle.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Uraian / judul transaksi KAS minimal 2 karakter.' });
      return;
    }

    const linkedStudent = cashStudentId
      ? activeStudents.find((s) => s.id === cashStudentId)
      : undefined;

    setCashSubmitting(true);
    try {
      if (editingCash) {
        await updateClassCashTransaction(editingCash.id, {
          date: cashDate,
          transactionType: cashType,
          category: cashCategory,
          title: cashTitle.trim(),
          amount: parsedAmount,
          studentId: linkedStudent?.id || '',
          studentName: linkedStudent?.fullName || '',
          notes: cashNotes,
          teacherUids: classTeacherUidsMap[editingCash.classId] || editingCash.teacherUids,
        });
        setFeedback({ type: 'success', text: 'Transaksi KAS kelas berhasil diperbarui.' });
      } else {
        const clsObj = classes.find((c) => c.id === cashClassId);
        if (!clsObj) {
          setFeedback({ type: 'error', text: 'Pilih kelas terlebih dahulu.' });
          setCashSubmitting(false);
          return;
        }
        await createClassCashTransaction({
          schoolClass: clsObj,
          date: cashDate,
          transactionType: cashType,
          category: cashCategory,
          title: cashTitle.trim(),
          amount: parsedAmount,
          studentId: linkedStudent?.id || '',
          studentName: linkedStudent?.fullName || '',
          notes: cashNotes,
          teacherUid: firebaseUser.uid,
          teacherName: profile?.displayName || 'Guru',
          teacherUids: classTeacherUidsMap[clsObj.id],
        });
        setFeedback({
          type: 'success',
          text: `Catatan KAS ${cashType} (${clsObj.name}) sebesar ${formatRupiah(
            parsedAmount
          )} berhasil disimpan.`,
        });
      }
      setCashModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan transaksi KAS kelas.',
      });
    } finally {
      setCashSubmitting(false);
    }
  };

  const handleDeleteCash = async (cashId: string) => {
    setBusyId(cashId);
    setFeedback(null);
    try {
      await deleteClassCashTransaction(cashId);
      setConfirmDeleteCashId(null);
      setFeedback({ type: 'success', text: 'Catatan KAS kelas berhasil dihapus.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus catatan KAS kelas.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    if (activeSubtab === 'savings') {
      const recapRows = studentRecapRows.map((r, idx) => ({
        No: idx + 1,
        NISN: r.student.nisn,
        'Nama Siswa': r.student.fullName,
        Kelas: r.student.className,
        'Total Setoran': r.setor,
        'Total Penarikan': r.tarik,
        'Saldo Akhir': r.saldo,
      }));
      const txRows = filteredSavings.map((tx, idx) => ({
        No: idx + 1,
        Tanggal: tx.date,
        'Nama Siswa': tx.studentName,
        Kelas: tx.className,
        Jenis: tx.transactionType,
        Nominal: tx.amount,
        Catatan: tx.notes || '-',
        Pencatat: tx.teacherName,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(recapRows), 'Saldo Per Siswa');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Riwayat Tabungan');
      XLSX.writeFile(wb, `Tabungan_Siswa_${todayIsoDate()}.xlsx`);
    } else {
      const cashRows = filteredCash.map((tx, idx) => ({
        No: idx + 1,
        Tanggal: tx.date,
        Kelas: tx.className,
        Jenis: tx.transactionType,
        Kategori: tx.category,
        Uraian: tx.title,
        'Siswa Terkait': tx.studentName || '-',
        Nominal: tx.amount,
        Catatan: tx.notes || '-',
        Pencatat: tx.teacherName,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cashRows), 'Buku KAS Kelas');
      XLSX.writeFile(wb, `KAS_Kelas_${todayIsoDate()}.xlsx`);
    }
  };

  const selectedClassName =
    selectedClassId === 'semua'
      ? 'Semua Kelas'
      : classes.find((c) => c.id === selectedClassId)?.name || 'Kelas';

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#064E3B] text-white flex items-center justify-center shrink-0 shadow-xs">
              <PiggyBank className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                Ruang Guru • Keuangan Kelas
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                Tabungan Siswa &amp; KAS Kelas
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {madrasahName ? `${madrasahName} — ` : ''}
                {isScopedTeacherAccount
                  ? 'Pencatatan setoran/penarikan tabungan siswa serta buku KAS masuk & keluar kelas yang Anda ampu.'
                  : 'Pencatatan terpadu tabungan siswa per kelas serta buku KAS masuk & keluar seluruh rombongan belajar.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {classes.length > 0 && (
              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setFocusedStudentId('');
                }}
                aria-label="Filter Kelas"
                className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/30"
              >
                {classes.length > 1 && <option value="semua">Semua Kelas ({classes.length})</option>}
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-slate-700 hover:bg-[#F5F3EC] cursor-pointer click-scale"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-slate-700 hover:bg-[#F5F3EC] cursor-pointer click-scale"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>Cetak</span>
            </button>
          </div>
        </div>

        {/* Subtab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t border-[#EAE6DB] print:hidden">
          <div className="inline-flex p-1 rounded-xl bg-[#F1EFE7] border border-[#DDD9CE]">
            <button
              type="button"
              onClick={() => setActiveSubtab('savings')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeSubtab === 'savings'
                  ? 'bg-[#064E3B] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <PiggyBank className="w-4 h-4" />
              <span>Tabungan Siswa</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
                  activeSubtab === 'savings'
                    ? 'bg-white/20 text-white'
                    : 'bg-white text-slate-600'
                }`}
              >
                {classScopedSavings.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubtab('kas')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeSubtab === 'kas'
                  ? 'bg-[#064E3B] text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              <Wallet className="w-4 h-4" />
              <span>KAS Kelas</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
                  activeSubtab === 'kas' ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                }`}
              >
                {classScopedCash.length}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeSubtab === 'savings' ? (
              <>
                <button
                  type="button"
                  disabled={activeStudents.length === 0}
                  onClick={() => openCreateSavingsModal({ type: 'Setor' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-emerald-950 disabled:opacity-50 cursor-pointer click-scale"
                >
                  <Plus className="w-4 h-4" />
                  <span>Catat Setor Tabungan</span>
                </button>
                <button
                  type="button"
                  disabled={activeStudents.length === 0}
                  onClick={() => openCreateSavingsModal({ type: 'Tarik' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs sm:text-sm font-semibold hover:bg-amber-100 disabled:opacity-50 cursor-pointer click-scale"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Tarik Tabungan</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={classes.length === 0}
                  onClick={() => openCreateCashModal('Masuk')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-emerald-950 disabled:opacity-50 cursor-pointer click-scale"
                >
                  <Plus className="w-4 h-4" />
                  <span>Catat KAS Masuk</span>
                </button>
                <button
                  type="button"
                  disabled={classes.length === 0}
                  onClick={() => openCreateCashModal('Keluar')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs sm:text-sm font-semibold hover:bg-rose-100 disabled:opacity-50 cursor-pointer click-scale"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Catat KAS Keluar</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-xs sm:text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {classes.length === 0 && (
        <div className="bg-[#FCFBF8] border border-amber-200 rounded-xl p-6 text-center text-sm text-amber-900">
          Belum ada rombongan belajar yang ditugaskan ke akun Anda. Hubungi Admin Madrasah untuk penetapan kelas.
        </div>
      )}

      {activeSubtab === 'savings' ? (
        <div className="space-y-6">
          {/* KPI Strip: Tabungan Siswa */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Total Setoran</span>
                <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                  <ArrowDownLeft className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-emerald-800 tabular-nums mt-2 truncate">
                <AnimatedMetricValue value={savingsSummary.totalSetor} formatter={formatRupiah} />
              </p>
              <p className="text-xs text-slate-500 mt-1">{selectedClassName}</p>
            </motion.div>

            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Total Penarikan</span>
                <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-amber-800 tabular-nums mt-2 truncate">
                <AnimatedMetricValue value={savingsSummary.totalTarik} formatter={formatRupiah} />
              </p>
              <p className="text-xs text-slate-500 mt-1">Akumulasi penarikan</p>
            </motion.div>

            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#064E3B]/35 rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Saldo Tabungan</span>
                <span className="w-8 h-8 rounded-lg bg-[#064E3B]/10 border border-[#064E3B]/20 text-[#064E3B] flex items-center justify-center">
                  <PiggyBank className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-[#064E3B] tabular-nums mt-2 truncate">
                <AnimatedMetricValue value={savingsSummary.saldoTotal} formatter={formatRupiah} />
              </p>
              <p className="text-xs text-slate-500 mt-1">{savingsSummary.txCount} transaksi tercatat</p>
            </motion.div>

            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Penabung Aktif</span>
                <span className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums mt-2">
                <AnimatedMetricValue value={savingsSummary.activeSavers} />{' '}
                <span className="text-xs font-sans font-medium text-slate-500">
                  / {scopedClassStudents.length} Siswa
                </span>
              </p>
              <p className="text-xs text-slate-500 mt-1">Siswa bersaldo &gt; Rp 0</p>
            </motion.div>
          </div>

          {/* Search & Month Filter Bar */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3 print:hidden">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama siswa, NISN, kelas, atau catatan..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label="Filter Bulan"
                className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-800"
              >
                <option value="semua">Semua Bulan</option>
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={savingsTypeFilter}
                onChange={(e) =>
                  setSavingsTypeFilter(e.target.value as 'semua' | StudentSavingsTransactionType)
                }
                aria-label="Filter Jenis Transaksi Tabungan"
                className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-800"
              >
                <option value="semua">Setor &amp; Tarik</option>
                <option value="Setor">Setor Saja</option>
                <option value="Tarik">Tarik Saja</option>
              </select>

              {focusedStudentId && (
                <button
                  type="button"
                  onClick={() => setFocusedStudentId('')}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 cursor-pointer"
                >
                  <span>
                    Siswa:{' '}
                    {activeStudents.find((s) => s.id === focusedStudentId)?.fullName || 'Terpilih'}
                  </span>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Rekap Saldo Per Siswa */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Rekap Saldo Tabungan Per Siswa
                </h3>
                <p className="text-xs text-slate-500">
                  Klik nama siswa untuk memfilter riwayat transaksi atau gunakan tombol Setor / Tarik cepat.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {studentRecapRows.length} siswa ditampilkan
              </span>
            </div>

            {studentRecapRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Tidak ada data siswa pada kelas / filter yang dipilih.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[380px]">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead className="bg-[#FAF8F2] border-b border-[#EAE6DB] sticky top-0 z-10">
                    <tr className="text-slate-600 font-semibold">
                      <th className="py-3 px-4 w-10">No</th>
                      <th className="py-3 px-4">Nama Siswa</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4 text-right">Total Setor</th>
                      <th className="py-3 px-4 text-right">Total Tarik</th>
                      <th className="py-3 px-4 text-right">Saldo Akhir</th>
                      <th className="py-3 px-4 text-right print:hidden">Aksi Cepat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE6DB]">
                    {studentRecapRows.map((row, idx) => {
                      const isFocused = focusedStudentId === row.student.id;
                      return (
                        <tr
                          key={row.student.id}
                          className={`transition-colors ${
                            isFocused ? 'bg-emerald-50/70' : 'hover:bg-[#FAF8F2]'
                          }`}
                        >
                          <td className="py-2.5 px-4 text-slate-500 font-mono">{idx + 1}</td>
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() =>
                                setFocusedStudentId((prev) =>
                                  prev === row.student.id ? '' : row.student.id
                                )
                              }
                              className="text-left group cursor-pointer"
                            >
                              <p className="font-semibold text-slate-900 group-hover:text-[#064E3B] underline-offset-2 group-hover:underline">
                                {row.student.fullName}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono">
                                NISN: {row.student.nisn}
                              </p>
                            </button>
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{row.student.className}</td>
                          <td className="py-2.5 px-4 text-right font-mono text-emerald-700">
                            {formatRupiah(row.setor)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-amber-700">
                            {formatRupiah(row.tarik)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-[#064E3B]">
                            {formatRupiah(row.saldo)}
                          </td>
                          <td className="py-2.5 px-4 text-right print:hidden">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  openCreateSavingsModal({ student: row.student, type: 'Setor' })
                                }
                                className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                              >
                                + Setor
                              </button>
                              <button
                                type="button"
                                disabled={row.saldo <= 0}
                                onClick={() =>
                                  openCreateSavingsModal({ student: row.student, type: 'Tarik' })
                                }
                                className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold hover:bg-amber-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                - Tarik
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Riwayat Transaksi Tabungan */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Riwayat Transaksi Tabungan Siswa
                </h3>
                <p className="text-xs text-slate-500">
                  Catatan kronologis setoran dan penarikan tabungan siswa.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {filteredSavings.length} transaksi
              </span>
            </div>

            {filteredSavings.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Belum ada transaksi tabungan siswa sesuai filter. Klik &ldquo;Catat Setor Tabungan&rdquo; untuk memulai.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead className="bg-[#FAF8F2] border-b border-[#EAE6DB]">
                    <tr className="text-slate-600 font-semibold">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Siswa &amp; Kelas</th>
                      <th className="py-3 px-4">Jenis</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4">Catatan</th>
                      <th className="py-3 px-4">Pencatat</th>
                      <th className="py-3 px-4 text-right print:hidden">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE6DB]">
                    {filteredSavings.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#FAF8F2] transition-colors">
                        <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                          {formatIndoDateShort(tx.date)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{tx.studentName}</p>
                          <p className="text-[11px] text-slate-500">{tx.className}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold ${
                              tx.transactionType === 'Setor'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            {tx.transactionType === 'Setor' ? (
                              <ArrowDownLeft className="w-3 h-3" />
                            ) : (
                              <ArrowUpRight className="w-3 h-3" />
                            )}
                            {tx.transactionType}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold whitespace-nowrap ${
                            tx.transactionType === 'Setor' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {tx.transactionType === 'Setor' ? '+' : '-'}
                          {formatRupiah(tx.amount)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                          {tx.notes || '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 text-xs">{tx.teacherName}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap print:hidden">
                          {confirmDeleteSavingsId === tx.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === tx.id}
                                onClick={() => void handleDeleteSavings(tx.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSavingsId(null)}
                                className="px-2 py-1 rounded border border-[#D4CFC2] bg-white text-xs text-slate-700 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditSavingsModal(tx)}
                                title="Edit Transaksi"
                                className="p-1.5 rounded-lg text-slate-600 hover:text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSavingsId(tx.id)}
                                title="Hapus Transaksi"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* KPI Strip: KAS Kelas */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Total KAS Masuk</span>
                <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                  <ArrowDownLeft className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-emerald-800 tabular-nums mt-2 truncate">
                <AnimatedMetricValue value={cashSummary.totalMasuk} formatter={formatRupiah} />
              </p>
              <p className="text-xs text-slate-500 mt-1">{selectedClassName}</p>
            </motion.div>

            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Total KAS Keluar</span>
                <span className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-rose-700 tabular-nums mt-2 truncate">
                <AnimatedMetricValue value={cashSummary.totalKeluar} formatter={formatRupiah} />
              </p>
              <p className="text-xs text-slate-500 mt-1">Belanja &amp; santunan kelas</p>
            </motion.div>

            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#064E3B]/35 rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Saldo KAS Kelas</span>
                <span className="w-8 h-8 rounded-lg bg-[#064E3B]/10 border border-[#064E3B]/20 text-[#064E3B] flex items-center justify-center">
                  <Wallet className="w-4 h-4" />
                </span>
              </div>
              <p
                className={`font-mono text-lg sm:text-xl font-bold tabular-nums mt-2 truncate ${
                  cashSummary.saldoKas >= 0 ? 'text-[#064E3B]' : 'text-rose-700'
                }`}
              >
                <AnimatedMetricValue value={cashSummary.saldoKas} formatter={formatRupiah} />
              </p>
              <p className="text-xs text-slate-500 mt-1">Saldo bersih saat ini</p>
            </motion.div>

            <motion.div
              whileHover={{ y: -4, scale: 1.03 }}
              transition={{ duration: 0.18 }}
              className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 sm:p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Total Catatan</span>
                <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </span>
              </div>
              <p className="font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums mt-2">
                <AnimatedMetricValue value={cashSummary.txCount} />{' '}
                <span className="text-xs font-sans font-medium text-slate-500">Transaksi</span>
              </p>
              <p className="text-xs text-slate-500 mt-1">Buku KAS kelas</p>
            </motion.div>
          </div>

          {/* Category Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {CASH_CATEGORIES.map((cat) => {
              const bucket = cashSummary.byCategory[cat] || { masuk: 0, keluar: 0 };
              const active = cashCategoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCashCategoryFilter((prev) => (prev === cat ? 'semua' : cat))}
                  className={`text-left rounded-xl p-3 border transition-all cursor-pointer ${
                    active
                      ? 'bg-emerald-50 border-[#064E3B] shadow-xs'
                      : 'bg-[#FCFBF8] border-[#DDD9CE] hover:border-[#064E3B]/40'
                  }`}
                >
                  <p className="text-[11px] font-bold text-slate-700 truncate">{cat}</p>
                  <p className="text-xs font-mono text-emerald-700 mt-1">
                    +{formatRupiah(bucket.masuk)}
                  </p>
                  <p className="text-xs font-mono text-rose-700">
                    -{formatRupiah(bucket.keluar)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3 print:hidden">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari uraian KAS, kategori, nama siswa, atau catatan..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label="Filter Bulan KAS"
                className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-800"
              >
                <option value="semua">Semua Bulan</option>
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={cashTypeFilter}
                onChange={(e) =>
                  setCashTypeFilter(e.target.value as 'semua' | ClassCashTransactionType)
                }
                aria-label="Filter Jenis KAS"
                className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-800"
              >
                <option value="semua">Masuk &amp; Keluar</option>
                <option value="Masuk">KAS Masuk</option>
                <option value="Keluar">KAS Keluar</option>
              </select>

              <select
                value={cashCategoryFilter}
                onChange={(e) =>
                  setCashCategoryFilter(e.target.value as 'semua' | ClassCashCategory)
                }
                aria-label="Filter Kategori KAS"
                className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-800"
              >
                <option value="semua">Semua Kategori</option>
                {CASH_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Buku KAS Kelas Table */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Buku Catatan KAS Kelas
                </h3>
                <p className="text-xs text-slate-500">
                  Rincian penerimaan iuran KAS, sumbangan, serta pengeluaran kegiatan &amp; perlengkapan kelas.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {filteredCash.length} transaksi
              </span>
            </div>

            {filteredCash.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Belum ada catatan KAS kelas sesuai filter. Klik &ldquo;Catat KAS Masuk&rdquo; atau &ldquo;Catat KAS Keluar&rdquo;.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead className="bg-[#FAF8F2] border-b border-[#EAE6DB]">
                    <tr className="text-slate-600 font-semibold">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4">Kategori &amp; Uraian</th>
                      <th className="py-3 px-4">Jenis</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                      <th className="py-3 px-4">Catatan</th>
                      <th className="py-3 px-4">Pencatat</th>
                      <th className="py-3 px-4 text-right print:hidden">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE6DB]">
                    {filteredCash.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#FAF8F2] transition-colors">
                        <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                          {formatIndoDateShort(tx.date)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                          {tx.className}
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-block px-2 py-0.5 rounded bg-[#F1EFE7] border border-[#DDD9CE] text-[11px] font-semibold text-slate-700 mb-1">
                            {tx.category}
                          </span>
                          <p className="font-semibold text-slate-900">{tx.title}</p>
                          {tx.studentName && (
                            <p className="text-[11px] text-emerald-700">
                              Siswa: {tx.studentName}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold ${
                              tx.transactionType === 'Masuk'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-rose-50 border-rose-200 text-rose-800'
                            }`}
                          >
                            {tx.transactionType === 'Masuk' ? (
                              <ArrowDownLeft className="w-3 h-3" />
                            ) : (
                              <ArrowUpRight className="w-3 h-3" />
                            )}
                            {tx.transactionType}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold whitespace-nowrap ${
                            tx.transactionType === 'Masuk' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {tx.transactionType === 'Masuk' ? '+' : '-'}
                          {formatRupiah(tx.amount)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                          {tx.notes || '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 text-xs">{tx.teacherName}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap print:hidden">
                          {confirmDeleteCashId === tx.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === tx.id}
                                onClick={() => void handleDeleteCash(tx.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCashId(null)}
                                className="px-2 py-1 rounded border border-[#D4CFC2] bg-white text-xs text-slate-700 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditCashModal(tx)}
                                title="Edit Transaksi KAS"
                                className="p-1.5 rounded-lg text-slate-600 hover:text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCashId(tx.id)}
                                title="Hapus Transaksi KAS"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Catat / Edit Tabungan Siswa */}
      <AnimatePresence>
        {savingsModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setSavingsModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <PiggyBank className="w-5 h-5 text-[#064E3B]" />
                  <h3 className="text-base font-bold text-slate-900">
                    {editingSavings ? 'Edit Transaksi Tabungan' : 'Catat Transaksi Tabungan Siswa'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSavingsModalOpen(false)}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSavingsSubmit} className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {(['Setor', 'Tarik'] as StudentSavingsTransactionType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSavType(t)}
                      className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        savType === t
                          ? t === 'Setor'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-white border-[#D4CFC2] text-slate-700 hover:bg-[#FAF8F2]'
                      }`}
                    >
                      {t === 'Setor' ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                      <span>{t === 'Setor' ? 'Setor Tabungan' : 'Tarik Tabungan'}</span>
                    </button>
                  ))}
                </div>

                {!editingSavings && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                      <select
                        value={savClassId}
                        onChange={(e) => {
                          const nextCid = e.target.value;
                          setSavClassId(nextCid);
                          const firstStu = activeStudents.find((s) => s.classId === nextCid);
                          setSavStudentId(firstStu?.id || '');
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                      >
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                      <input
                        type="date"
                        required
                        value={savDate}
                        onChange={(e) => setSavDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                      />
                    </div>
                  </div>
                )}

                {editingSavings && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                    <input
                      type="date"
                      required
                      value={savDate}
                      onChange={(e) => setSavDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Siswa</label>
                  {editingSavings ? (
                    <div className="px-3 py-2 rounded-lg border border-[#EAE6DB] bg-[#F5F3EC] text-sm font-semibold text-slate-800">
                      {editingSavings.studentName} ({editingSavings.className})
                    </div>
                  ) : (
                    <select
                      required
                      value={savStudentId}
                      onChange={(e) => setSavStudentId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                    >
                      <option value="">-- Pilih Siswa --</option>
                      {savModalStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} — Saldo: {formatRupiah(studentBalanceMap.get(s.id)?.saldo || 0)}
                        </option>
                      ))}
                    </select>
                  )}
                  {savStudentId && (
                    <p className="text-xs text-emerald-800 mt-1 font-medium">
                      Saldo tersedia saat ini: {formatRupiah(Math.max(0, selectedSavStudentBalance))}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nominal (Rp)
                  </label>
                  <div className="relative">
                    <Banknote className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="number"
                      min={1}
                      max={LIMITS.SAVINGS_AMOUNT_MAX}
                      required
                      value={savAmount}
                      onChange={(e) => setSavAmount(e.target.value)}
                      placeholder="Contoh: 10000"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono text-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {QUICK_AMOUNTS.map((nom) => (
                      <button
                        key={nom}
                        type="button"
                        onClick={() => setSavAmount(String(nom))}
                        className="px-2 py-1 rounded border border-[#D4CFC2] bg-white text-[11px] font-mono text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 cursor-pointer"
                      >
                        {formatRupiah(nom)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.SAVINGS_NOTES_MAX}
                    value={savNotes}
                    onChange={(e) => setSavNotes(e.target.value)}
                    placeholder="Contoh: Setoran tabungan harian / keperluan sekolah"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                  <button
                    type="button"
                    onClick={() => setSavingsModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savSubmitting}
                    className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-emerald-950 disabled:opacity-50 cursor-pointer"
                  >
                    {savSubmitting
                      ? 'Menyimpan...'
                      : editingSavings
                      ? 'Simpan Perubahan'
                      : 'Simpan Transaksi'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal: Catat / Edit KAS Kelas */}
      <AnimatePresence>
        {cashModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setCashModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Wallet className="w-5 h-5 text-[#064E3B]" />
                  <h3 className="text-base font-bold text-slate-900">
                    {editingCash ? 'Edit Transaksi KAS Kelas' : 'Catat Transaksi KAS Kelas'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCashModalOpen(false)}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCashSubmit} className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {(['Masuk', 'Keluar'] as ClassCashTransactionType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setCashType(t);
                        if (!editingCash) {
                          setCashCategory(t === 'Masuk' ? 'Iuran KAS' : 'Kegiatan Kelas');
                        }
                      }}
                      className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        cashType === t
                          ? t === 'Masuk'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-white border-[#D4CFC2] text-slate-700 hover:bg-[#FAF8F2]'
                      }`}
                    >
                      {t === 'Masuk' ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                      <span>{t === 'Masuk' ? 'KAS Masuk' : 'KAS Keluar'}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                    {editingCash ? (
                      <div className="px-3 py-2 rounded-lg border border-[#EAE6DB] bg-[#F5F3EC] text-sm font-semibold text-slate-800">
                        {editingCash.className}
                      </div>
                    ) : (
                      <select
                        value={cashClassId}
                        onChange={(e) => {
                          setCashClassId(e.target.value);
                          setCashStudentId('');
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                      >
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                    <input
                      type="date"
                      required
                      value={cashDate}
                      onChange={(e) => setCashDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                    <select
                      value={cashCategory}
                      onChange={(e) => setCashCategory(e.target.value as ClassCashCategory)}
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                    >
                      {CASH_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Siswa Terkait (Opsional)
                    </label>
                    <select
                      value={cashStudentId}
                      onChange={(e) => {
                        const sid = e.target.value;
                        setCashStudentId(sid);
                        const stu = cashModalStudents.find((s) => s.id === sid);
                        if (stu && !cashTitle.trim()) {
                          setCashTitle(`${cashCategory} - ${stu.fullName}`);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                    >
                      <option value="">-- Umum / Tanpa Siswa --</option>
                      {cashModalStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Uraian / Judul Transaksi
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={LIMITS.CASH_TITLE_MAX}
                    value={cashTitle}
                    onChange={(e) => setCashTitle(e.target.value)}
                    placeholder={
                      cashType === 'Masuk'
                        ? 'Contoh: Iuran KAS Mingguan / Sumbangan Wali Murid'
                        : 'Contoh: Beli Sapu & Spidol Papan Tulis / Santunan Siswa Sakit'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nominal (Rp)
                  </label>
                  <div className="relative">
                    <Banknote className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="number"
                      min={1}
                      max={LIMITS.CASH_AMOUNT_MAX}
                      required
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                      placeholder="Contoh: 25000"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono text-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {QUICK_AMOUNTS.map((nom) => (
                      <button
                        key={nom}
                        type="button"
                        onClick={() => setCashAmount(String(nom))}
                        className="px-2 py-1 rounded border border-[#D4CFC2] bg-white text-[11px] font-mono text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 cursor-pointer"
                      >
                        {formatRupiah(nom)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.CASH_NOTES_MAX}
                    value={cashNotes}
                    onChange={(e) => setCashNotes(e.target.value)}
                    placeholder="Keterangan tambahan atau nomor nota..."
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-800"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                  <button
                    type="button"
                    onClick={() => setCashModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={cashSubmitting}
                    className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-emerald-950 disabled:opacity-50 cursor-pointer"
                  >
                    {cashSubmitting
                      ? 'Menyimpan...'
                      : editingCash
                      ? 'Simpan Perubahan'
                      : 'Simpan KAS Kelas'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
