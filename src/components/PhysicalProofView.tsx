import { FormEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FileDown,
  Landmark,
  Plus,
  Printer,
  Search,
  Trash2,
  Users,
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
  PhysicalProofType,
  PublicProfile,
  TeacherRecord,
} from '../types/school';
import {
  exportPhysicalProofsSummaryToExcel,
  exportPhysicalProofToExcel,
} from '../utils/financeExcel';
import {
  downloadPhysicalProofPdf,
  PHYSICAL_PROOF_TYPE_LABELS,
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

const PROOF_TEMPLATES: Array<{
  type: PhysicalProofType;
  shortLabel: string;
  defaultTitle: string;
  defaultRole: string;
  defaultActivity: string;
  defaultUnit: string;
  badgeClass: string;
}> = [
  {
    type: 'honor_guru',
    shortLabel: 'Honor Guru',
    defaultTitle: 'Daftar Penerima Honorarium Guru',
    defaultRole: 'Guru Madrasah',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
  },
  {
    type: 'honor_bendahara',
    shortLabel: 'Honor Bendahara',
    defaultTitle: 'Daftar Penerima Honorarium Bendahara BOS',
    defaultRole: 'Bendahara Madrasah',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
  },
  {
    type: 'honor_operator',
    shortLabel: 'Honor Operator',
    defaultTitle: 'Daftar Penerima Honorarium Operator Madrasah',
    defaultRole: 'Operator Madrasah',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100',
  },
  {
    type: 'honor_kebersihan',
    shortLabel: 'Petugas Kebersihan',
    defaultTitle: 'Daftar Penerima Honorarium Petugas Kebersihan',
    defaultRole: 'Petugas Kebersihan',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100',
  },
  {
    type: 'honor_ekstra',
    shortLabel: 'Pembina Ekstra',
    defaultTitle: 'Daftar Penerima Honorarium Pembina Ekstrakurikuler',
    defaultRole: 'Pembina Ekstrakurikuler',
    defaultActivity: 'Kegiatan Pramuka / Ekstrakurikuler',
    defaultUnit: 'Pertemuan',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
  },
  {
    type: 'honor_panitia',
    shortLabel: 'Panitia / ANBK / Ujian',
    defaultTitle: 'Daftar Penerima Honorarium Panitia / Proktor / Pengawas',
    defaultRole: 'Panitia Kegiatan',
    defaultActivity: 'Kegiatan ANBK / Ujian Madrasah',
    defaultUnit: 'Kegiatan',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100',
  },
  {
    type: 'honor_ppdb',
    shortLabel: 'Panitia PPDB',
    defaultTitle: 'Daftar Penerima Honorarium Panitia PPDB',
    defaultRole: 'Panitia PPDB',
    defaultActivity: 'Penerimaan Peserta Didik Baru (PPDB)',
    defaultUnit: 'Kegiatan',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
  },
  {
    type: 'honor_ujian',
    shortLabel: 'Panitia Ujian / Asesmen',
    defaultTitle: 'Daftar Penerima Honorarium Panitia & Pengawas Ujian',
    defaultRole: 'Pengawas / Panitia Ujian',
    defaultActivity: 'Penyelenggaraan Ujian / Asesmen Madrasah',
    defaultUnit: 'Hari',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
  },
  {
    type: 'transport_kegiatan',
    shortLabel: 'Transport Kegiatan',
    defaultTitle: 'Daftar Penerima Transport Kegiatan',
    defaultRole: 'Peserta / Utusan Madrasah',
    defaultActivity: 'Kegiatan KKM/KKG/MGMP',
    defaultUnit: 'Hari',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100',
  },
  {
    type: 'konsumsi_kegiatan',
    shortLabel: 'Konsumsi Kegiatan',
    defaultTitle: 'Daftar Penerima / Pengeluaran Konsumsi Kegiatan',
    defaultRole: 'Panitia / Peserta Kegiatan',
    defaultActivity: 'Konsumsi Rapat / Kegiatan Madrasah',
    defaultUnit: 'Paket',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200 hover:bg-cyan-100',
  },
  {
    type: 'bukti_lainnya',
    shortLabel: 'Bukti Fisik Lainnya',
    defaultTitle: 'Daftar Tanda Terima Pembayaran',
    defaultRole: 'Penerima',
    defaultActivity: 'Operasional Madrasah',
    defaultUnit: 'Kegiatan',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100',
  },
];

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
  const [typeFilter, setTypeFilter] = useState<'Semua' | PhysicalProofType>('Semua');
  const [yearFilter, setYearFilter] = useState<'Semua' | number>('Semua');

  // Form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingProof, setEditingProof] = useState<PhysicalProofRecord | null>(null);
  const [proofType, setProofType] = useState<PhysicalProofType>('honor_guru');
  const [title, setTitle] = useState('Daftar Penerima Honorarium Guru');
  const [manualTitle, setManualTitle] = useState(false);
  const [budgetYear, setBudgetYear] = useState<number>(currentYear);
  const [budgetMonth, setBudgetMonth] = useState<number>(currentMonth);
  const [periodLabel, setPeriodLabel] = useState(`${getMonthName(currentMonth)} ${currentYear}`);
  const [manualPeriodLabel, setManualPeriodLabel] = useState(false);
  const [proofDate, setProofDate] = useState(todayIsoDate());
  const [sourceOfFunds, setSourceOfFunds] = useState(
    detectDefaultSourceOfFunds(currentYear, currentMonth)
  );
  const [manualSourceOfFunds, setManualSourceOfFunds] = useState(false);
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
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [previewProof, setPreviewProof] = useState<PhysicalProofRecord | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const handleDownloadPdf = async (proof: PhysicalProofRecord) => {
    setDownloadingPdfId(proof.id);
    try {
      await downloadPhysicalProofPdf(proof, madrasahIdentity);
    } finally {
      setDownloadingPdfId(null);
    }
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
      if (typeFilter !== 'Semua' && proof.proofType !== typeFilter) return false;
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
  }, [proofs, typeFilter, yearFilter, searchQuery]);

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

  const buildSyncedTitle = (
    targetType: PhysicalProofType,
    year: number,
    month: number,
    customPeriod?: string
  ) => {
    const tpl =
      PROOF_TEMPLATES.find((item) => item.type === targetType) || PROOF_TEMPLATES[0];
    const cleanPeriod = (customPeriod || '').trim() || `${getMonthName(month)} ${year}`;
    return `${tpl.defaultTitle} (${cleanPeriod})`;
  };

  const applyTemplateToForm = (
    targetType: PhysicalProofType,
    resetRows = true,
    overridePeriod?: { year: number; month: number; label?: string }
  ) => {
    const tpl =
      PROOF_TEMPLATES.find((item) => item.type === targetType) || PROOF_TEMPLATES[0];
    const targetYr = overridePeriod?.year ?? budgetYear;
    const targetMo = overridePeriod?.month ?? budgetMonth;
    const targetLabel =
      overridePeriod?.label ??
      (manualPeriodLabel ? periodLabel : `${getMonthName(targetMo)} ${targetYr}`);
    setProofType(targetType);
    if (!manualTitle || resetRows) {
      setTitle(buildSyncedTitle(targetType, targetYr, targetMo, targetLabel));
    }
    setActivityName(tpl.defaultActivity);

    if (resetRows) {
      if (targetType === 'honor_guru' && staffDirectory.length > 0) {
        setRecipients(
          staffDirectory.slice(0, LIMITS.PROOF_RECIPIENTS_MAX).map((person) => ({
            recipientName: person.name,
            roleTitle: person.role,
            volume: 1,
            unitLabel: tpl.defaultUnit,
            unitRate: 0,
            grossAmount: 0,
            taxAmount: 0,
            netAmount: 0,
            notes: '',
          }))
        );
      } else if (targetType === 'honor_bendahara') {
        const bendaharaFromStaff = staffDirectory.find((s) =>
          /bendahara/i.test(s.role)
        );
        const defaultName =
          bendaharaFromStaff?.name || treasurerName || readSavedBendaharaName() || '';
        setRecipients([
          {
            recipientName: defaultName,
            roleTitle: 'Bendahara BOS Madrasah',
            volume: 1,
            unitLabel: tpl.defaultUnit,
            unitRate: 0,
            grossAmount: 0,
            taxAmount: 0,
            netAmount: 0,
            notes: '',
          },
        ]);
      } else if (targetType === 'honor_operator') {
        const opFromStaff = staffDirectory.find((s) => /operator|emis/i.test(s.role));
        setRecipients([
          {
            recipientName: opFromStaff?.name || '',
            roleTitle: 'Operator Madrasah',
            volume: 1,
            unitLabel: tpl.defaultUnit,
            unitRate: 0,
            grossAmount: 0,
            taxAmount: 0,
            netAmount: 0,
            notes: '',
          },
        ]);
      } else {
        setRecipients([createEmptyRecipient(tpl.defaultRole, tpl.defaultUnit)]);
      }
    }
  };

  const handleOpenAdd = (initialType: PhysicalProofType = 'honor_guru') => {
    setFeedback(null);
    setEditingProof(null);
    const now = new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth() + 1;
    const nextPeriod = `${getMonthName(mo)} ${yr}`;
    setBudgetYear(yr);
    setBudgetMonth(mo);
    setPeriodLabel(nextPeriod);
    setManualPeriodLabel(false);
    setManualTitle(false);
    setProofDate(todayIsoDate());
    setSourceOfFunds(detectDefaultSourceOfFunds(yr, mo));
    setManualSourceOfFunds(false);
    setAccountCode('');
    setReceiptNumber('');
    setBosTransactionId('');
    setHeadmasterName(madrasahIdentity?.namaKepalaMadrasah || '');
    setTreasurerName(readSavedBendaharaName() || '');
    setSignaturePlace(resolveProofSignaturePlace('', madrasahIdentity));
    setNotes('');
    applyTemplateToForm(initialType, true, { year: yr, month: mo, label: nextPeriod });
    setFormOpen(true);
  };

  const handleOpenEdit = (proof: PhysicalProofRecord) => {
    setFeedback(null);
    setEditingProof(proof);
    setProofType(proof.proofType);
    const syncedTitle = resolveProofDisplayTitle(proof);
    setTitle(syncedTitle);
    const isTemplatePattern = PROOF_TEMPLATES.some(
      (tpl) =>
        syncedTitle.trim() === tpl.defaultTitle ||
        syncedTitle.trim().startsWith(`${tpl.defaultTitle} (`)
    );
    setManualTitle(!isTemplatePattern);
    setBudgetYear(proof.budgetYear);
    setBudgetMonth(proof.budgetMonth);
    setPeriodLabel(proof.periodLabel);
    const isDefaultPeriod =
      !proof.periodLabel.trim() ||
      proof.periodLabel.trim().toLowerCase() ===
        `${getMonthName(proof.budgetMonth)} ${proof.budgetYear}`.toLowerCase();
    setManualPeriodLabel(!isDefaultPeriod);
    setProofDate(proof.proofDate);
    setSourceOfFunds(proof.sourceOfFunds);
    const isDefaultSource =
      !proof.sourceOfFunds.trim() ||
      proof.sourceOfFunds.trim().toLowerCase() ===
        detectDefaultSourceOfFunds(
          proof.budgetYear,
          proof.budgetMonth,
          proof.accountCode || ''
        ).toLowerCase();
    setManualSourceOfFunds(!isDefaultSource);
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
    const nextPeriod = !manualPeriodLabel ? `${getMonthName(nextMonth)} ${nextYear}` : periodLabel;
    if (!manualPeriodLabel) {
      setPeriodLabel(nextPeriod);
    }
    if (!manualTitle) {
      setTitle(buildSyncedTitle(proofType, nextYear, nextMonth, nextPeriod));
    }
    if (!manualSourceOfFunds) {
      setSourceOfFunds(detectDefaultSourceOfFunds(nextYear, nextMonth, accountCode));
    }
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
    setManualPeriodLabel(false);
    setPeriodLabel(nextPeriod);
    if (!manualTitle) {
      setTitle(buildSyncedTitle(proofType, yr, mo, nextPeriod));
    }
    setAccountCode(tx.accountCode || '');
    setReceiptNumber(tx.receiptNumber || '');
    setActivityName(tx.title || activityName);
    setSourceOfFunds(
      detectDefaultSourceOfFunds(yr, mo, `${tx.accountCode || ''} ${tx.title || ''}`)
    );
    setManualSourceOfFunds(false);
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
    const tpl = PROOF_TEMPLATES.find((t) => t.type === proofType);
    const lastRow = recipients[recipients.length - 1];
    setRecipients((prev) => [
      ...prev,
      {
        recipientName: '',
        roleTitle: lastRow?.roleTitle || tpl?.defaultRole || 'Guru Madrasah',
        volume: lastRow?.volume ?? 1,
        unitLabel: lastRow?.unitLabel || tpl?.defaultUnit || 'Bulan',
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
    const tpl = PROOF_TEMPLATES.find((t) => t.type === proofType);
    const defaultVol = recipients[0]?.volume ?? 1;
    const defaultUnit = recipients[0]?.unitLabel || tpl?.defaultUnit || 'Bulan';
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
      combined.length > 0 ? combined : [createEmptyRecipient(tpl?.defaultRole, defaultUnit)]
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

    const rawCleanTitle = title.trim();
    if (rawCleanTitle.length < 2) {
      setFeedback({ type: 'error', text: 'Judul bukti fisik minimal 2 karakter.' });
      return;
    }
    const cleanTitle = resolveProofDisplayTitle({
      title: rawCleanTitle,
      budgetYear,
      budgetMonth,
      periodLabel,
    });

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
        proofType,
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
            Buat dan cetak bukti fisik daftar penerima honor guru, bendahara, operator, petugas kebersihan, pembina ekstra, panitia kegiatan, transport kegiatan, hingga konsumsi kegiatan dalam format PDF resmi &amp; Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {filteredProofs.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportPhysicalProofsSummaryToExcel({
                  proofs: filteredProofs,
                  typeLabels: PHYSICAL_PROOF_TYPE_LABELS,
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
            onClick={() => handleOpenAdd('honor_guru')}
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

      {/* Color-Coded KPI Strip */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-emerald-50/90 border border-emerald-200 border-l-4 border-l-emerald-600 rounded-xl p-5">
          <p className="text-xs font-semibold text-emerald-800">Total Dokumen Bukti Fisik</p>
          <p className="font-mono text-xl sm:text-2xl font-bold text-emerald-950 tabular-nums mt-1.5">
            {stats.totalDocs} Dokumen
          </p>
          <p className="text-xs text-emerald-700 mt-1">Tersimpan &amp; siap cetak</p>
        </div>

        <div className="bg-sky-50/90 border border-sky-200 border-l-4 border-l-sky-600 rounded-xl p-5">
          <p className="text-xs font-semibold text-sky-800">Total Baris Penerima</p>
          <p className="font-mono text-xl sm:text-2xl font-bold text-sky-950 tabular-nums mt-1.5">
            {stats.totalRecipients} Orang
          </p>
          <p className="text-xs text-sky-700 mt-1">Guru, bendahara, operator &amp; staf</p>
        </div>

        <div className="bg-amber-50/90 border border-amber-200 border-l-4 border-l-amber-600 rounded-xl p-5">
          <p className="text-xs font-semibold text-amber-800">Total Nominal Bersih</p>
          <p className="font-mono text-xl sm:text-2xl font-bold text-amber-950 tabular-nums mt-1.5">
            {formatRupiah(stats.totalNet)}
          </p>
          <p className="text-xs text-amber-700 mt-1">Akumulasi bersih disalurkan</p>
        </div>

        <div className="bg-violet-50/90 border border-violet-200 border-l-4 border-l-violet-600 rounded-xl p-5">
          <p className="text-xs font-semibold text-violet-800">Terhubung Kode / BOS</p>
          <p className="font-mono text-xl sm:text-2xl font-bold text-violet-950 tabular-nums mt-1.5">
            {stats.linkedBos} / {stats.totalDocs}
          </p>
          <p className="text-xs text-violet-700 mt-1">Memiliki nomor bukti / BOS</p>
        </div>
      </div>

      {/* Quick Template Strip */}
      <div className="no-print bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-700">
            Buat Cepat Berdasarkan Jenis Bukti Fisik:
          </p>
          <span className="text-[11px] text-slate-500">
            Klik salah satu jenis untuk langsung membuka formulir
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {PROOF_TEMPLATES.map((tpl) => (
            <button
              key={tpl.type}
              type="button"
              onClick={() => handleOpenAdd(tpl.type)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${tpl.badgeClass}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tpl.shortLabel}</span>
            </button>
          ))}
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Jenis Bukti Fisik <span className="text-red-600">*</span>
                </label>
                <select
                  value={proofType}
                  onChange={(e) => {
                    const nextType = e.target.value as PhysicalProofType;
                    applyTemplateToForm(nextType, !editingProof && recipients.every((r) => !r.recipientName.trim()));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                >
                  {PROOF_TEMPLATES.map((tpl) => (
                    <option key={tpl.type} value={tpl.type}>
                      {PHYSICAL_PROOF_TYPE_LABELS[tpl.type]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Judul Dokumen Bukti Fisik <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={LIMITS.PROOF_TITLE_MAX}
                  value={title}
                  onChange={(e) => {
                    setManualTitle(true);
                    setTitle(e.target.value);
                  }}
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
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setManualPeriodLabel(true);
                    setPeriodLabel(nextVal);
                    if (!manualTitle) {
                      setTitle(buildSyncedTitle(proofType, budgetYear, budgetMonth, nextVal));
                    }
                  }}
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
                  onChange={(e) => {
                    setManualSourceOfFunds(true);
                    setSourceOfFunds(e.target.value);
                  }}
                  placeholder="BOS Tahap 1 Tahun 2026"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Uraian Kegiatan / Keterangan SPJ
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.PROOF_ACTIVITY_MAX}
                  value={activityName}
                  onChange={(e) => setActivityName(e.target.value)}
                  placeholder="Contoh: Pembayaran Honorarium Guru & Tendik Non-ASN"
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

              <div>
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
              <h2 className="text-sm font-bold text-slate-900">
                Pratinjau Dokumen Bukti Fisik Resmi
              </h2>
              <p className="text-[11px] text-slate-600">
                Siap diunduh sebagai PDF (A4 Landscape), Ekspor Excel, atau dicetak langsung.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPdfId === previewProof.id}
                onClick={() => void handleDownloadPdf(previewProof)}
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
                onClick={() => window.print()}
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
            <div className="print-proof-sheet bg-white border border-slate-900 text-slate-950 p-6 sm:p-8 min-w-[780px] max-w-[1040px] mx-auto shadow-sm print:shadow-none print:border-none print:p-2">
              <div className="text-center border-b-2 border-slate-900 pb-3 mb-4">
                <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide">
                  {resolveProofDisplayTitle(previewProof)}
                </h3>
                <p className="text-xs sm:text-sm font-bold uppercase mt-0.5">
                  {madrasahIdentity?.namaMadrasah || 'MI Nurul Islam Gedangmas'}
                </p>
                {madrasahIdentity?.alamat && (
                  <p className="text-[11px] text-slate-700 mt-0.5">{madrasahIdentity.alamat}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-xs mb-4">
                <div className="flex gap-2">
                  <span className="w-32 shrink-0">Jenis Bukti Fisik</span>
                  <span>:</span>
                  <span className="font-semibold">
                    {PHYSICAL_PROOF_TYPE_LABELS[previewProof.proofType]}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-28 shrink-0">Tahun / Periode</span>
                  <span>:</span>
                  <span className="font-semibold">
                    {previewProof.budgetYear}
                    {previewProof.periodLabel ? ` · ${previewProof.periodLabel}` : ''}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-32 shrink-0">Uraian Kegiatan</span>
                  <span>:</span>
                  <span className="font-semibold">{previewProof.activityName || '-'}</span>
                </div>
                <div className="flex gap-2">
                  <span className="w-28 shrink-0">Nomor Kode</span>
                  <span>:</span>
                  <span className="font-mono font-semibold break-all">
                    {previewProof.accountCode || '-'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-32 shrink-0">Sumber Dana</span>
                  <span>:</span>
                  <span className="font-semibold">{previewProof.sourceOfFunds || '-'}</span>
                </div>
                <div className="flex gap-2">
                  <span className="w-28 shrink-0">Nomor Bukti</span>
                  <span>:</span>
                  <span className="font-mono font-semibold">
                    {previewProof.receiptNumber || '-'}
                  </span>
                </div>
              </div>

              <table className="w-full border-collapse border border-slate-900 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-center font-bold">
                    <th className="border border-slate-900 py-2 px-1.5 w-9">No.</th>
                    <th className="border border-slate-900 py-2 px-2">Nama Penerima</th>
                    <th className="border border-slate-900 py-2 px-2">Jabatan / Tugas</th>
                    <th className="border border-slate-900 py-2 px-1.5 w-12">Vol</th>
                    <th className="border border-slate-900 py-2 px-1.5 w-16">Satuan</th>
                    <th className="border border-slate-900 py-2 px-2 w-24">Honor / Satuan</th>
                    <th className="border border-slate-900 py-2 px-2 w-24">Jumlah Kotor</th>
                    <th className="border border-slate-900 py-2 px-2 w-20">PPh</th>
                    <th className="border border-slate-900 py-2 px-2 w-28">Jumlah Bersih</th>
                    <th className="border border-slate-900 py-2 px-2 w-40">Tanda Tangan</th>
                  </tr>
                </thead>
                <tbody>
                  {previewProof.recipients.map((item, idx) => (
                    <tr key={idx}>
                      <td className="border border-slate-900 py-2 px-1.5 text-center">{idx + 1}</td>
                      <td className="border border-slate-900 py-2 px-2 font-semibold">
                        {item.recipientName}
                      </td>
                      <td className="border border-slate-900 py-2 px-2">{item.roleTitle || '-'}</td>
                      <td className="border border-slate-900 py-2 px-1.5 text-center">
                        {item.volume}
                      </td>
                      <td className="border border-slate-900 py-2 px-1.5 text-center">
                        {item.unitLabel}
                      </td>
                      <td className="border border-slate-900 py-2 px-2 text-right font-mono">
                        {formatReceiptRupiahNumber(item.unitRate)}
                      </td>
                      <td className="border border-slate-900 py-2 px-2 text-right font-mono">
                        {formatReceiptRupiahNumber(item.grossAmount)}
                      </td>
                      <td className="border border-slate-900 py-2 px-2 text-right font-mono">
                        {item.taxAmount > 0 ? formatReceiptRupiahNumber(item.taxAmount) : '-'}
                      </td>
                      <td className="border border-slate-900 py-2 px-2 text-right font-mono font-bold">
                        {formatReceiptRupiahNumber(item.netAmount)}
                      </td>
                      <td className="border border-slate-900 py-2 px-2 text-[11px] font-mono">
                        <div className={idx % 2 === 0 ? 'text-left' : 'text-right'}>
                          {idx + 1}. ................
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={6} className="border border-slate-900 py-2 px-2 text-right">
                      JUMLAH TOTAL
                    </td>
                    <td className="border border-slate-900 py-2 px-2 text-right font-mono">
                      Rp {formatReceiptRupiahNumber(previewProof.totalGross)}
                    </td>
                    <td className="border border-slate-900 py-2 px-2 text-right font-mono">
                      {previewProof.totalTax > 0
                        ? `Rp ${formatReceiptRupiahNumber(previewProof.totalTax)}`
                        : '-'}
                    </td>
                    <td className="border border-slate-900 py-2 px-2 text-right font-mono">
                      Rp {formatReceiptRupiahNumber(previewProof.totalNet)}
                    </td>
                    <td className="border border-slate-900 py-2 px-2" />
                  </tr>
                </tfoot>
              </table>

              <div className="flex justify-between items-start gap-6 mt-7 text-xs">
                <div className="pl-6">
                  <p>Mengetahui,</p>
                  <p>Kepala Madrasah</p>
                  <p>{madrasahIdentity?.namaMadrasah || 'MI Nurul Islam Gedangmas'}</p>
                  <div className="h-14" />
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
                  <div className="h-14" />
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
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'Semua' | PhysicalProofType)}
              className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-800"
            >
              <option value="Semua">Semua Jenis Bukti</option>
              {PROOF_TEMPLATES.map((tpl) => (
                <option key={tpl.type} value={tpl.type}>
                  {PHYSICAL_PROOF_TYPE_LABELS[tpl.type]}
                </option>
              ))}
            </select>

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
                <th className="py-3 px-4">Judul &amp; Jenis Bukti Fisik</th>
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
                    Belum ada dokumen bukti fisik. Klik tombol <strong>Buat Bukti Fisik</strong> atau pilih kategori cepat di atas.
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
                        <p className="font-semibold text-slate-900">
                          {resolveProofDisplayTitle(proof)}
                        </p>
                        <p className="text-[11px] font-semibold text-[#064E3B] mt-0.5">
                          {PHYSICAL_PROOF_TYPE_LABELS[proof.proofType]}
                        </p>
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
                              className="px-2 py-1 rounded bg-red-600 text-white text-xs cursor-pointer disabled:opacity-50"
                            >
                              {deletingId === proof.id ? '...' : 'Hapus'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-xs cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewProof(proof)}
                              title="Pratinjau & Cetak Dokumen"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold hover:bg-[#D2E6DC] cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Pratinjau</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingPdfId === proof.id}
                              onClick={() => void handleDownloadPdf(proof)}
                              title="Unduh PDF Resmi (A4)"
                              className="p-1.5 rounded-lg text-slate-600 hover:text-[#064E3B] hover:bg-emerald-50 cursor-pointer disabled:opacity-50"
                            >
                              <FileDown className="w-4 h-4" />
                            </button>
                            {!proof.bosTransactionId && (
                              <button
                                type="button"
                                onClick={() => onCreateBosExpenseFromProof(proof)}
                                title="Catat ke Pengeluaran BOS Madrasah"
                                className="px-2 py-1 rounded-md border border-[#D4CFC2] bg-white text-[11px] font-semibold text-slate-700 hover:bg-[#F5F3EC] cursor-pointer"
                              >
                                Catat BOS
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(proof)}
                              title="Edit Bukti Fisik"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(proof.id)}
                              title="Hapus Bukti Fisik"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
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
