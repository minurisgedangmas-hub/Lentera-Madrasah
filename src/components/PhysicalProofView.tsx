import { FormEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FileDown,
  Landmark,
  MoreVertical,
  Plus,
  Printer,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { LIMITS, todayIsoDate } from '../lib/validation';
import {
  createPhysicalProof,
  deletePhysicalProof,
  updatePhysicalProof,
} from '../services/schoolService';
import {
  FinanceTransactionRecord,
  MadrasahIdentity,
  PhysicalProofRecipientItem,
  PhysicalProofRecord,
  PublicProfile,
  TeacherRecord,
} from '../types/school';
import {
  exportPhysicalProofsSummaryToExcel,
  exportPhysicalProofToExcel,
} from '../utils/financeExcel';
import {
  downloadPhysicalProofPdf,
  isKkgPhysicalProof,
  resolveProofDisplayTitle,
  resolveProofSignaturePlace,
} from '../utils/physicalProofPdf';
import {
  formatReceiptIndoDate,
  formatReceiptRupiahNumber,
} from '../utils/receiptPdf';

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
] as const;

const UNIT_OPTIONS = ['Bulan', 'Pertemuan', 'Hari', 'Kegiatan', 'Paket', 'Kotak', 'Porsi', 'OB', 'OJ'];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function getMonthName(month: number): string {
  return MONTH_OPTIONS.find((m) => m.value === month)?.label || `Bulan ${month}`;
}

function detectDefaultSourceOfFunds(year: number, month: number, extraText = ''): string {
  const lower = extraText.toLowerCase();
  if (/tahap[\s_-]*(2|ii)\b|semester[\s_-]*2\b/.test(lower)) {
    return `BOS Tahap 2 Tahun ${year}`;
  }
  if (/tahap[\s_-]*(1|i)\b|semester[\s_-]*1\b/.test(lower)) {
    return `BOS Tahap 1 Tahun ${year}`;
  }
  const tahap = month >= 7 ? 2 : 1;
  return `BOS Tahap ${tahap} Tahun ${year}`;
}

function readSavedBendaharaName(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem('lentera_madrasah_kwitansi_defaults_v1');
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { namaBendahara?: string };
    return (parsed.namaBendahara || '').trim();
  } catch {
    return '';
  }
}

function createEmptyRecipient(defaultRole = 'Guru Madrasah', defaultUnit = 'Bulan'): PhysicalProofRecipientItem {
  return {
    recipientName: '',
    roleTitle: defaultRole,
    volume: 1,
    unitLabel: defaultUnit,
    unitRate: 0,
    grossAmount: 0,
    taxAmount: 0,
    netAmount: 0,
    notes: '',
  };
}

export function PhysicalProofView({
  proofs,
  bosTransactions,
  teachers,
  publicProfiles,
  madrasahIdentity,
  onBack,
  onOpenBos,
  onOpenErkam,
  onOpenKwitansi,
  onCreateBosExpenseFromProof,
}: {
  proofs: PhysicalProofRecord[];
  customProofTypes?: any[];
  bosTransactions: FinanceTransactionRecord[];
  teachers: TeacherRecord[];
  publicProfiles: PublicProfile[];
  madrasahIdentity?: MadrasahIdentity | null;
  onBack: () => void;
  onOpenBos: () => void;
  onOpenErkam: () => void;
  onOpenKwitansi: () => void;
  onCreateBosExpenseFromProof: (proof: PhysicalProofRecord) => void;
}) {
  const { firebaseUser, profile } = useAuth();
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [yearFilter, setYearFilter] = useState<'Semua' | number>('Semua');

  // Form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingProof, setEditingProof] = useState<PhysicalProofRecord | null>(null);
  const [title, setTitle] = useState('Daftar Penerima Honorarium Guru');
  const [budgetYear, setBudgetYear] = useState<number>(currentYear);
  const [budgetMonth, setBudgetMonth] = useState<number>(currentMonth);
  const [periodLabel, setPeriodLabel] = useState(`${getMonthName(currentMonth)} ${currentYear}`);
  const [proofDate, setProofDate] = useState(todayIsoDate());
  const [sourceOfFunds, setSourceOfFunds] = useState(
    detectDefaultSourceOfFunds(currentYear, currentMonth)
  );
  const [accountCode, setAccountCode] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [bosTransactionId, setBosTransactionId] = useState('');
  const [activityName, setActivityName] = useState('Honor Guru dan Pegawai');
  const [headmasterName, setHeadmasterName] = useState(
    madrasahIdentity?.namaKepalaMadrasah || ''
  );
  const [treasurerName, setTreasurerName] = useState(() => readSavedBendaharaName());
  const [signaturePlace, setSignaturePlace] = useState(() =>
    resolveProofSignaturePlace('', madrasahIdentity)
  );
  const [notes, setNotes] = useState('');
  const [recipients, setRecipients] = useState<PhysicalProofRecipientItem[]>([
    createEmptyRecipient('Guru Madrasah', 'Bulan'),
  ]);

  const [saving, setSaving] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [previewProof, setPreviewProof] = useState<PhysicalProofRecord | null>(null);
  const [onePageMode, setOnePageMode] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const openPreview = (proof: PhysicalProofRecord) => {
    setPreviewProof(proof);
    setOnePageMode(isKkgPhysicalProof(proof));
  };

  const handleDownloadPdf = async (proof: PhysicalProofRecord, explicitFitOnePage?: boolean) => {
    setDownloadingPdfId(proof.id);
    try {
      const fitOnePage =
        explicitFitOnePage !== undefined
          ? explicitFitOnePage
          : previewProof?.id === proof.id
          ? onePageMode
          : isKkgPhysicalProof(proof);
      await downloadPhysicalProofPdf(proof, madrasahIdentity, [], { fitOnePage });
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handlePrintProof = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const styleId = 'lentera-print-proof-page-rule';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      '@media print { @page { size: A4 landscape; margin: 7mm 8mm; } }';
    document.body.classList.add('printing-proof');

    const cleanup = () => {
      document.body.classList.remove('printing-proof');
      const existing = document.getElementById(styleId);
      if (existing) existing.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    // Fallback cleanup in case browser does not fire afterprint
    window.setTimeout(cleanup, 1500);
  };

  // Teacher / staff suggestion directory
  const staffDirectory = useMemo(() => {
    const entries: Array<{ name: string; role: string }> = [];
    const seen = new Set<string>();

    for (const t of teachers) {
      if (!t.isActive) continue;
      const key = t.fullName.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      entries.push({
        name: t.fullName.trim(),
        role: t.position?.trim() || 'Guru Madrasah',
      });
    }

    for (const p of publicProfiles) {
      if (p.roleLabel !== 'Guru' && p.roleLabel !== 'Admin') continue;
      const key = p.displayName.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      entries.push({
        name: p.displayName.trim(),
        role: p.departmentOrClass?.trim() || (p.roleLabel === 'Admin' ? 'Kepala / Pengelola' : 'Guru Madrasah'),
      });
    }

    return entries;
  }, [teachers, publicProfiles]);

  const bosOutTransactions = useMemo(
    () => bosTransactions.filter((t) => t.transactionType === 'Keluar'),
    [bosTransactions]
  );

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentYear, currentYear - 1, currentYear + 1]);
    proofs.forEach((p) => yrs.add(p.budgetYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [proofs, currentYear]);

  const filteredProofs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return proofs.filter((proof) => {
      if (yearFilter !== 'Semua' && proof.budgetYear !== yearFilter) return false;
      if (!q) return true;
      return (
        proof.title.toLowerCase().includes(q) ||
        proof.activityName.toLowerCase().includes(q) ||
        proof.periodLabel.toLowerCase().includes(q) ||
        (proof.accountCode || '').toLowerCase().includes(q) ||
        (proof.receiptNumber || '').toLowerCase().includes(q) ||
        proof.recipients.some(
          (r) =>
            r.recipientName.toLowerCase().includes(q) ||
            r.roleTitle.toLowerCase().includes(q)
        )
      );
    });
  }, [proofs, yearFilter, searchQuery]);

  const stats = useMemo(() => {
    const totalDocs = proofs.length;
    const totalRecipients = proofs.reduce((acc, p) => acc + (p.recipientCount || p.recipients.length), 0);
    const totalNet = proofs.reduce((acc, p) => acc + (p.totalNet || 0), 0);
    const linkedBos = proofs.filter((p) => Boolean(p.bosTransactionId || p.receiptNumber)).length;
    return { totalDocs, totalRecipients, totalNet, linkedBos };
  }, [proofs]);

  const liveTotals = useMemo(() => {
    const gross = recipients.reduce((acc, r) => acc + (r.grossAmount || 0), 0);
    const tax = recipients.reduce((acc, r) => acc + (r.taxAmount || 0), 0);
    const net = recipients.reduce((acc, r) => acc + (r.netAmount || 0), 0);
    return { gross, tax, net };
  }, [recipients]);

  const handleOpenAdd = () => {
    setFeedback(null);
    setEditingProof(null);
    const now = new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth() + 1;
    const nextPeriod = `${getMonthName(mo)} ${yr}`;
    setBudgetYear(yr);
    setBudgetMonth(mo);
    setPeriodLabel(nextPeriod);
    setProofDate(todayIsoDate());
    setSourceOfFunds(detectDefaultSourceOfFunds(yr, mo));
    setAccountCode('');
    setReceiptNumber('');
    setBosTransactionId('');
    setTitle(`Daftar Penerima Honorarium Guru (${nextPeriod})`);
    setActivityName('Honor Guru dan Pegawai');
    setHeadmasterName(madrasahIdentity?.namaKepalaMadrasah || '');
    setTreasurerName(readSavedBendaharaName() || '');
    setSignaturePlace(resolveProofSignaturePlace('', madrasahIdentity));
    setNotes('');

    if (staffDirectory.length > 0) {
      setRecipients(
        staffDirectory.slice(0, LIMITS.PROOF_RECIPIENTS_MAX).map((person) => ({
          recipientName: person.name,
          roleTitle: person.role,
          volume: 1,
          unitLabel: 'Bulan',
          unitRate: 0,
          grossAmount: 0,
          taxAmount: 0,
          netAmount: 0,
          notes: '',
        }))
      );
    } else {
      setRecipients([createEmptyRecipient('Guru Madrasah', 'Bulan')]);
    }
    setFormOpen(true);
  };

  const handleOpenEdit = (proof: PhysicalProofRecord) => {
    setFeedback(null);
    setEditingProof(proof);
    setTitle(proof.title);
    setBudgetYear(proof.budgetYear);
    setBudgetMonth(proof.budgetMonth);
    setPeriodLabel(proof.periodLabel);
    setProofDate(proof.proofDate);
    setSourceOfFunds(proof.sourceOfFunds);
    setAccountCode(proof.accountCode || '');
    setReceiptNumber(proof.receiptNumber || '');
    setBosTransactionId(proof.bosTransactionId || '');
    setActivityName(proof.activityName || '');
    setHeadmasterName(
      proof.headmasterName || madrasahIdentity?.namaKepalaMadrasah || ''
    );
    setTreasurerName(proof.treasurerName || readSavedBendaharaName() || '');
    setSignaturePlace(resolveProofSignaturePlace(proof.signaturePlace, madrasahIdentity));
    setNotes(proof.notes || '');
    setRecipients(
      proof.recipients.length > 0
        ? proof.recipients.map((r) => ({ ...r }))
        : [createEmptyRecipient()]
    );
    setFormOpen(true);
  };

  const handlePeriodSync = (nextYear: number, nextMonth: number) => {
    setBudgetYear(nextYear);
    setBudgetMonth(nextMonth);
    const nextPeriod = `${getMonthName(nextMonth)} ${nextYear}`;
    setPeriodLabel(nextPeriod);
  };

  const handleSelectBosTx = (txId: string) => {
    setBosTransactionId(txId);
    if (!txId) return;
    const tx = bosOutTransactions.find((item) => item.id === txId);
    if (!tx) return;

    const effDate = tx.realizationDate || tx.transactionDate || todayIsoDate();
    const parts = effDate.split('-').map(Number);
    const yr = parts[0] || budgetYear;
    const txText = `${tx.title || ''} ${tx.notes || ''}`.toLowerCase();
    const mentionedMonth = MONTH_OPTIONS.find((m) =>
      new RegExp(`\\b${m.label.toLowerCase()}\\b`, 'i').test(txText)
    );
    const mo = mentionedMonth?.value || parts[1] || budgetMonth;
    const nextPeriod = `${getMonthName(mo)} ${yr}`;

    setProofDate(effDate);
    setBudgetYear(yr);
    setBudgetMonth(mo);
    setPeriodLabel(nextPeriod);
    setAccountCode(tx.accountCode || '');
    setReceiptNumber(tx.receiptNumber || '');
    setActivityName(tx.title || activityName);
    setSourceOfFunds(
      detectDefaultSourceOfFunds(yr, mo, `${tx.accountCode || ''} ${tx.title || ''}`)
    );
  };

  const handleUpdateRecipient = (
    idx: number,
    patch: Partial<PhysicalProofRecipientItem>
  ) => {
    setRecipients((prev) =>
      prev.map((row, rIdx) => {
        if (rIdx !== idx) return row;
        const merged = { ...row, ...patch };
        const vol = Number.isFinite(Number(merged.volume))
          ? Math.max(0, Number(merged.volume))
          : 0;
        const rate = Number.isFinite(Number(merged.unitRate))
          ? Math.max(0, Math.round(Number(merged.unitRate)))
          : 0;
        const gross = Math.round(vol * rate);
        const tax = Math.min(
          gross,
          Number.isFinite(Number(merged.taxAmount))
            ? Math.max(0, Math.round(Number(merged.taxAmount)))
            : 0
        );
        const net = Math.max(0, gross - tax);
        return {
          ...merged,
          volume: vol,
          unitRate: rate,
          grossAmount: gross,
          taxAmount: tax,
          netAmount: net,
        };
      })
    );
  };

  const handleAddRecipientRow = () => {
    if (recipients.length >= LIMITS.PROOF_RECIPIENTS_MAX) return;
    const lastRow = recipients[recipients.length - 1];
    setRecipients((prev) => [
      ...prev,
      {
        recipientName: '',
        roleTitle: lastRow?.roleTitle || 'Guru Madrasah',
        volume: lastRow?.volume ?? 1,
        unitLabel: lastRow?.unitLabel || 'Bulan',
        unitRate: lastRow?.unitRate ?? 0,
        grossAmount: Math.round((lastRow?.volume ?? 1) * (lastRow?.unitRate ?? 0)),
        taxAmount: lastRow?.taxAmount ?? 0,
        netAmount: Math.max(
          0,
          Math.round((lastRow?.volume ?? 1) * (lastRow?.unitRate ?? 0)) -
            (lastRow?.taxAmount ?? 0)
        ),
        notes: '',
      },
    ]);
  };

  const handleLoadFromTeachers = () => {
    if (staffDirectory.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Belum ada data Guru / Staff aktif di menu Data Guru. Silakan isi baris penerima secara manual.',
      });
      return;
    }

    const existingNames = new Set(
      recipients.map((r) => r.recipientName.trim().toLowerCase()).filter(Boolean)
    );
    const defaultVol = recipients[0]?.volume ?? 1;
    const defaultUnit = recipients[0]?.unitLabel || 'Bulan';
    const defaultRate = recipients[0]?.unitRate ?? 0;
    const defaultTax = recipients[0]?.taxAmount ?? 0;

    const toAdd = staffDirectory
      .filter((person) => !existingNames.has(person.name.toLowerCase()))
      .map<PhysicalProofRecipientItem>((person) => {
        const gross = Math.round(defaultVol * defaultRate);
        const tax = Math.min(gross, defaultTax);
        return {
          recipientName: person.name,
          roleTitle: person.role,
          volume: defaultVol,
          unitLabel: defaultUnit,
          unitRate: defaultRate,
          grossAmount: gross,
          taxAmount: tax,
          netAmount: Math.max(0, gross - tax),
          notes: '',
        };
      });

    const nonBlankExisting = recipients.filter((r) => r.recipientName.trim().length > 0);
    const combined = [...nonBlankExisting, ...toAdd].slice(0, LIMITS.PROOF_RECIPIENTS_MAX);
    setRecipients(
      combined.length > 0 ? combined : [createEmptyRecipient('Guru Madrasah', defaultUnit)]
    );
  };

  const handleApplyFirstRateToAll = () => {
    if (recipients.length <= 1) return;
    const first = recipients[0];
    setRecipients((prev) =>
      prev.map((row) => {
        const gross = Math.round(first.volume * first.unitRate);
        const tax = Math.min(gross, first.taxAmount);
        return {
          ...row,
          volume: first.volume,
          unitLabel: first.unitLabel,
          unitRate: first.unitRate,
          grossAmount: gross,
          taxAmount: tax,
          netAmount: Math.max(0, gross - tax),
        };
      })
    );
  };

  const handleRemoveRecipientRow = (idx: number) => {
    if (recipients.length <= 1) return;
    setRecipients((prev) => prev.filter((_, rIdx) => rIdx !== idx));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;

    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setFeedback({ type: 'error', text: 'Judul bukti fisik minimal 2 karakter.' });
      return;
    }

    const validRecipients = recipients.filter((r) => r.recipientName.trim().length >= 1);
    if (validRecipients.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Masukkan minimal 1 nama penerima pada daftar bukti fisik.',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        proofType: 'honor_guru',
        proofTypeLabel: 'Daftar Penerima',
        title: cleanTitle,
        periodLabel: periodLabel.trim(),
        proofDate,
        budgetYear,
        budgetMonth,
        sourceOfFunds: sourceOfFunds.trim(),
        accountCode: accountCode.trim(),
        receiptNumber: receiptNumber.trim(),
        bosTransactionId: bosTransactionId.trim(),
        activityName: activityName.trim(),
        recipients: validRecipients,
        headmasterName: headmasterName.trim(),
        treasurerName: treasurerName.trim(),
        signaturePlace: signaturePlace.trim(),
        notes: notes.trim(),
      };

      if (editingProof) {
        await updatePhysicalProof(editingProof, payload);
        setFeedback({
          type: 'success',
          text: `Bukti fisik "${cleanTitle}" (${validRecipients.length} penerima) berhasil diperbarui.`,
        });
      } else {
        await createPhysicalProof({
          ...payload,
          actorUid: firebaseUser.uid,
          actorName: profile.displayName,
        });
        setFeedback({
          type: 'success',
          text: `Bukti fisik "${cleanTitle}" (${validRecipients.length} penerima) berhasil disimpan.`,
        });
      }
      setFormOpen(false);
      setEditingProof(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan bukti fisik.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (proof: PhysicalProofRecord) => {
    setDeletingId(proof.id);
    try {
      await deletePhysicalProof(proof);
      setConfirmDeleteId(null);
      if (previewProof?.id === proof.id) {
        setPreviewProof(null);
      }
      setFeedback({
        type: 'success',
        text: `Dokumen bukti fisik "${proof.title}" telah dihapus.`,
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 no-print">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Keuangan Madrasah</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenBos}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <Landmark className="w-4 h-4" />
            <span>BOS Madrasah</span>
          </button>
          <button
            type="button"
            onClick={onOpenErkam}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <ClipboardList className="w-4 h-4" />
            <span>ERKAM</span>
          </button>
          <button
            type="button"
            onClick={onOpenKwitansi}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Kwitansi</span>
          </button>
        </div>
      </div>

      {/* Executive Banner */}
      <div className="no-print bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F3D88B]">
            Submenu Keuangan Madrasah · Lampiran SPJ BOS
          </p>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
            Bukti Fisik &amp; Daftar Penerima Honor
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Buat dan cetak bukti fisik daftar penerima honor guru, bendahara, operator, petugas kebersihan, pembina ekstra, dan kegiatan lainnya dalam format PDF resmi &amp; Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {filteredProofs.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportPhysicalProofsSummaryToExcel({
                  proofs: filteredProofs,
                  typeLabels: {},
                  madrasahName: madrasahIdentity?.namaMadrasah,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-medium hover:bg-[#104A39] transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor Rekap (.xlsx)</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Bukti Fisik</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`no-print p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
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

      {/* Harmonized Institutional KPI Strip */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Total Dokumen Bukti Fisik</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 text-[#064E3B] flex items-center justify-center shrink-0">
              <FileCheck2 className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
            {stats.totalDocs} <span className="text-xs font-sans font-medium text-slate-500">Dokumen</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">Tersimpan &amp; siap cetak</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Total Baris Penerima</span>
            <span className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200/70 text-sky-700 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
            {stats.totalRecipients} <span className="text-xs font-sans font-medium text-slate-500">Orang</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">Guru, bendahara, operator &amp; staf</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Total Nominal Bersih</span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-[#064E3B] tabular-nums mt-2">
            {formatRupiah(stats.totalNet)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Akumulasi bersih disalurkan</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Terhubung Kode / BOS</span>
            <span className="w-8 h-8 rounded-lg bg-violet-50 border border-violet-200/70 text-violet-700 flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
            {stats.linkedBos} / {stats.totalDocs}
          </p>
          <p className="text-xs text-slate-500 mt-1">Memiliki nomor bukti / BOS</p>
        </div>
      </div>

      {/* Add / Edit Bukti Fisik Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="no-print bg-[#FCFBF8] border border-[#D8D3C6] rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                {editingProof
                  ? 'Perbarui Dokumen Bukti Fisik'
                  : 'Buat Dokumen Bukti Fisik / Daftar Penerima'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Lengkapi informasi dokumen dan daftar penerima honorarium, lalu simpan untuk cetak PDF resmi (A4 Landscape).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingProof(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-[#FCFBF8] text-slate-700 text-xs font-medium hover:bg-[#EAE7DC] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>

          <div className="p-6 space-y-5">
            {/* Optional Link to BOS Transaction */}
            {bosOutTransactions.length > 0 && (
              <div className="p-4 rounded-xl bg-[#E4EFE9]/55 border border-[#B8D5C6] space-y-1.5">
                <label className="block text-xs font-semibold text-[#064E3B]">
                  Sinkronisasi Otomatis dari Catatan Pengeluaran BOS (Opsional)
                </label>
                <select
                  value={bosTransactionId}
                  onChange={(e) => handleSelectBosTx(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#B8D5C6] bg-white text-xs sm:text-sm text-slate-900"
                >
                  <option value="">-- Isi Manual / Tanpa Tautan Transaksi BOS --</option>
                  {bosOutTransactions.map((tx) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.realizationDate || tx.transactionDate} ·{' '}
                      {tx.receiptNumber ? `[${tx.receiptNumber}] ` : ''}
                      {tx.title} ({formatRupiah(tx.amount)})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-600">
                  Jika dipilih, Nomor Kode, Nomor Bukti, Tanggal, Periode, Sumber Dana, dan Uraian Kegiatan otomatis tersinkron.
                </p>
              </div>
            )}

            {/* Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Judul Dokumen Bukti Fisik <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={LIMITS.PROOF_TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Daftar Penerima Honorarium Guru Bulan Januari 2026"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tanggal Pembayaran <span className="text-red-600">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={proofDate}
                  onChange={(e) => setProofDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Bulan Anggaran
                </label>
                <select
                  value={budgetMonth}
                  onChange={(e) => handlePeriodSync(budgetYear, Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {String(m.value).padStart(2, '0')} · {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tahun Anggaran
                </label>
                <select
                  value={budgetYear}
                  onChange={(e) => handlePeriodSync(Number(e.target.value), budgetMonth)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Keterangan Periode
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.PROOF_PERIOD_MAX}
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  placeholder="Contoh: Januari 2026 / Triwulan I"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Sumber Dana
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.PROOF_SOURCE_MAX}
                  value={sourceOfFunds}
                  onChange={(e) => setSourceOfFunds(e.target.value)}
                  placeholder="BOS Tahap 1 Tahun 2026"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Uraian Kegiatan / Keterangan SPJ
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.PROOF_ACTIVITY_MAX}
                  value={activityName}
                  onChange={(e) => setActivityName(e.target.value)}
                  placeholder="Contoh: Pembayaran Honorarium Guru"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nomor Kode (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.FINANCE_CODE_MAX}
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value)}
                  placeholder="INV/PENGELUARAN/..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nomor Bukti (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.FINANCE_RECEIPT_MAX}
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                  placeholder="Contoh: 080/BOS/MI.NI/2026"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kepala Madrasah (TTD)
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.HEADMASTER_MAX}
                  value={headmasterName}
                  onChange={(e) => setHeadmasterName(e.target.value)}
                  placeholder="Nama Kepala Madrasah"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Bendahara (TTD)
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.HEADMASTER_MAX}
                  value={treasurerName}
                  onChange={(e) => setTreasurerName(e.target.value)}
                  placeholder="Nama Bendahara Madrasah"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kedudukan / Tempat (TTD)
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.PROOF_PLACE_MAX}
                  value={signaturePlace}
                  onChange={(e) => setSignaturePlace(e.target.value)}
                  placeholder="Contoh: Lumajang"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.PROOF_NOTES_MAX}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan arsip internal..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>
            </div>

            {/* Recipients Table Editor */}
            <div className="border border-[#DDD9CE] rounded-xl overflow-hidden bg-white">
              <div className="px-4 py-3 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                    Daftar Penerima ({recipients.length} / {LIMITS.PROOF_RECIPIENTS_MAX} baris)
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Isi nama penerima, jabatan/tugas, volume, satuan, dan nominal honor per satuan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {proofs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const currentTitleLower = `${title} ${activityName}`.toLowerCase();
                        const isOperatorTarget = currentTitleLower.includes('operator') || currentTitleLower.endsWith('operator');
                        const isExtracurricularTarget = currentTitleLower.includes('ekstra') || currentTitleLower.includes('pembina');
                        const isCleaningTarget = currentTitleLower.includes('kebersihan') || currentTitleLower.includes('penjaga');
                        const isKkgTarget = /\b(kkg|kkm|mgmp)\b|transport/i.test(currentTitleLower);

                        const sorted = [...proofs].sort((a, b) => {
                          const timeA = a.createdAt?.toMillis?.() || 0;
                          const timeB = b.createdAt?.toMillis?.() || 0;
                          return timeB - timeA;
                        });

                        // Try to find a previous proof matching the same category / title type first
                        const matchedProof = sorted.find((p) => {
                          if (!p.recipients || p.recipients.length === 0) return false;
                          const pt = `${p.title || ''} ${p.activityName || ''}`.toLowerCase();
                          if (isKkgTarget && /\b(kkg|kkm|mgmp)\b|transport/i.test(pt)) return true;
                          if (isOperatorTarget && (pt.includes('operator') || pt.includes('tendik'))) return true;
                          if (isExtracurricularTarget && pt.includes('ekstra')) return true;
                          if (isCleaningTarget && (pt.includes('kebersihan') || pt.includes('penjaga'))) return true;
                          if (
                            !isKkgTarget &&
                            !isOperatorTarget &&
                            !isExtracurricularTarget &&
                            !isCleaningTarget &&
                            !pt.includes('operator') &&
                            !pt.includes('ekstra') &&
                            !pt.includes('kebersihan') &&
                            !/\b(kkg|kkm|mgmp)\b|transport/i.test(pt)
                          ) {
                            return true;
                          }
                          return false;
                        });

                        const targetProof = matchedProof || sorted.find((p) => p.recipients && p.recipients.length > 0);

                        if (!targetProof || !targetProof.recipients || targetProof.recipients.length === 0) {
                          setFeedback({ type: 'error', text: 'Belum ada dokumen bukti fisik sebelumnya dengan peruntukan yang sesuai.' });
                          return;
                        }

                        const copied: PhysicalProofRecipientItem[] = targetProof.recipients.map((r) => ({
                          recipientName: r.recipientName || '',
                          roleTitle: r.roleTitle || 'Guru Madrasah',
                          volume: r.volume ?? 1,
                          unitLabel: r.unitLabel || 'Bulan',
                          unitRate: r.unitRate ?? 0,
                          grossAmount: r.grossAmount ?? Math.round((r.volume ?? 1) * (r.unitRate ?? 0)),
                          taxAmount: r.taxAmount ?? 0,
                          netAmount: r.netAmount ?? Math.max(0, Math.round((r.volume ?? 1) * (r.unitRate ?? 0)) - (r.taxAmount ?? 0)),
                          notes: r.notes || '',
                        }));
                        setRecipients(copied);
                        setFeedback({
                          type: 'success',
                          text: `Berhasil menyalin ${copied.length} daftar penerima dari dokumen sejenis ("${targetProof.title}").`,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4A74A]/60 bg-[#FAF3DC] text-[#7A5B00] text-xs font-semibold hover:bg-[#F3E8B5] cursor-pointer"
                      title="Salin daftar penerima dari dokumen sebelumnya yang sesuai peruntukannya (honor guru, operator, dll.)"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin dari Dokumen Sesuai</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLoadFromTeachers}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B8D5C6] bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold hover:bg-[#D2E6DC] cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Muat dari Data Guru</span>
                  </button>
                  {recipients.length > 1 && (
                    <button
                      type="button"
                      onClick={handleApplyFirstRateToAll}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-700 text-xs font-medium hover:bg-[#F5F3EC] cursor-pointer"
                    >
                      <span>Samakan Nominal Baris 1</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={recipients.length >= LIMITS.PROOF_RECIPIENTS_MAX}
                    onClick={handleAddRecipientRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Baris</span>
                  </button>
                </div>
              </div>

              <datalist id="madrasah-staff-suggestions">
                {staffDirectory.map((person) => (
                  <option key={person.name} value={person.name}>
                    {person.role}
                  </option>
                ))}
              </datalist>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="border-b border-[#EAE6DB] bg-[#FAF8F2] text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                      <th className="py-2.5 px-3 w-10 text-center">No</th>
                      <th className="py-2.5 px-3 min-w-[180px]">Nama Penerima *</th>
                      <th className="py-2.5 px-3 min-w-[150px]">Jabatan / Tugas</th>
                      <th className="py-2.5 px-3 w-20 text-center">Vol</th>
                      <th className="py-2.5 px-3 w-28">Satuan</th>
                      <th className="py-2.5 px-3 w-36 text-right">Honor / Satuan (Rp)</th>
                      <th className="py-2.5 px-3 w-28 text-right">Pot. PPh (Rp)</th>
                      <th className="py-2.5 px-3 w-36 text-right">Jumlah Bersih</th>
                      <th className="py-2.5 px-3 w-12 text-center">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE6DB] text-xs sm:text-sm">
                    {recipients.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#FAF9F5]">
                        <td className="py-2 px-3 text-center font-mono text-xs text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            required
                            list="madrasah-staff-suggestions"
                            maxLength={LIMITS.DISPLAY_NAME_MAX}
                            value={row.recipientName}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              const matched = staffDirectory.find(
                                (s) => s.name.toLowerCase() === nextName.trim().toLowerCase()
                              );
                              handleUpdateRecipient(idx, {
                                recipientName: nextName,
                                ...(matched && !row.roleTitle.trim()
                                  ? { roleTitle: matched.role }
                                  : {}),
                              });
                            }}
                            placeholder="Nama lengkap penerima"
                            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            maxLength={LIMITS.TEACHER_POSITION_MAX}
                            value={row.roleTitle}
                            onChange={(e) =>
                              handleUpdateRecipient(idx, { roleTitle: e.target.value })
                            }
                            placeholder="Jabatan / Tugas"
                            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min={0}
                            max={10000}
                            step="any"
                            value={row.volume}
                            onChange={(e) =>
                              handleUpdateRecipient(idx, { volume: Number(e.target.value) })
                            }
                            className="w-full px-2 py-1.5 rounded-md border border-slate-300 bg-white font-mono text-xs text-center text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <select
                            value={row.unitLabel}
                            onChange={(e) =>
                              handleUpdateRecipient(idx, { unitLabel: e.target.value })
                            }
                            className="w-full px-2 py-1.5 rounded-md border border-slate-300 bg-white text-xs text-slate-900"
                          >
                            {UNIT_OPTIONS.map((unit) => (
                              <option key={unit} value={unit}>
                                {unit}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.unitRate === 0 ? '' : String(row.unitRate)}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^0-9]/g, '');
                              handleUpdateRecipient(idx, {
                                unitRate: digits ? Number(digits) : 0,
                              });
                            }}
                            placeholder="0"
                            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white font-mono text-xs text-right text-slate-900 tabular-nums"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={row.taxAmount === 0 ? '' : String(row.taxAmount)}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^0-9]/g, '');
                              handleUpdateRecipient(idx, {
                                taxAmount: digits ? Number(digits) : 0,
                              });
                            }}
                            placeholder="0"
                            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 bg-white font-mono text-xs text-right text-slate-900 tabular-nums"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-xs sm:text-sm font-bold text-[#064E3B] tabular-nums">
                          {formatRupiah(row.netAmount)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            disabled={recipients.length <= 1}
                            onClick={() => handleRemoveRecipientRow(idx)}
                            title="Hapus baris"
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F5F3EC] border-t border-[#DDD9CE] text-xs font-bold text-slate-900">
                      <td colSpan={5} className="py-2.5 px-3 text-right uppercase">
                        Total Keseluruhan
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        Kotor: {formatRupiah(liveTotals.gross)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                        {liveTotals.tax > 0 ? formatRupiah(liveTotals.tax) : 'Rp 0'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-sm tabular-nums text-[#064E3B]">
                        {formatRupiah(liveTotals.net)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>

          <div className="px-6 py-4 border-t border-[#EAE6DB] bg-[#F5F3EC] flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Total Bersih:{' '}
              <strong className="font-mono text-slate-900">{formatRupiah(liveTotals.net)}</strong> (
              {recipients.length} baris penerima)
            </p>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
            >
              {saving
                ? 'Menyimpan...'
                : editingProof
                ? 'Perbarui Bukti Fisik'
                : 'Simpan Bukti Fisik'}
            </button>
          </div>
        </form>
      )}

      {/* Official Print / PDF Preview Panel */}
      {previewProof && (
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
          <div className="no-print px-5 py-3.5 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Pratinjau Dokumen Bukti Fisik Resmi
                </h2>
                {isKkgPhysicalProof(previewProof) && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold">
                    KKG · Otomatis 1 Lembar
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600">
                {onePageMode
                  ? 'Mode 1 Lembar aktif: PDF & Cetak dipadatkan agar seluruh baris dan tanda tangan muat dalam 1 halaman A4 Landscape.'
                  : 'Siap diunduh sebagai PDF (A4 Landscape), Ekspor Excel, atau dicetak langsung.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnePageMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  onePageMode
                    ? 'bg-emerald-50 border-emerald-400 text-[#064E3B]'
                    : 'bg-white border-[#D4CFC2] text-slate-700 hover:bg-[#F5F3EC]'
                }`}
              >
                <CheckCircle2 className={`w-3.5 h-3.5 ${onePageMode ? 'text-[#064E3B]' : 'text-slate-400'}`} />
                <span>{onePageMode ? '1 Lembar: Aktif' : 'Padatkan 1 Lembar'}</span>
              </button>
              <button
                type="button"
                disabled={downloadingPdfId === previewProof.id}
                onClick={() => void handleDownloadPdf(previewProof, onePageMode)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{downloadingPdfId === previewProof.id ? 'Menyiapkan PDF...' : 'Unduh PDF (A4)'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportPhysicalProofToExcel({
                    proof: previewProof,
                    madrasahName: madrasahIdentity?.namaMadrasah,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-800 text-xs font-semibold hover:bg-[#F5F3EC] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor Excel</span>
              </button>
              <button
                type="button"
                onClick={handlePrintProof}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-800 text-xs font-semibold hover:bg-[#F5F3EC] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak / Print</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewProof(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-600 text-xs font-medium hover:bg-[#EAE7DC] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>
          </div>

          {/* Printable A4 Sheet */}
          <div className="p-4 sm:p-6 bg-[#EFECE3] print:p-0 print:bg-white overflow-x-auto">
            <div
              className={`print-proof-sheet ${
                onePageMode ? 'print-proof-onepage p-4 sm:p-5' : 'p-6 sm:p-8'
              } bg-white border border-slate-900 text-slate-950 min-w-[780px] max-w-[1040px] mx-auto shadow-sm print:shadow-none print:border-none`}
            >
              <div
                className={`text-center border-b-2 border-slate-900 ${
                  onePageMode ? 'pb-2 mb-2.5' : 'pb-3 mb-4'
                }`}
              >
                <h3
                  className={`${
                    onePageMode ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                  } font-bold uppercase tracking-wide`}
                >
                  {resolveProofDisplayTitle(previewProof, [])}
                </h3>
                <p className="text-xs sm:text-sm font-bold uppercase mt-0.5">
                  {madrasahIdentity?.namaMadrasah || 'MI Nurul Islam Gedangmas'}
                </p>
                {madrasahIdentity?.alamat && (
                  <p className="text-[11px] text-slate-700 mt-0.5">{madrasahIdentity.alamat}</p>
                )}
              </div>

              <div
                className={`grid grid-cols-2 gap-x-8 ${
                  onePageMode ? 'gap-y-0.5 text-[11px] mb-2.5' : 'gap-y-1 text-xs mb-4'
                }`}
              >
                <div className="flex gap-2">
                  <span className="w-32 shrink-0">Tahun / Periode</span>
                  <span>:</span>
                  <span className="font-semibold">
                    {previewProof.budgetYear}
                    {previewProof.periodLabel ? ` · ${previewProof.periodLabel}` : ''}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-28 shrink-0">Uraian Kegiatan</span>
                  <span>:</span>
                  <span className="font-semibold">{previewProof.activityName || '-'}</span>
                </div>
                <div className="flex gap-2">
                  <span className="w-32 shrink-0">Nomor Kode</span>
                  <span>:</span>
                  <span className="font-mono font-semibold break-all">
                    {previewProof.accountCode || '-'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-28 shrink-0">Sumber Dana</span>
                  <span>:</span>
                  <span className="font-semibold">{previewProof.sourceOfFunds || '-'}</span>
                </div>
                <div className="flex gap-2">
                  <span className="w-32 shrink-0">Nomor Bukti</span>
                  <span>:</span>
                  <span className="font-mono font-semibold">
                    {previewProof.receiptNumber || '-'}
                  </span>
                </div>
              </div>

              <table
                className={`w-full border-collapse border border-slate-900 ${
                  onePageMode ? 'text-[11px]' : 'text-xs'
                }`}
              >
                <thead>
                  <tr className="bg-slate-100 text-center font-bold">
                    <th className={`border border-slate-900 px-1.5 w-9 ${onePageMode ? 'py-1' : 'py-2'}`}>No.</th>
                    <th className={`border border-slate-900 px-2 ${onePageMode ? 'py-1' : 'py-2'}`}>Nama Penerima</th>
                    <th className={`border border-slate-900 px-2 ${onePageMode ? 'py-1' : 'py-2'}`}>Jabatan / Tugas</th>
                    <th className={`border border-slate-900 px-1.5 w-12 ${onePageMode ? 'py-1' : 'py-2'}`}>Vol</th>
                    <th className={`border border-slate-900 px-1.5 w-16 ${onePageMode ? 'py-1' : 'py-2'}`}>Satuan</th>
                    <th className={`border border-slate-900 px-2 w-24 ${onePageMode ? 'py-1' : 'py-2'}`}>Honor / Satuan</th>
                    <th className={`border border-slate-900 px-2 w-24 ${onePageMode ? 'py-1' : 'py-2'}`}>Jumlah Kotor</th>
                    <th className={`border border-slate-900 px-2 w-20 ${onePageMode ? 'py-1' : 'py-2'}`}>PPh</th>
                    <th className={`border border-slate-900 px-2 w-28 ${onePageMode ? 'py-1' : 'py-2'}`}>Jumlah Bersih</th>
                    <th className={`border border-slate-900 px-2 w-40 ${onePageMode ? 'py-1' : 'py-2'}`}>Tanda Tangan</th>
                  </tr>
                </thead>
                <tbody>
                  {previewProof.recipients.map((item, idx) => (
                    <tr key={idx}>
                      <td className={`border border-slate-900 px-1.5 text-center ${onePageMode ? 'py-1' : 'py-2'}`}>{idx + 1}</td>
                      <td className={`border border-slate-900 px-2 font-semibold ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {item.recipientName}
                      </td>
                      <td className={`border border-slate-900 px-2 ${onePageMode ? 'py-1' : 'py-2'}`}>{item.roleTitle || '-'}</td>
                      <td className={`border border-slate-900 px-1.5 text-center ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {item.volume}
                      </td>
                      <td className={`border border-slate-900 px-1.5 text-center ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {item.unitLabel}
                      </td>
                      <td className={`border border-slate-900 px-2 text-right font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {formatReceiptRupiahNumber(item.unitRate)}
                      </td>
                      <td className={`border border-slate-900 px-2 text-right font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {formatReceiptRupiahNumber(item.grossAmount)}
                      </td>
                      <td className={`border border-slate-900 px-2 text-right font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {item.taxAmount > 0 ? formatReceiptRupiahNumber(item.taxAmount) : '-'}
                      </td>
                      <td className={`border border-slate-900 px-2 text-right font-mono font-bold ${onePageMode ? 'py-1' : 'py-2'}`}>
                        {formatReceiptRupiahNumber(item.netAmount)}
                      </td>
                      <td className={`border border-slate-900 px-2 text-[11px] font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                        <div className={idx % 2 === 0 ? 'text-left' : 'text-right'}>
                          {idx + 1}. ................
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={6} className={`border border-slate-900 px-2 text-right ${onePageMode ? 'py-1' : 'py-2'}`}>
                      JUMLAH TOTAL
                    </td>
                    <td className={`border border-slate-900 px-2 text-right font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                      Rp {formatReceiptRupiahNumber(previewProof.totalGross)}
                    </td>
                    <td className={`border border-slate-900 px-2 text-right font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                      {previewProof.totalTax > 0
                        ? `Rp ${formatReceiptRupiahNumber(previewProof.totalTax)}`
                        : '-'}
                    </td>
                    <td className={`border border-slate-900 px-2 text-right font-mono ${onePageMode ? 'py-1' : 'py-2'}`}>
                      Rp {formatReceiptRupiahNumber(previewProof.totalNet)}
                    </td>
                    <td className={`border border-slate-900 px-2 ${onePageMode ? 'py-1' : 'py-2'}`} />
                  </tr>
                </tfoot>
              </table>

              <div
                className={`print-proof-sig flex justify-between items-start gap-6 ${
                  onePageMode ? 'mt-4 text-[11px]' : 'mt-7 text-xs'
                }`}
              >
                <div className="pl-6">
                  <p>Mengetahui,</p>
                  <p>Kepala Madrasah</p>
                  <p>{madrasahIdentity?.namaMadrasah || 'MI Nurul Islam Gedangmas'}</p>
                  <div className={`print-proof-sig-gap ${onePageMode ? 'h-10' : 'h-14'}`} />
                  <p className="font-bold underline underline-offset-2">
                    {previewProof.headmasterName || madrasahIdentity?.namaKepalaMadrasah || '-'}
                  </p>
                </div>

                <div className="pr-8">
                  <p>
                    {resolveProofSignaturePlace(previewProof.signaturePlace, madrasahIdentity)},{' '}
                    {formatReceiptIndoDate(previewProof.proofDate)}
                  </p>
                  <p>Bendahara</p>
                  <p>{madrasahIdentity?.namaMadrasah || 'MI Nurul Islam Gedangmas'}</p>
                  <div className={`print-proof-sig-gap ${onePageMode ? 'h-10' : 'h-14'}`} />
                  <p className="font-bold underline underline-offset-2">
                    {previewProof.treasurerName || '-'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* List of Saved Bukti Fisik Documents */}
      <div className="no-print bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#064E3B]" />
            <h2 className="text-base font-semibold text-slate-900">
              Arsip Dokumen Bukti Fisik ({filteredProofs.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul, nama penerima, bukti..."
                className="pl-9 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-900 w-60"
              />
            </div>

            <select
              value={yearFilter === 'Semua' ? 'Semua' : String(yearFilter)}
              onChange={(e) =>
                setYearFilter(e.target.value === 'Semua' ? 'Semua' : Number(e.target.value))
              }
              className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-mono font-medium text-slate-800"
            >
              <option value="Semua">Semua Tahun</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EAE6DB] bg-[#FAF8F2] text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">Tanggal &amp; Periode</th>
                <th className="py-3 px-4">Judul Dokumen</th>
                <th className="py-3 px-4">Kode / Bukti &amp; Sumber</th>
                <th className="py-3 px-4 text-center">Penerima</th>
                <th className="py-3 px-4 text-right">Total Bersih</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6DB] text-sm">
              {filteredProofs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-500">
                    Belum ada dokumen bukti fisik. Klik tombol <strong>Buat Bukti Fisik</strong> untuk mulai membuat dokumen baru.
                  </td>
                </tr>
              ) : (
                filteredProofs.map((proof) => {
                  const previewNames = proof.recipients
                    .slice(0, 3)
                    .map((r) => r.recipientName)
                    .join(', ');
                  const extraCount = Math.max(0, proof.recipients.length - 3);
                  return (
                    <tr key={proof.id} className="hover:bg-[#FAF9F5]">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {proof.proofDate}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {proof.periodLabel || `${getMonthName(proof.budgetMonth)} ${proof.budgetYear}`}
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-slate-900">
                            {resolveProofDisplayTitle(proof, [])}
                          </p>
                          {isKkgPhysicalProof(proof) && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#064E3B] text-[10px] font-semibold">
                              1 Lembar
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {previewNames}
                          {extraCount > 0 ? ` (+${extraCount} lainnya)` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono text-[11px] text-slate-800">
                          {proof.receiptNumber ? `Bukti: ${proof.receiptNumber}` : 'Belum ada No. Bukti'}
                        </p>
                        {proof.accountCode && (
                          <p className="font-mono text-[10px] text-slate-500 truncate max-w-[200px]">
                            {proof.accountCode}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          {proof.sourceOfFunds || '-'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-900 font-mono text-xs font-semibold">
                          {proof.recipientCount} org
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#064E3B] whitespace-nowrap tabular-nums">
                        {formatRupiah(proof.totalNet)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === proof.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === proof.id}
                              onClick={() => void handleDelete(proof)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {deletingId === proof.id ? '...' : 'Yakin Hapus'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5 relative">
                            <button
                              type="button"
                              onClick={() => openPreview(proof)}
                              title="Pratinjau & Cetak Dokumen"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#F3D88B]" />
                              <span>Pratinjau</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingPdfId === proof.id}
                              onClick={() => void handleDownloadPdf(proof)}
                              title="Unduh PDF Resmi (A4)"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-700 text-xs font-semibold hover:bg-[#F5F3EC] cursor-pointer disabled:opacity-50"
                            >
                              <FileDown className="w-3.5 h-3.5 text-[#064E3B]" />
                              <span>{downloadingPdfId === proof.id ? '...' : 'PDF'}</span>
                            </button>

                            <div className="relative">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenActionMenuId((prev) => (prev === proof.id ? null : proof.id))
                                }
                                aria-label="Aksi lainnya"
                                title="Aksi lainnya"
                                className="p-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-600 hover:bg-[#F5F3EC] hover:text-slate-900 cursor-pointer"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>

                              {openActionMenuId === proof.id && (
                                <div className="absolute right-0 top-full mt-1 z-30 w-48 rounded-xl border border-[#DDD9CE] bg-white shadow-lg py-1 text-left">
                                  {!proof.bosTransactionId && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenActionMenuId(null);
                                        onCreateBosExpenseFromProof(proof);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                                    >
                                      <Landmark className="w-3.5 h-3.5" />
                                      <span>Catat ke BOS Madrasah</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      handleOpenEdit(proof);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                                    <span>Edit Bukti Fisik</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenActionMenuId(null);
                                      setConfirmDeleteId(proof.id);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer border-t border-[#F0EDE4]"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Hapus Dokumen</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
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
  );
}
