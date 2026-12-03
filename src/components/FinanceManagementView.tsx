import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileCheck2,
  FileDown,
  Landmark,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { currentIsoTime, LIMITS, todayIsoDate } from '../lib/validation';
import {
  createErkamPlan,
  createErkamPlansForMonths,
  createFinanceTransaction,
  deleteErkamPlan,
  deleteFinanceTransaction,
  updateErkamPlan,
  updateFinanceTransaction,
} from '../services/schoolService';
import {
  ErkamPlanRecord,
  FinanceTransactionRecord,
  FinanceTransactionType,
  MadrasahIdentity,
  PhysicalProofRecord,
  PhysicalProofTypeRecord,
  PublicProfile,
  TeacherRecord,
} from '../types/school';
import { exportErkamToExcel, exportFinanceToExcel } from '../utils/financeExcel';
import {
  downloadReceiptPdf,
  formatNomorKodeTwoLines,
  formatReceiptIndoDate,
  formatReceiptRupiahNumber,
  ReceiptFormData,
  terbilangRupiah,
} from '../utils/receiptPdf';
import { PhysicalProofView } from './PhysicalProofView';

export type KeuanganSubmenu =
  | 'bos_madrasah'
  | 'erkam'
  | 'cetak_kwitansi'
  | 'bukti_fisik';

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari', short: 'Jan' },
  { value: 2, label: 'Februari', short: 'Feb' },
  { value: 3, label: 'Maret', short: 'Mar' },
  { value: 4, label: 'April', short: 'Apr' },
  { value: 5, label: 'Mei', short: 'Mei' },
  { value: 6, label: 'Juni', short: 'Jun' },
  { value: 7, label: 'Juli', short: 'Jul' },
  { value: 8, label: 'Agustus', short: 'Agu' },
  { value: 9, label: 'September', short: 'Sep' },
  { value: 10, label: 'Oktober', short: 'Okt' },
  { value: 11, label: 'November', short: 'Nov' },
  { value: 12, label: 'Desember', short: 'Des' },
] as const;

function getMonthLabel(month: number): string {
  return MONTH_OPTIONS.find((item) => item.value === month)?.label || `Bulan ${month}`;
}

function extractYearMonthFromIso(isoDate?: string): { year: number; month: number } {
  const match = (isoDate || '').match(/^(\d{4})-(\d{2})-/);
  if (match) {
    return {
      year: Number(match[1]),
      month: Math.max(1, Math.min(12, Number(match[2]))),
    };
  }
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
  };
}

const ERKAM_SNP_OPTIONS = [
  'Standar Isi',
  'Standar Proses',
  'Standar Kompetensi Kelulusan',
  'Standar Tendik',
  'Standar Sarpras',
  'Standar Pengelolaan',
  'Standar Pembiayaan',
  'Standar Penilaian Pendidikan',
] as const;

const ERKAM_MONTH_CARD_THEMES: Record<
  number,
  {
    idleCard: string;
    selectedCard: string;
    title: string;
    badgeIdle: string;
    badgeSelected: string;
    subIdle: string;
    subSelected: string;
  }
> = {
  1: {
    idleCard: 'bg-emerald-50 border-emerald-200 border-t-4 border-t-emerald-500 hover:bg-emerald-100/75',
    selectedCard: 'bg-emerald-700 text-white border-emerald-800 border-t-4 border-t-emerald-300',
    title: 'text-emerald-950',
    badgeIdle: 'bg-emerald-100 text-emerald-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-emerald-800/80',
    subSelected: 'text-emerald-100',
  },
  2: {
    idleCard: 'bg-sky-50 border-sky-200 border-t-4 border-t-sky-500 hover:bg-sky-100/75',
    selectedCard: 'bg-sky-700 text-white border-sky-800 border-t-4 border-t-sky-300',
    title: 'text-sky-950',
    badgeIdle: 'bg-sky-100 text-sky-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-sky-800/80',
    subSelected: 'text-sky-100',
  },
  3: {
    idleCard: 'bg-amber-50 border-amber-200 border-t-4 border-t-amber-500 hover:bg-amber-100/75',
    selectedCard: 'bg-amber-700 text-white border-amber-800 border-t-4 border-t-amber-300',
    title: 'text-amber-950',
    badgeIdle: 'bg-amber-100 text-amber-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-amber-800/80',
    subSelected: 'text-amber-100',
  },
  4: {
    idleCard: 'bg-violet-50 border-violet-200 border-t-4 border-t-violet-500 hover:bg-violet-100/75',
    selectedCard: 'bg-violet-700 text-white border-violet-800 border-t-4 border-t-violet-300',
    title: 'text-violet-950',
    badgeIdle: 'bg-violet-100 text-violet-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-violet-800/80',
    subSelected: 'text-violet-100',
  },
  5: {
    idleCard: 'bg-rose-50 border-rose-200 border-t-4 border-t-rose-500 hover:bg-rose-100/75',
    selectedCard: 'bg-rose-700 text-white border-rose-800 border-t-4 border-t-rose-300',
    title: 'text-rose-950',
    badgeIdle: 'bg-rose-100 text-rose-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-rose-800/80',
    subSelected: 'text-rose-100',
  },
  6: {
    idleCard: 'bg-teal-50 border-teal-200 border-t-4 border-t-teal-500 hover:bg-teal-100/75',
    selectedCard: 'bg-teal-700 text-white border-teal-800 border-t-4 border-t-teal-300',
    title: 'text-teal-950',
    badgeIdle: 'bg-teal-100 text-teal-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-teal-800/80',
    subSelected: 'text-teal-100',
  },
  7: {
    idleCard: 'bg-indigo-50 border-indigo-200 border-t-4 border-t-indigo-500 hover:bg-indigo-100/75',
    selectedCard: 'bg-indigo-700 text-white border-indigo-800 border-t-4 border-t-indigo-300',
    title: 'text-indigo-950',
    badgeIdle: 'bg-indigo-100 text-indigo-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-indigo-800/80',
    subSelected: 'text-indigo-100',
  },
  8: {
    idleCard: 'bg-orange-50 border-orange-200 border-t-4 border-t-orange-500 hover:bg-orange-100/75',
    selectedCard: 'bg-orange-700 text-white border-orange-800 border-t-4 border-t-orange-300',
    title: 'text-orange-950',
    badgeIdle: 'bg-orange-100 text-orange-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-orange-800/80',
    subSelected: 'text-orange-100',
  },
  9: {
    idleCard: 'bg-cyan-50 border-cyan-200 border-t-4 border-t-cyan-500 hover:bg-cyan-100/75',
    selectedCard: 'bg-cyan-700 text-white border-cyan-800 border-t-4 border-t-cyan-300',
    title: 'text-cyan-950',
    badgeIdle: 'bg-cyan-100 text-cyan-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-cyan-800/80',
    subSelected: 'text-cyan-100',
  },
  10: {
    idleCard: 'bg-fuchsia-50 border-fuchsia-200 border-t-4 border-t-fuchsia-500 hover:bg-fuchsia-100/75',
    selectedCard: 'bg-fuchsia-700 text-white border-fuchsia-800 border-t-4 border-t-fuchsia-300',
    title: 'text-fuchsia-950',
    badgeIdle: 'bg-fuchsia-100 text-fuchsia-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-fuchsia-800/80',
    subSelected: 'text-fuchsia-100',
  },
  11: {
    idleCard: 'bg-lime-50 border-lime-200 border-t-4 border-t-lime-500 hover:bg-lime-100/75',
    selectedCard: 'bg-lime-700 text-white border-lime-800 border-t-4 border-t-lime-300',
    title: 'text-lime-950',
    badgeIdle: 'bg-lime-100 text-lime-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-lime-800/80',
    subSelected: 'text-lime-100',
  },
  12: {
    idleCard: 'bg-blue-50 border-blue-200 border-t-4 border-t-blue-500 hover:bg-blue-100/75',
    selectedCard: 'bg-blue-700 text-white border-blue-800 border-t-4 border-t-blue-300',
    title: 'text-blue-950',
    badgeIdle: 'bg-blue-100 text-blue-800',
    badgeSelected: 'bg-white/20 text-white',
    subIdle: 'text-blue-800/80',
    subSelected: 'text-blue-100',
  },
};

type ErkamSnpOption = (typeof ERKAM_SNP_OPTIONS)[number];

interface ErkamActivityCatalogItem {
  label: string;
  snp: ErkamSnpOption;
  program: string;
}

const ERKAM_ACTIVITY_CATALOG: ReadonlyArray<ErkamActivityCatalogItem> = [
  // 1. Standar Isi
  {
    label: 'Rapat Penyusunan Pembagian Tugas Guru dan Jadwal Pelajaran',
    snp: 'Standar Isi',
    program: 'Pengembangan Kurikulum',
  },
  // 2. Standar Proses
  {
    label: 'Pelaksanaan KBM',
    snp: 'Standar Proses',
    program: 'Proses Pembelajaran',
  },
  {
    label: 'Kegiatan Penerimaan Peserta Didik Baru (PPDB)',
    snp: 'Standar Proses',
    program: 'Penerimaan Peserta Didik Baru',
  },
  {
    label: "Kegiatan Matsama (Masa Ta'aruf Siswa Madrasah)",
    snp: 'Standar Proses',
    program: 'Penerimaan Peserta Didik Baru',
  },
  {
    label: 'Pemberdayaan Perpustakaan',
    snp: 'Standar Proses',
    program: 'Perpustakaan & Buku',
  },
  {
    label: 'Kegiatan Pramuka / Ekstrakurikuler',
    snp: 'Standar Proses',
    program: 'Ekstrakurikuler',
  },
  {
    label: 'Usaha Kesehatan Sekolah (UKS)',
    snp: 'Standar Proses',
    program: 'Kesehatan Madrasah',
  },
  // 3. Standar Kompetensi Kelulusan
  {
    label:
      'Kegiatan Penyusunan Kompetensi Ketuntasan Minimal dan Penyusunan Kriteria Kenaikan Kelas',
    snp: 'Standar Kompetensi Kelulusan',
    program: 'Penyusunan Kriteria Kelulusan',
  },
  // 4. Standar Tendik
  {
    label: 'Kegiatan KKM/KKG/MGMP',
    snp: 'Standar Tendik',
    program: 'Pembinaan & Kualitas Pendidik',
  },
  // 5. Standar Sarpras
  {
    label: 'Pengadaan/Pembelian Alat Multi Media (Pembelajaran)',
    snp: 'Standar Sarpras',
    program: 'Peralatan dan Mesin',
  },
  {
    label: 'Penambahan Meubeler',
    snp: 'Standar Sarpras',
    program: 'Sarana Ruang Kelas & Kantor',
  },
  {
    label: 'Pemeliharaan Ruang Ibadah',
    snp: 'Standar Sarpras',
    program: 'Pemeliharaan Prasarana',
  },
  // 6. Standar Pengelolaan
  {
    label: 'Honor Guru dan Pegawai',
    snp: 'Standar Pengelolaan',
    program: 'Manajemen Madrasah',
  },
  {
    label: 'Rapat Koordinasi Dengan Komite',
    snp: 'Standar Pengelolaan',
    program: 'Hubungan Masyarakat',
  },
  // 7. Standar Pembiayaan
  {
    label: 'Penyusunan Laporan Biaya Operasional Madrasah',
    snp: 'Standar Pembiayaan',
    program: 'Administrasi Keuangan / LPJ BOS',
  },
  {
    label: 'Belanja Langganan Listrik',
    snp: 'Standar Pembiayaan',
    program: 'Daya dan Jasa',
  },
  {
    label: 'Belanja Keperluan Perkantoran / Langganan Internet',
    snp: 'Standar Pembiayaan',
    program: 'Daya dan Jasa',
  },
  // 8. Standar Penilaian Pendidikan
  {
    label: 'Kegiatan Pelaksanaan Penilaian Akhir Semester',
    snp: 'Standar Penilaian Pendidikan',
    program: 'Penilaian Ulangan (PAS)',
  },
  {
    label: 'Kegiatan Pelaksanaan Penilaian Akhir Tahun',
    snp: 'Standar Penilaian Pendidikan',
    program: 'Penilaian Ulangan (PAT)',
  },
  {
    label: 'Kegiatan TKA',
    snp: 'Standar Penilaian Pendidikan',
    program: 'Ujian & Asesmen',
  },
  {
    label: 'Kegiatan UM (Ujian Madrasah)',
    snp: 'Standar Penilaian Pendidikan',
    program: 'Ujian & Asesmen',
  },
  {
    label: 'Kegiatan ANBK (Asesmen Nasional Berbasis Komputer)',
    snp: 'Standar Penilaian Pendidikan',
    program: 'Ujian & Asesmen',
  },
];

const ERKAM_SNP_KEYWORD_RULES: ReadonlyArray<{
  snp: ErkamSnpOption;
  keywords: ReadonlyArray<string>;
}> = [
  // Cek frasa spesifik lebih dulu untuk menghindari tabrakan kata kunci pendek (mis. KKM vs Ketuntasan Minimal, Honor Pembina vs Honor Guru)
  {
    snp: 'Standar Kompetensi Kelulusan',
    keywords: [
      'kompetensi ketuntasan minimal',
      'ketuntasan minimal',
      'kriteria kenaikan kelas',
      'kriteria kelulusan',
      'standar kelulusan',
      'penyusunan kriteria',
    ],
  },
  {
    snp: 'Standar Isi',
    keywords: [
      'pembagian tugas guru',
      'jadwal pelajaran',
      'pengembangan kurikulum',
      'penyusunan kurikulum',
      'kurikulum',
      'rapat kurikulum',
      'silabus',
      'kosp',
      'kom',
    ],
  },
  {
    snp: 'Standar Pembiayaan',
    keywords: [
      'biaya operasional madrasah',
      'lpj bos',
      'pembuatan lpj',
      'administrasi keuangan',
      'langganan listrik',
      'token listrik',
      'listrik',
      'langganan internet',
      'internet',
      'wifi',
      'daya dan jasa',
      'keperluan perkantoran',
    ],
  },
  {
    snp: 'Standar Penilaian Pendidikan',
    keywords: [
      'penilaian akhir semester',
      'penilaian akhir tahun',
      'penillaian akhir tahun',
      'penilaian tengah semester',
      'ulangan',
      'penggandaan soal',
      'panitia ujian',
      'jasa proktor',
      'proktor',
      'jasa tehnisi',
      'jasa teknisi',
      'pengawas ruang',
      'kegiatan tka',
      'ujian madrasah',
      'kegiatan um',
      'anbk',
      'asesmen nasional',
      'rapor',
      'pas ',
      'pat ',
    ],
  },
  {
    snp: 'Standar Tendik',
    keywords: [
      'kkm/kkg/mgmp',
      'kegiatan kkm',
      'trasport kegiatan kkm',
      'transport kegiatan kkm',
      'trasport kkg',
      'transport kkg',
      'kkg',
      'mgmp',
      'pembinaan pendidik',
      'kualitas pendidik',
      'peningkatan kompetensi guru',
      'diklat',
      'workshop guru',
      'pelatihan guru',
    ],
  },
  {
    snp: 'Standar Sarpras',
    keywords: [
      'alat multi media',
      'multi media',
      'multimedia',
      'laptop',
      'proyektor',
      'lcd',
      'printer',
      'meubeler',
      'meja kayu',
      'meja guru',
      'kursi kayu',
      'kursi ruang',
      'ruang ibadah',
      'rehab',
      'pemeliharaan gedung',
      'perbaikan ruang',
      'sarana',
      'prasarana',
      'sarpras',
      'peralatan dan mesin',
    ],
  },
  {
    snp: 'Standar Proses',
    keywords: [
      'pelaksanaan kbm',
      'kbm',
      'hvs',
      'kertas manila',
      'kertas buffalo',
      'kertas foto',
      'spidol',
      'tinta',
      'epson',
      'dokumen keeper',
      'expanding file',
      'stopmap',
      'amplop',
      'lakban',
      'atk',
      'ppdb',
      'penerimaan peserta didik',
      'matsama',
      'taaruf',
      "ta'aruf",
      'perpustakaan',
      'buku pai',
      'buku ikm',
      'pramuka',
      'drumband',
      'ekstrakurikuler',
      'honor pembina',
      'usaha kesehatan sekolah',
      'uks',
      'minyak kayu putih',
      'obat ',
      'vitamin',
      'oralit',
      'salep',
      'alkohol',
      'ampicilin',
      'antiseptik',
      'pembasmi serangga',
    ],
  },
  {
    snp: 'Standar Pengelolaan',
    keywords: [
      'honor guru',
      'honor operator',
      'honor bendahara',
      'honor petugas kebersihan',
      'honor pegawai',
      'honorarium',
      'koordinasi dengan komite',
      'rapat komite',
      'komite madrasah',
      'hubungan masyarakat',
      'humas',
      'manajemen madrasah',
    ],
  },
];

function detectStandarSnpFromActivity(activityText: string): {
  snp: ErkamSnpOption | null;
  matched: boolean;
} {
  const normalized = activityText
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) {
    return { snp: null, matched: false };
  }

  const exactCatalog = ERKAM_ACTIVITY_CATALOG.find(
    (item) => item.label.toLowerCase() === normalized
  );
  if (exactCatalog) {
    return { snp: exactCatalog.snp, matched: true };
  }

  for (const rule of ERKAM_SNP_KEYWORD_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw) || `${normalized} `.includes(kw))) {
      return { snp: rule.snp, matched: true };
    }
  }

  // Fallback token-level checks for short standalone abbreviations like KKM, PAS, PAT, UM, TKA
  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.includes('pas') || tokens.includes('pat') || tokens.includes('tka') || tokens.includes('um')) {
    return { snp: 'Standar Penilaian Pendidikan', matched: true };
  }
  if (tokens.includes('kkm')) {
    return { snp: 'Standar Tendik', matched: true };
  }

  return { snp: null, matched: false };
}

const BOS_PRESET_TITLES_MASUK = [
  'Pencairan Dana BOS Tahap I',
  'Pencairan Dana BOS Tahap II',
  'Sisa Saldo BOS Tahun Sebelumnya',
];

const BOS_PRESET_TITLES_KELUAR = [
  'Belanja ATK & Operasional Madrasah',
  'Pengembangan Perpustakaan & Buku',
  'Kegiatan Pembelajaran & Asesmen',
  'Langganan Daya & Jasa (Listrik / Internet)',
  'Pemeliharaan Sarana & Prasarana',
  'Honorarium Guru / Tendik Non-ASN',
];

const RECEIPT_DEFAULTS_STORAGE_KEY = 'lentera_madrasah_kwitansi_defaults_v1';

interface ReceiptInstitutionalDefaults {
  sudahTerimaDari: string;
  namaSatuanPendidikan: string;
  desaKecamatan: string;
  kabupaten: string;
  provinsi: string;
  sumberDana: string;
  namaKepala: string;
  namaBendahara: string;
}

function extractReceiptYear(tanggalLunas?: string, text?: string): number {
  const dateMatch = (tanggalLunas || '').match(/^(\d{4})-/);
  if (dateMatch) {
    return Number(dateMatch[1]);
  }
  const textMatch = (text || '').match(/\b(20\d{2})\b/);
  if (textMatch) {
    return Number(textMatch[1]);
  }
  return new Date().getFullYear();
}

function detectBosStageNumber(params: {
  nomorKode?: string;
  tanggalLunas?: string;
  extraText?: string;
}): 1 | 2 {
  const combinedText = `${params.nomorKode || ''} ${params.extraText || ''}`.trim();
  const stage2Regex = /(?:^|[^A-Z0-9])(SEMESTER|TAHAP|TAHAB|SMT)[_\s-]*(2|II)(?:$|[^A-Z0-9])/i;
  const stage1Regex = /(?:^|[^A-Z0-9])(SEMESTER|TAHAP|TAHAB|SMT)[_\s-]*(1|I)(?:$|[^A-Z0-9])/i;

  if (stage2Regex.test(combinedText)) {
    return 2;
  }
  if (stage1Regex.test(combinedText)) {
    return 1;
  }
  const monthMatch = (params.tanggalLunas || '').match(/^\d{4}-(\d{2})-/);
  const month = monthMatch ? Number(monthMatch[1]) : new Date().getMonth() + 1;
  return month >= 7 ? 2 : 1;
}

function buildBosSumberDanaForStage(
  stage: 1 | 2,
  tanggalLunas?: string,
  nomorKode?: string
): string {
  const year = extractReceiptYear(tanggalLunas, nomorKode);
  return `Bantuan BOS Madrasah Tahap ${stage} Tahun ${year}`;
}

function detectBosSumberDana(params: {
  nomorKode?: string;
  tanggalLunas?: string;
  extraText?: string;
}): string {
  const stage = detectBosStageNumber(params);
  const combinedText = `${params.nomorKode || ''} ${params.extraText || ''}`.trim();
  return buildBosSumberDanaForStage(stage, params.tanggalLunas, combinedText);
}

export function extractBosReceiptSeq(receiptNumber?: string): number | null {
  const clean = (receiptNumber || '').trim();
  if (!clean) return null;

  // Format baru: "080/BOS/MI.NI/2026" atau "80/BOS/MI.NI/2026"
  const newFormatMatch = clean.match(/^(\d+)\/BOS\//i);
  if (newFormatMatch) {
    const val = Number(newFormatMatch[1]);
    return Number.isFinite(val) ? val : null;
  }

  // Format awalan angka dengan separator: "079/..." atau "079-..."
  const prefixMatch = clean.match(/^(\d+)[\/\-_]/);
  if (prefixMatch) {
    const val = Number(prefixMatch[1]);
    if (Number.isFinite(val) && !(val >= 2020 && val <= 2099)) {
      return val;
    }
  }

  // Format angka murni (format lama): "079", "79", "001"
  const plainMatch = clean.match(/^(\d+)$/);
  if (plainMatch) {
    const val = Number(plainMatch[1]);
    return Number.isFinite(val) ? val : null;
  }

  // Format akhiran angka (legacy): "BOS-079", "KWT/079"
  const suffixMatch = clean.match(/(?:^|[\/\-_])(\d{1,4})$/);
  if (suffixMatch) {
    const val = Number(suffixMatch[1]);
    if (Number.isFinite(val) && !(val >= 2020 && val <= 2099)) {
      return val;
    }
  }

  // Cari angka dalam string yang bukan tahun 2020-2099
  const allNums = Array.from(clean.matchAll(/\d+/g)).map((m) => Number(m[0]));
  const candidate = allNums.find((n) => !(n >= 2020 && n <= 2099));
  if (candidate !== undefined && Number.isFinite(candidate)) {
    return candidate;
  }

  return null;
}

function generateNextBosNomorBukti(
  transactions: FinanceTransactionRecord[],
  year?: number
): string {
  const targetYear = year || new Date().getFullYear();
  let maxNumber = 0;

  for (const tx of transactions) {
    const txYear = extractReceiptYear(tx.realizationDate || tx.transactionDate);
    if (year && txYear !== year) continue;
    const seq = extractBosReceiptSeq(tx.receiptNumber);
    if (seq !== null && seq > maxNumber) {
      maxNumber = seq;
    }
  }

  // Jika belum ditemukan nomor bukti di tahun yang ditargetkan,
  // periksa seluruh transaksi agar penomoran melanjutkan bukti sebelumnya
  if (maxNumber === 0) {
    for (const tx of transactions) {
      const seq = extractBosReceiptSeq(tx.receiptNumber);
      if (seq !== null && seq > maxNumber) {
        maxNumber = seq;
      }
    }
  }

  const nextSeq = String(maxNumber + 1).padStart(3, '0');
  return `${nextSeq}/BOS/MI.NI/${targetYear}`;
}

function generateNextBosNomorKode(
  transactions: FinanceTransactionRecord[],
  params: {
    transactionType: FinanceTransactionType;
    effectiveDate?: string;
    extraText?: string;
    stageOverride?: 1 | 2;
  }
): string {
  const effectiveDate = params.effectiveDate || todayIsoDate();
  const year = extractReceiptYear(effectiveDate, params.extraText);
  const stage =
    params.stageOverride ??
    detectBosStageNumber({
      tanggalLunas: effectiveDate,
      extraText: params.extraText,
    });
  const kind = params.transactionType === 'Masuk' ? 'PENERIMAAN' : 'PENGELUARAN';
  const prefix = `INV/${kind}/APBN_BOS_SEMESTER_${stage}/TUNAI/${year}/`;

  let maxSeq = 0;
  let matchingCount = 0;
  for (const tx of transactions) {
    const txEffectiveDate = tx.realizationDate || tx.transactionDate;
    const txYear = extractReceiptYear(txEffectiveDate, tx.accountCode);
    if (tx.transactionType === params.transactionType && txYear === year) {
      const txStage = detectBosStageNumber({
        nomorKode: tx.accountCode,
        tanggalLunas: txEffectiveDate,
        extraText: `${tx.title} ${tx.notes}`,
      });
      if (txStage === stage) {
        matchingCount += 1;
      }
    }
    if ((tx.accountCode || '').startsWith(prefix)) {
      const tail = tx.accountCode!.slice(prefix.length).match(/^(\d+)/);
      if (tail) {
        const val = Number(tail[1]);
        if (Number.isFinite(val) && val > maxSeq) {
          maxSeq = val;
        }
      }
    }
  }

  const nextSeq = Math.max(maxSeq, matchingCount) + 1;
  return `${prefix}${String(nextSeq).padStart(2, '0')}`;
}

function loadSavedReceiptDefaults(identity?: MadrasahIdentity | null): ReceiptInstitutionalDefaults {
  const defaultUnitName = identity?.namaMadrasah || 'MIS. Nurul Islam Gedangmas';
  const defaultHead = identity?.namaKepalaMadrasah || 'Hanik Mufariyah, S.Ag';
  const base: ReceiptInstitutionalDefaults = {
    sudahTerimaDari: `Kepala ${defaultUnitName.replace(/^MIS\.\s*/i, 'Madrasah Ibtidaiyah ')}`,
    namaSatuanPendidikan: defaultUnitName,
    desaKecamatan: 'Gedangmas/Randuagung',
    kabupaten: 'Lumajang',
    provinsi: 'Jawa Timur',
    sumberDana: detectBosSumberDana({ tanggalLunas: todayIsoDate() }),
    namaKepala: defaultHead,
    namaBendahara: 'Nur Ghozalia, S.Pd',
  };

  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(RECEIPT_DEFAULTS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ReceiptInstitutionalDefaults>;
    return {
      sudahTerimaDari: parsed.sudahTerimaDari || base.sudahTerimaDari,
      namaSatuanPendidikan: parsed.namaSatuanPendidikan || base.namaSatuanPendidikan,
      desaKecamatan: parsed.desaKecamatan || base.desaKecamatan,
      kabupaten: parsed.kabupaten || base.kabupaten,
      provinsi: parsed.provinsi || base.provinsi,
      sumberDana: parsed.sumberDana || base.sumberDana,
      namaKepala: parsed.namaKepala || base.namaKepala,
      namaBendahara: parsed.namaBendahara || base.namaBendahara,
    };
  } catch {
    return base;
  }
}

function saveReceiptInstitutionalDefaults(data: ReceiptFormData) {
  if (typeof window === 'undefined') return;
  try {
    const payload: ReceiptInstitutionalDefaults = {
      sudahTerimaDari: data.sudahTerimaDari,
      namaSatuanPendidikan: data.namaSatuanPendidikan,
      desaKecamatan: data.desaKecamatan,
      kabupaten: data.kabupaten,
      provinsi: data.provinsi,
      sumberDana: data.sumberDana,
      namaKepala: data.namaKepala,
      namaBendahara: data.namaBendahara,
    };
    window.localStorage.setItem(RECEIPT_DEFAULTS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors silently
  }
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

interface FinanceManagementViewProps {
  transactions: FinanceTransactionRecord[];
  erkamPlans?: ErkamPlanRecord[];
  physicalProofs?: PhysicalProofRecord[];
  physicalProofTypes?: PhysicalProofTypeRecord[];
  teachers?: TeacherRecord[];
  publicProfiles?: PublicProfile[];
  madrasahName?: string;
  madrasahIdentity?: MadrasahIdentity | null;
  activeSubmenu: KeuanganSubmenu | null;
  onChangeSubmenu: (sub: KeuanganSubmenu | null) => void;
}

export function FinanceManagementView({
  transactions,
  erkamPlans = [],
  physicalProofs = [],
  physicalProofTypes = [],
  teachers = [],
  publicProfiles = [],
  madrasahName,
  madrasahIdentity,
  activeSubmenu,
  onChangeSubmenu,
}: FinanceManagementViewProps) {
  const { firebaseUser, profile } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'Semua' | FinanceTransactionType>('Semua');

  // BOS Form State
  const [formOpen, setFormOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinanceTransactionRecord | null>(null);
  const [transactionType, setTransactionType] = useState<FinanceTransactionType>('Masuk');
  const [erkamPlanIdInput, setErkamPlanIdInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [transactionDate, setTransactionDate] = useState(todayIsoDate());
  const [realizationDate, setRealizationDate] = useState(todayIsoDate());
  const [realizationTime, setRealizationTime] = useState(currentIsoTime());
  const [accountCodeInput, setAccountCodeInput] = useState('');
  const [receiptNumberInput, setReceiptNumberInput] = useState('');
  const [manualAccountCode, setManualAccountCode] = useState(false);
  const [manualReceiptNumber, setManualReceiptNumber] = useState(false);
  const [partyInput, setPartyInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // ERKAM (Januari–Desember) State
  const currentYear = new Date().getFullYear();
  const [erkamYearFilter, setErkamYearFilter] = useState<number>(currentYear);
  const [erkamMonthFilter, setErkamMonthFilter] = useState<'Semua' | number>('Semua');
  const [erkamSearch, setErkamSearch] = useState('');
  const [erkamFormOpen, setErkamFormOpen] = useState(false);
  const [editingErkam, setEditingErkam] = useState<ErkamPlanRecord | null>(null);
  const [erkamYearInput, setErkamYearInput] = useState<number>(currentYear);
  const [erkamMonthInput, setErkamMonthInput] = useState<number>(new Date().getMonth() + 1);
  const [erkamSelectedMonths, setErkamSelectedMonths] = useState<number[]>([
    new Date().getMonth() + 1,
  ]);
  const [erkamActivityInput, setErkamActivityInput] = useState('');
  const [erkamComponentInput, setErkamComponentInput] = useState<string>('');
  const [erkamActivityManualMode, setErkamActivityManualMode] = useState(false);
  const [savingErkam, setSavingErkam] = useState(false);
  const [confirmDeleteErkamId, setConfirmDeleteErkamId] = useState<string | null>(null);
  const [deletingErkamId, setDeletingErkamId] = useState<string | null>(null);
  const [erkamFeedback, setErkamFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const pendingErkamExpenseRef = useRef<ErkamPlanRecord | null>(null);
  const pendingProofExpenseRef = useRef<PhysicalProofRecord | null>(null);
  const erkamManualInputRef = useRef<HTMLInputElement | null>(null);

  // Receipt (Kwitansi) State
  const [selectedBosTxId, setSelectedBosTxId] = useState('');
  const [receiptTouched, setReceiptTouched] = useState(false);
  const [manualReceiptKode, setManualReceiptKode] = useState(false);
  const [manualReceiptBukti, setManualReceiptBukti] = useState(false);
  const [manualTerbilang, setManualTerbilang] = useState(false);
  const [manualSumberDana, setManualSumberDana] = useState(false);
  const [syncingReceiptToBos, setSyncingReceiptToBos] = useState(false);
  const [receiptFeedback, setReceiptFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const lastSyncedTxSnapshotRef = useRef<string>('');
  const [receiptData, setReceiptData] = useState<ReceiptFormData>(() => {
    const defs = loadSavedReceiptDefaults(madrasahIdentity);
    const defaultDate = todayIsoDate();
    const defaultKode = generateNextBosNomorKode([], {
      transactionType: 'Keluar',
      effectiveDate: defaultDate,
    });
    return {
      nomorKode: defaultKode,
      nomorBukti: generateNextBosNomorBukti([], extractReceiptYear(defaultDate)),
      ...defs,
      sumberDana: detectBosSumberDana({ nomorKode: defaultKode, tanggalLunas: defaultDate }),
      jumlahUang: 50000,
      terbilang: terbilangRupiah(50000),
      untukPembayaran: 'Transport Kepala Madrasah',
      penerimaUang: defs.namaKepala.replace(/,\s*S\.[A-Za-z.]+.*$/, '') || defs.namaKepala,
      tanggalLunas: defaultDate,
    };
  });

  const bosTransactions = useMemo(
    () =>
      transactions
        .filter((tx) => tx.category === 'bos_madrasah')
        .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate)),
    [transactions]
  );

  const realizedByErkamId = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of bosTransactions) {
      if (tx.transactionType === 'Keluar' && tx.erkamPlanId) {
        map.set(tx.erkamPlanId, (map.get(tx.erkamPlanId) || 0) + tx.amount);
      }
    }
    return map;
  }, [bosTransactions]);

  const erkamPlanById = useMemo(() => {
    const map = new Map<string, ErkamPlanRecord>();
    for (const plan of erkamPlans) {
      map.set(plan.id, plan);
    }
    return map;
  }, [erkamPlans]);

  const availableErkamYears = useMemo(() => {
    const yearSet = new Set<number>([currentYear, currentYear + 1]);
    for (let y = 2024; y <= 2030; y += 1) {
      yearSet.add(y);
    }
    for (const plan of erkamPlans) {
      yearSet.add(plan.year);
    }
    return Array.from(yearSet).sort((a, b) => a - b);
  }, [currentYear, erkamPlans]);

  const erkamPlansForActiveYear = useMemo(
    () =>
      erkamPlans
        .filter((plan) => plan.year === erkamYearFilter)
        .sort((a, b) => {
          if (a.month !== b.month) return a.month - b.month;
          return a.activityName.localeCompare(b.activityName, 'id');
        }),
    [erkamPlans, erkamYearFilter]
  );

  const erkamMonthlySummary = useMemo(
    () =>
      MONTH_OPTIONS.map((m) => {
        const items = erkamPlansForActiveYear.filter((plan) => plan.month === m.value);
        const realized = items.reduce(
          (sum, item) => sum + (realizedByErkamId.get(item.id) || 0),
          0
        );
        return {
          month: m.value,
          label: m.label,
          short: m.short,
          count: items.length,
          realized,
        };
      }),
    [erkamPlansForActiveYear, realizedByErkamId]
  );

  const erkamYearStats = useMemo(() => {
    const realizedTotal = erkamPlansForActiveYear.reduce(
      (sum, plan) => sum + (realizedByErkamId.get(plan.id) || 0),
      0
    );
    const realizedCount = erkamPlansForActiveYear.filter(
      (plan) => (realizedByErkamId.get(plan.id) || 0) > 0
    ).length;
    const activeMonths = erkamMonthlySummary.filter((m) => m.count > 0).length;
    const uniqueSnpCount = new Set(
      erkamPlansForActiveYear.map((plan) => plan.componentCode).filter(Boolean)
    ).size;
    return {
      realizedTotal,
      realizedCount,
      activeMonths,
      uniqueSnpCount,
      count: erkamPlansForActiveYear.length,
    };
  }, [erkamPlansForActiveYear, erkamMonthlySummary, realizedByErkamId]);

  const filteredErkamPlans = useMemo(() => {
    const q = erkamSearch.trim().toLowerCase();
    return erkamPlansForActiveYear.filter((plan) => {
      if (erkamMonthFilter !== 'Semua' && plan.month !== erkamMonthFilter) return false;
      if (!q) return true;
      return (
        plan.activityName.toLowerCase().includes(q) ||
        plan.componentCode.toLowerCase().includes(q) ||
        getMonthLabel(plan.month).toLowerCase().includes(q)
      );
    });
  }, [erkamPlansForActiveYear, erkamMonthFilter, erkamSearch]);

  useEffect(() => {
    setSearchQuery('');
    setTypeFilter('Semua');
    setConfirmDeleteId(null);
    setFeedback(null);
    setReceiptFeedback(null);
    setErkamFormOpen(false);
    setEditingErkam(null);
    setConfirmDeleteErkamId(null);
    setErkamFeedback(null);

    if (activeSubmenu === 'bos_madrasah' && pendingErkamExpenseRef.current) {
      const plan = pendingErkamExpenseRef.current;
      pendingErkamExpenseRef.current = null;
      const monthStr = String(plan.month).padStart(2, '0');
      const suggestedDate =
        plan.year === new Date().getFullYear() && plan.month === new Date().getMonth() + 1
          ? todayIsoDate()
          : `${plan.year}-${monthStr}-01`;

      setEditingTx(null);
      setTransactionType('Keluar');
      setErkamPlanIdInput(plan.id);
      setTransactionDate(suggestedDate);
      setRealizationDate(suggestedDate);
      setRealizationTime(currentIsoTime());
      setAmountInput('');
      setTitleInput(plan.activityName);
      setPartyInput('');
      setNotesInput(
        plan.componentCode
          ? `ERKAM ${getMonthLabel(plan.month)} ${plan.year} · ${plan.componentCode}`
          : `ERKAM ${getMonthLabel(plan.month)} ${plan.year}`
      );
      setManualAccountCode(false);
      setManualReceiptNumber(false);
      setAccountCodeInput(
        generateNextBosNomorKode(bosTransactions, {
          transactionType: 'Keluar',
          effectiveDate: suggestedDate,
          extraText: plan.activityName,
        })
      );
      setReceiptNumberInput(
        generateNextBosNomorBukti(bosTransactions, extractReceiptYear(suggestedDate))
      );
      setFormOpen(true);
      return;
    }

    if (activeSubmenu === 'bos_madrasah' && pendingProofExpenseRef.current) {
      const proof = pendingProofExpenseRef.current;
      pendingProofExpenseRef.current = null;
      const suggestedDate = proof.proofDate || todayIsoDate();
      const hasManualKode = Boolean(proof.accountCode?.trim());
      const hasManualBukti = Boolean(proof.receiptNumber?.trim());

      setEditingTx(null);
      setTransactionType('Keluar');
      setErkamPlanIdInput('');
      setTransactionDate(suggestedDate);
      setRealizationDate(suggestedDate);
      setRealizationTime(currentIsoTime());
      setAmountInput(proof.totalNet > 0 ? String(Math.round(proof.totalNet)) : '');
      setTitleInput(proof.periodLabel ? `${proof.title} (${proof.periodLabel})` : proof.title);
      setPartyInput(
        proof.recipientCount === 1 && proof.recipients[0]?.recipientName
          ? proof.recipients[0].recipientName
          : `Daftar Penerima (${proof.recipientCount} orang)`
      );
      setNotesInput(
        `Bukti Fisik · ${proof.periodLabel}${proof.sourceOfFunds ? ` · ${proof.sourceOfFunds}` : ''}`
      );
      setManualAccountCode(hasManualKode);
      setManualReceiptNumber(hasManualBukti);
      setAccountCodeInput(
        proof.accountCode?.trim() ||
          generateNextBosNomorKode(bosTransactions, {
            transactionType: 'Keluar',
            effectiveDate: suggestedDate,
            extraText: `${proof.title} ${proof.sourceOfFunds}`,
          })
      );
      setReceiptNumberInput(
        proof.receiptNumber?.trim() ||
          generateNextBosNomorBukti(bosTransactions, extractReceiptYear(suggestedDate))
      );
      setFormOpen(true);
      return;
    }

    setFormOpen(false);
    setEditingTx(null);
  }, [activeSubmenu, bosTransactions]);

  // Auto-keep Nomor Kode & Nomor Bukti synced while adding a new BOS transaction
  useEffect(() => {
    if (!formOpen || editingTx) return;
    const effectiveDate =
      transactionType === 'Keluar'
        ? realizationDate || transactionDate || todayIsoDate()
        : transactionDate || todayIsoDate();

    if (!manualAccountCode) {
      setAccountCodeInput(
        generateNextBosNomorKode(bosTransactions, {
          transactionType,
          effectiveDate,
          extraText: `${titleInput} ${partyInput}`,
        })
      );
    }
    if (!manualReceiptNumber) {
      setReceiptNumberInput(
        generateNextBosNomorBukti(bosTransactions, extractReceiptYear(effectiveDate))
      );
    }
  }, [
    formOpen,
    editingTx,
    transactionType,
    transactionDate,
    realizationDate,
    titleInput,
    partyInput,
    manualAccountCode,
    manualReceiptNumber,
    bosTransactions,
  ]);

  const viewStats = useMemo(() => {
    const masuk = bosTransactions
      .filter((t) => t.transactionType === 'Masuk')
      .reduce((acc, t) => acc + t.amount, 0);
    const keluar = bosTransactions
      .filter((t) => t.transactionType === 'Keluar')
      .reduce((acc, t) => acc + t.amount, 0);
    const saldo = masuk - keluar;
    const serapanPct = masuk > 0 ? Math.min(100, Math.round((keluar / masuk) * 100)) : 0;

    return {
      masuk,
      keluar,
      saldo,
      serapanPct,
      count: bosTransactions.length,
    };
  }, [bosTransactions]);

  const activeExpensePeriod = useMemo(
    () => extractYearMonthFromIso(realizationDate || transactionDate || todayIsoDate()),
    [realizationDate, transactionDate]
  );

  const erkamOptionsForActiveYear = useMemo(() => {
    const sameYear = erkamPlans.filter((plan) => plan.year === activeExpensePeriod.year);
    const matchingMonth = sameYear
      .filter((plan) => plan.month === activeExpensePeriod.month)
      .sort((a, b) => a.activityName.localeCompare(b.activityName, 'id'));
    const otherMonths = sameYear
      .filter((plan) => plan.month !== activeExpensePeriod.month)
      .sort((a, b) =>
        a.month !== b.month
          ? a.month - b.month
          : a.activityName.localeCompare(b.activityName, 'id')
      );
    const otherYears = erkamPlans
      .filter((plan) => plan.year !== activeExpensePeriod.year)
      .sort((a, b) => (a.year !== b.year ? b.year - a.year : a.month - b.month));
    return {
      matchingMonth,
      otherMonths,
      otherYears,
    };
  }, [erkamPlans, activeExpensePeriod]);

  const selectedErkamPlan = useMemo(
    () => (erkamPlanIdInput ? erkamPlanById.get(erkamPlanIdInput) || null : null),
    [erkamPlanById, erkamPlanIdInput]
  );

  const customSavedErkamActivities = useMemo(() => {
    const catalogLabels = new Set(
      ERKAM_ACTIVITY_CATALOG.map((item) => item.label.trim().toLowerCase())
    );
    const seen = new Map<string, { label: string; snp: string }>();
    for (const plan of erkamPlans) {
      const label = plan.activityName.trim();
      const key = label.toLowerCase();
      if (!label || catalogLabels.has(key) || seen.has(key)) continue;
      seen.set(key, {
        label,
        snp: plan.componentCode?.trim() || ERKAM_SNP_OPTIONS[0],
      });
    }
    return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [erkamPlans]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bosTransactions
      .filter((tx) => {
        if (typeFilter !== 'Semua' && tx.transactionType !== typeFilter) return false;
        if (!q) return true;
        return (
          tx.title.toLowerCase().includes(q) ||
          tx.studentName.toLowerCase().includes(q) ||
          tx.notes.toLowerCase().includes(q) ||
          (tx.accountCode || '').toLowerCase().includes(q) ||
          (tx.receiptNumber || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Buku Kas Umum: susunan paling atas catatan Penerimaan BOS ('Masuk'), baru ke bawah urutan Pengeluaran ('Keluar')
        if (a.transactionType !== b.transactionType) {
          return a.transactionType === 'Masuk' ? -1 : 1;
        }
        const dateCmp = (a.transactionDate || '').localeCompare(b.transactionDate || '');
        if (dateCmp !== 0) return dateCmp;
        const realCmp = (a.realizationDate || '').localeCompare(b.realizationDate || '');
        if (realCmp !== 0) return realCmp;
        const timeCmp = (a.realizationTime || '').localeCompare(b.realizationTime || '');
        if (timeCmp !== 0) return timeCmp;
        const seqA = extractBosReceiptSeq(a.receiptNumber);
        const seqB = extractBosReceiptSeq(b.receiptNumber);
        if (seqA !== null && seqB !== null && seqA !== seqB) {
          return seqA - seqB;
        }
        return (a.receiptNumber || '').localeCompare(b.receiptNumber || '', 'id', {
          numeric: true,
        });
      });
  }, [bosTransactions, searchQuery, typeFilter]);

  const buildTxSnapshot = (tx: FinanceTransactionRecord) =>
    JSON.stringify({
      accountCode: tx.accountCode || '',
      receiptNumber: tx.receiptNumber || '',
      realizationDate: tx.realizationDate || '',
      realizationTime: tx.realizationTime || '',
      transactionDate: tx.transactionDate || '',
      amount: tx.amount,
      title: tx.title,
      studentName: tx.studentName,
      notes: tx.notes,
    });

  const applyTransactionToReceipt = useCallback(
    (tx: FinanceTransactionRecord) => {
      const defs = loadSavedReceiptDefaults(madrasahIdentity);
      lastSyncedTxSnapshotRef.current = buildTxSnapshot(tx);
      setSelectedBosTxId(tx.id);
      setReceiptTouched(false);
      setManualReceiptKode(false);
      setManualReceiptBukti(false);
      setManualTerbilang(false);
      setManualSumberDana(false);
      setReceiptFeedback(null);

      setReceiptData((prev) => {
        // Lunas dibayar tanggal selalu mengambil dari tanggal realisasi (fallback ke tgl transaksi)
        const nextTanggalLunas = tx.realizationDate || tx.transactionDate || prev.tanggalLunas;
        const otherTxs = bosTransactions.filter((item) => item.id !== tx.id);
        const nextNomorKode =
          tx.accountCode?.trim() ||
          generateNextBosNomorKode(otherTxs, {
            transactionType: tx.transactionType,
            effectiveDate: nextTanggalLunas,
            extraText: `${tx.title} ${tx.notes}`,
          });
        const nextNomorBukti =
          tx.receiptNumber?.trim() ||
          generateNextBosNomorBukti(otherTxs, extractReceiptYear(nextTanggalLunas));
        const detectedSumberDana = detectBosSumberDana({
          nomorKode: nextNomorKode,
          tanggalLunas: nextTanggalLunas,
          extraText: `${tx.title} ${tx.studentName} ${tx.notes}`,
        });
        return {
          ...prev,
          sudahTerimaDari: prev.sudahTerimaDari || defs.sudahTerimaDari,
          namaSatuanPendidikan: prev.namaSatuanPendidikan || defs.namaSatuanPendidikan,
          desaKecamatan: prev.desaKecamatan || defs.desaKecamatan,
          kabupaten: prev.kabupaten || defs.kabupaten,
          provinsi: prev.provinsi || defs.provinsi,
          sumberDana: detectedSumberDana,
          namaKepala: prev.namaKepala || defs.namaKepala,
          namaBendahara: prev.namaBendahara || defs.namaBendahara,
          nomorKode: nextNomorKode,
          nomorBukti: nextNomorBukti,
          jumlahUang: tx.amount,
          terbilang: terbilangRupiah(tx.amount),
          untukPembayaran: tx.title,
          penerimaUang: tx.studentName || prev.penerimaUang,
          tanggalLunas: nextTanggalLunas,
        };
      });
    },
    [bosTransactions, madrasahIdentity]
  );

  // Sinkron otomatis jika transaksi BOS yang sedang dipilih diperbarui/dihapus,
  // atau otomatis pilih transaksi Belanja BOS terbaru saat belum disentuh manual
  useEffect(() => {
    if (selectedBosTxId) {
      const linkedTx = bosTransactions.find((tx) => tx.id === selectedBosTxId);
      if (!linkedTx) {
        lastSyncedTxSnapshotRef.current = '';
        setSelectedBosTxId('');
        return;
      }
      const nextSnapshot = buildTxSnapshot(linkedTx);
      if (nextSnapshot !== lastSyncedTxSnapshotRef.current) {
        applyTransactionToReceipt(linkedTx);
      }
      return;
    }

    if (receiptTouched) return;
    if (bosTransactions.length > 0) {
      const preferredTx =
        bosTransactions.find((tx) => tx.transactionType === 'Keluar') || bosTransactions[0];
      if (preferredTx) {
        applyTransactionToReceipt(preferredTx);
      }
      return;
    }

    const defaultDate = receiptData.tanggalLunas || todayIsoDate();
    setReceiptData((prev) => {
      const nextKode = manualReceiptKode
        ? prev.nomorKode
        : generateNextBosNomorKode([], {
            transactionType: 'Keluar',
            effectiveDate: defaultDate,
          });
      const nextBukti = manualReceiptBukti
        ? prev.nomorBukti
        : generateNextBosNomorBukti([], extractReceiptYear(defaultDate));
      const nextSumber = manualSumberDana
        ? prev.sumberDana
        : detectBosSumberDana({ nomorKode: nextKode, tanggalLunas: defaultDate });
      if (
        prev.nomorKode === nextKode &&
        prev.nomorBukti === nextBukti &&
        prev.sumberDana === nextSumber
      ) {
        return prev;
      }
      return {
        ...prev,
        nomorKode: nextKode,
        nomorBukti: nextBukti,
        sumberDana: nextSumber,
      };
    });
  }, [
    bosTransactions,
    selectedBosTxId,
    receiptTouched,
    manualReceiptKode,
    manualReceiptBukti,
    manualSumberDana,
    receiptData.tanggalLunas,
    applyTransactionToReceipt,
  ]);

  const handleOpenReceiptForTx = (tx: FinanceTransactionRecord) => {
    applyTransactionToReceipt(tx);
    onChangeSubmenu('cetak_kwitansi');
  };

  const handleStartStandaloneReceipt = () => {
    lastSyncedTxSnapshotRef.current = '';
    setSelectedBosTxId('');
    setReceiptTouched(true);
    setManualReceiptKode(false);
    setManualReceiptBukti(false);
    setManualTerbilang(false);
    setManualSumberDana(false);
    setReceiptFeedback(null);
    const defaultDate = todayIsoDate();
    const nextKode = generateNextBosNomorKode(bosTransactions, {
      transactionType: 'Keluar',
      effectiveDate: defaultDate,
    });
    const nextBukti = generateNextBosNomorBukti(
      bosTransactions,
      extractReceiptYear(defaultDate)
    );
    setReceiptData((prev) => ({
      ...prev,
      nomorKode: nextKode,
      nomorBukti: nextBukti,
      tanggalLunas: defaultDate,
      sumberDana: detectBosSumberDana({ nomorKode: nextKode, tanggalLunas: defaultDate }),
    }));
  };

  const updateReceiptField = <K extends keyof ReceiptFormData>(
    key: K,
    value: ReceiptFormData[K]
  ) => {
    setReceiptTouched(true);
    setReceiptData((prev) => {
      const next: ReceiptFormData = { ...prev, [key]: value };
      if (key === 'jumlahUang' && !manualTerbilang) {
        next.terbilang = terbilangRupiah(Number(value) || 0);
      }
      if (key === 'tanggalLunas') {
        const nextDateStr = String(value || todayIsoDate());
        const nextStage = detectBosStageNumber({ tanggalLunas: nextDateStr });
        const nextYear = extractReceiptYear(nextDateStr);
        if (!manualReceiptKode) {
          if (!selectedBosTxId) {
            next.nomorKode = generateNextBosNomorKode(bosTransactions, {
              transactionType: 'Keluar',
              effectiveDate: nextDateStr,
              extraText: next.untukPembayaran,
            });
          } else {
            next.nomorKode = next.nomorKode
              .replace(/APBN_BOS_SEMESTER_[12]/i, `APBN_BOS_SEMESTER_${nextStage}`)
              .replace(/\/TUNAI\/\d{4}\//, `/TUNAI/${nextYear}/`);
          }
        }
        if (!manualReceiptBukti && !selectedBosTxId) {
          next.nomorBukti = generateNextBosNomorBukti(bosTransactions, nextYear);
        }
      }
      if ((key === 'nomorKode' || key === 'tanggalLunas') && !manualSumberDana) {
        next.sumberDana = detectBosSumberDana({
          nomorKode: next.nomorKode,
          tanggalLunas: next.tanggalLunas,
        });
      }
      saveReceiptInstitutionalDefaults(next);
      return next;
    });
  };

  const handleSyncReceiptToBos = async () => {
    if (!firebaseUser || !profile) return;
    if (!Number.isFinite(receiptData.jumlahUang) || receiptData.jumlahUang <= 0) {
      setReceiptFeedback({
        type: 'error',
        text: 'Nominal kwitansi harus lebih dari Rp 0 sebelum disinkronkan ke Buku Kas BOS.',
      });
      return;
    }
    const cleanTitle = receiptData.untukPembayaran.trim();
    if (cleanTitle.length < 2) {
      setReceiptFeedback({
        type: 'error',
        text: 'Kolom "Untuk Pembayaran" minimal 2 karakter.',
      });
      return;
    }

    const effectiveDate = receiptData.tanggalLunas || todayIsoDate();
    const linkedTx = bosTransactions.find((tx) => tx.id === selectedBosTxId);
    const otherTxs = linkedTx
      ? bosTransactions.filter((tx) => tx.id !== linkedTx.id)
      : bosTransactions;

    const finalKode =
      receiptData.nomorKode.trim() ||
      generateNextBosNomorKode(otherTxs, {
        transactionType: linkedTx?.transactionType || 'Keluar',
        effectiveDate,
        extraText: cleanTitle,
      });
    const finalBukti =
      receiptData.nomorBukti.trim() ||
      generateNextBosNomorBukti(otherTxs, extractReceiptYear(effectiveDate));

    setSyncingReceiptToBos(true);
    setReceiptFeedback(null);
    try {
      if (linkedTx) {
        await updateFinanceTransaction(linkedTx, {
          classLevel: linkedTx.classLevel || 'Umum',
          transactionType: linkedTx.transactionType,
          amount: receiptData.jumlahUang,
          transactionDate: linkedTx.transactionDate || effectiveDate,
          realizationDate: effectiveDate,
          realizationTime: linkedTx.realizationTime || '',
          accountCode: finalKode,
          receiptNumber: finalBukti,
          studentId: linkedTx.studentId || '',
          studentName: receiptData.penerimaUang.trim(),
          title: cleanTitle,
          paymentStatus: linkedTx.paymentStatus || 'Lunas',
          notes: linkedTx.notes || receiptData.sumberDana.trim(),
          erkamPlanId: linkedTx.erkamPlanId || '',
        });
        setReceiptData((prev) => ({
          ...prev,
          nomorKode: finalKode,
          nomorBukti: finalBukti,
          tanggalLunas: effectiveDate,
        }));
        setReceiptFeedback({
          type: 'success',
          text: `Data kwitansi (Kode & Bukti ${finalBukti}, Tgl. Realisasi ${effectiveDate}) berhasil disinkronkan ke Buku Kas BOS.`,
        });
      } else {
        const createdId = await createFinanceTransaction({
          category: 'bos_madrasah',
          classLevel: 'Umum',
          transactionType: 'Keluar',
          amount: receiptData.jumlahUang,
          transactionDate: effectiveDate,
          realizationDate: effectiveDate,
          realizationTime: currentIsoTime(),
          accountCode: finalKode,
          receiptNumber: finalBukti,
          studentId: '',
          studentName: receiptData.penerimaUang.trim(),
          title: cleanTitle,
          paymentStatus: 'Lunas',
          notes: receiptData.sumberDana.trim(),
          actorUid: firebaseUser.uid,
          actorName: profile.displayName,
        });
        if (createdId) {
          setSelectedBosTxId(createdId);
        }
        setReceiptData((prev) => ({
          ...prev,
          nomorKode: finalKode,
          nomorBukti: finalBukti,
          tanggalLunas: effectiveDate,
        }));
        setReceiptFeedback({
          type: 'success',
          text: `Pengeluaran baru (Bukti ${finalBukti}, Tgl. Realisasi ${effectiveDate}) tercatat otomatis & tersinkron di Buku Kas BOS.`,
        });
      }
    } catch {
      setReceiptFeedback({
        type: 'error',
        text: 'Gagal menyinkronkan data kwitansi ke Buku Kas BOS.',
      });
    } finally {
      setSyncingReceiptToBos(false);
    }
  };

  const handlePrintReceipt = () => {
    if (typeof window === 'undefined') return;
    document.body.classList.add('printing-receipt');
    const cleanup = () => {
      document.body.classList.remove('printing-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1200);
    }, 60);
  };

  const handleDownloadReceiptPdf = () => {
    downloadReceiptPdf(receiptData);
  };

  const resetForm = (overrideType: FinanceTransactionType = 'Masuk') => {
    const today = todayIsoDate();
    const initialTitle =
      overrideType === 'Masuk' ? 'Pencairan Dana BOS Tahap I' : 'Belanja ATK & Operasional Madrasah';
    const initialParty = overrideType === 'Masuk' ? 'Kementerian Agama / RKAM BOS' : '';
    setEditingTx(null);
    setTransactionType(overrideType);
    setErkamPlanIdInput('');
    setAmountInput('');
    setTransactionDate(today);
    setRealizationDate(overrideType === 'Keluar' ? today : '');
    setRealizationTime(overrideType === 'Keluar' ? currentIsoTime() : '');
    setManualAccountCode(false);
    setManualReceiptNumber(false);
    setAccountCodeInput(
      generateNextBosNomorKode(bosTransactions, {
        transactionType: overrideType,
        effectiveDate: today,
        extraText: `${initialTitle} ${initialParty}`,
      })
    );
    setReceiptNumberInput(generateNextBosNomorBukti(bosTransactions, extractReceiptYear(today)));
    setPartyInput(initialParty);
    setTitleInput(initialTitle);
    setNotesInput('');
  };

  const handleSelectErkamForExpense = (planId: string) => {
    setErkamPlanIdInput(planId);
    if (!planId) return;
    const plan = erkamPlanById.get(planId);
    if (!plan) return;
    setTitleInput(plan.activityName);
    if (!notesInput || notesInput.startsWith('ERKAM ')) {
      setNotesInput(
        plan.componentCode
          ? `ERKAM ${getMonthLabel(plan.month)} ${plan.year} · ${plan.componentCode}`
          : `ERKAM ${getMonthLabel(plan.month)} ${plan.year}`
      );
    }
  };

  const handleOpenExpenseFromErkam = (plan: ErkamPlanRecord) => {
    pendingErkamExpenseRef.current = plan;
    onChangeSubmenu('bos_madrasah');
  };

  const resetErkamForm = (defaultMonth?: number) => {
    const initialMonth =
      defaultMonth ??
      (erkamMonthFilter === 'Semua' ? new Date().getMonth() + 1 : erkamMonthFilter);
    setEditingErkam(null);
    setErkamYearInput(erkamYearFilter);
    setErkamMonthInput(initialMonth);
    setErkamSelectedMonths([initialMonth]);
    setErkamActivityInput('');
    setErkamComponentInput('');
    setErkamActivityManualMode(false);
  };

  const handleErkamActivityChange = (
    nextValue: string,
    explicitSnp?: string
  ) => {
    setErkamActivityInput(nextValue);

    if (explicitSnp) {
      setErkamComponentInput(explicitSnp);
      return;
    }

    if (!nextValue.trim()) {
      setErkamComponentInput('');
      return;
    }

    const detection = detectStandarSnpFromActivity(nextValue);
    setErkamComponentInput(detection.matched && detection.snp ? detection.snp : '');
  };

  const handleEnableManualErkamActivity = (clearCatalogSelection = false) => {
    setErkamActivityManualMode(true);
    if (clearCatalogSelection) {
      const isCatalogOrSaved =
        ERKAM_ACTIVITY_CATALOG.some(
          (item) => item.label.toLowerCase() === erkamActivityInput.trim().toLowerCase()
        ) ||
        customSavedErkamActivities.some(
          (item) => item.label.toLowerCase() === erkamActivityInput.trim().toLowerCase()
        );
      if (isCatalogOrSaved) {
        setErkamActivityInput('');
        setErkamComponentInput('');
      }
    }
    setTimeout(() => {
      erkamManualInputRef.current?.focus();
    }, 0);
  };

  const handleOpenAddErkam = (defaultMonth?: number) => {
    setErkamFeedback(null);
    resetErkamForm(defaultMonth);
    setErkamFormOpen(true);
  };

  const handleOpenEditErkam = (plan: ErkamPlanRecord) => {
    setErkamFeedback(null);
    setEditingErkam(plan);
    setErkamYearInput(plan.year);
    setErkamMonthInput(plan.month);
    setErkamSelectedMonths([plan.month]);
    setErkamActivityInput(plan.activityName);
    setErkamComponentInput(plan.componentCode || '');
    const isCatalogOrSaved =
      ERKAM_ACTIVITY_CATALOG.some(
        (item) => item.label.toLowerCase() === plan.activityName.trim().toLowerCase()
      ) ||
      customSavedErkamActivities.some(
        (item) => item.label.toLowerCase() === plan.activityName.trim().toLowerCase()
      );
    setErkamActivityManualMode(!isCatalogOrSaved);
    setErkamFormOpen(true);
  };

  const handleSubmitErkam = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;

    const cleanActivity = erkamActivityInput.trim();
    if (cleanActivity.length < 2) {
      setErkamFeedback({
        type: 'error',
        text: 'Uraian kegiatan ERKAM minimal 2 karakter.',
      });
      return;
    }

    const detected = detectStandarSnpFromActivity(cleanActivity);
    const savedCustom = customSavedErkamActivities.find(
      (item) => item.label.toLowerCase() === cleanActivity.toLowerCase()
    );
    const cleanComponent =
      erkamComponentInput.trim() ||
      (detected.matched && detected.snp ? detected.snp : '') ||
      savedCustom?.snp ||
      '';

    const sortedSelectedMonths = Array.from(new Set(erkamSelectedMonths)).sort((a, b) => a - b);
    if (!editingErkam && sortedSelectedMonths.length === 0) {
      setErkamFeedback({
        type: 'error',
        text: 'Pilih minimal 1 bulan pelaksanaan kegiatan ERKAM.',
      });
      return;
    }

    setSavingErkam(true);
    setErkamFeedback(null);
    try {
      if (editingErkam) {
        await updateErkamPlan(editingErkam, {
          year: erkamYearInput,
          month: erkamMonthInput,
          activityName: cleanActivity,
          componentCode: cleanComponent,
          plannedAmount: 0,
          notes: '',
        });
        setErkamFeedback({
          type: 'success',
          text: `Kegiatan ERKAM "${cleanActivity}" (${getMonthLabel(erkamMonthInput)} ${erkamYearInput}) berhasil diperbarui.`,
        });
      } else {
        if (sortedSelectedMonths.length === 1) {
          await createErkamPlan({
            year: erkamYearInput,
            month: sortedSelectedMonths[0],
            activityName: cleanActivity,
            componentCode: cleanComponent,
            plannedAmount: 0,
            notes: '',
            actorUid: firebaseUser.uid,
            actorName: profile.displayName,
          });
          setErkamFeedback({
            type: 'success',
            text: `Kegiatan ERKAM "${cleanActivity}" (${getMonthLabel(sortedSelectedMonths[0])} ${erkamYearInput}) berhasil ditambahkan.`,
          });
        } else {
          await createErkamPlansForMonths({
            year: erkamYearInput,
            months: sortedSelectedMonths,
            activityName: cleanActivity,
            componentCode: cleanComponent,
            plannedAmount: 0,
            notes: '',
            actorUid: firebaseUser.uid,
            actorName: profile.displayName,
          });
          setErkamFeedback({
            type: 'success',
            text: `Kegiatan ERKAM "${cleanActivity}" berhasil ditambahkan untuk ${sortedSelectedMonths.length} bulan (${sortedSelectedMonths
              .map((m) => getMonthLabel(m))
              .join(', ')} ${erkamYearInput}).`,
          });
        }
        setErkamYearFilter(erkamYearInput);
      }
      setErkamFormOpen(false);
      resetErkamForm();
    } catch {
      setErkamFeedback({
        type: 'error',
        text: 'Gagal menyimpan data ERKAM. Periksa kembali isian formulir.',
      });
    } finally {
      setSavingErkam(false);
    }
  };

  const handleDeleteErkam = async (plan: ErkamPlanRecord) => {
    setDeletingErkamId(plan.id);
    setErkamFeedback(null);
    try {
      await deleteErkamPlan(plan);
      setConfirmDeleteErkamId(null);
      setErkamFeedback({
        type: 'success',
        text: `Kegiatan ERKAM "${plan.activityName}" (${getMonthLabel(plan.month)} ${plan.year}) telah dihapus.`,
      });
    } catch {
      setErkamFeedback({
        type: 'error',
        text: 'Gagal menghapus rencana kegiatan ERKAM.',
      });
    } finally {
      setDeletingErkamId(null);
    }
  };

  const handleExportErkam = () => {
    const rows = filteredErkamPlans.map((plan) => {
      const realized = realizedByErkamId.get(plan.id) || 0;
      const statusLabel = realized > 0 ? 'Sudah Realisasi' : 'Belum Realisasi';
      return {
        monthLabel: getMonthLabel(plan.month),
        componentCode: plan.componentCode,
        activityName: plan.activityName,
        realizedAmount: realized,
        statusLabel,
      };
    });
    exportErkamToExcel({
      rows,
      year: erkamYearFilter,
      madrasahName,
    });
  };

  const handleOpenAdd = (initialType: FinanceTransactionType = 'Masuk') => {
    setFeedback(null);
    resetForm(initialType);
    setFormOpen(true);
  };

  const handleOpenEdit = (tx: FinanceTransactionRecord) => {
    setFeedback(null);
    setEditingTx(tx);
    setTransactionType(tx.transactionType);
    setErkamPlanIdInput(tx.erkamPlanId || '');
    setAmountInput(String(tx.amount));
    setTransactionDate(tx.transactionDate);
    const effectiveRealDate =
      tx.realizationDate || (tx.transactionType === 'Keluar' ? tx.transactionDate : '');
    setRealizationDate(effectiveRealDate);
    setRealizationTime(tx.realizationTime || '');
    const otherTxs = bosTransactions.filter((item) => item.id !== tx.id);
    const fallbackKode = generateNextBosNomorKode(otherTxs, {
      transactionType: tx.transactionType,
      effectiveDate: effectiveRealDate || tx.transactionDate,
      extraText: `${tx.title} ${tx.notes}`,
    });
    const fallbackBukti = generateNextBosNomorBukti(
      otherTxs,
      extractReceiptYear(effectiveRealDate || tx.transactionDate)
    );
    setManualAccountCode(Boolean(tx.accountCode));
    setManualReceiptNumber(Boolean(tx.receiptNumber));
    setAccountCodeInput(tx.accountCode || fallbackKode);
    setReceiptNumberInput(tx.receiptNumber || fallbackBukti);
    setPartyInput(tx.studentName || '');
    setTitleInput(tx.title);
    setNotesInput(tx.notes || '');
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;

    const numericAmount = Number(amountInput.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFeedback({ type: 'error', text: 'Masukkan nominal dana BOS lebih dari Rp 0.' });
      return;
    }
    if (numericAmount > LIMITS.FINANCE_AMOUNT_MAX) {
      setFeedback({
        type: 'error',
        text: `Nominal maksimal ${formatRupiah(LIMITS.FINANCE_AMOUNT_MAX)}.`,
      });
      return;
    }

    const effectiveTitle =
      titleInput.trim() ||
      (transactionType === 'Masuk' ? 'Penerimaan Dana BOS Madrasah' : 'Realisasi Belanja BOS Madrasah');
    if (effectiveTitle.length < 2) {
      setFeedback({ type: 'error', text: 'Uraian transaksi BOS minimal 2 karakter.' });
      return;
    }

    const effectiveRealizationDate =
      transactionType === 'Keluar' ? realizationDate || transactionDate : '';
    const effectiveRealizationTime =
      transactionType === 'Keluar' ? realizationTime.trim() : '';
    const dateForCode = effectiveRealizationDate || transactionDate || todayIsoDate();
    const otherTxs = editingTx
      ? bosTransactions.filter((item) => item.id !== editingTx.id)
      : bosTransactions;
    const finalAccountCode =
      accountCodeInput.trim() ||
      generateNextBosNomorKode(otherTxs, {
        transactionType,
        effectiveDate: dateForCode,
        extraText: `${effectiveTitle} ${partyInput}`,
      });
    const finalReceiptNumber =
      receiptNumberInput.trim() ||
      generateNextBosNomorBukti(otherTxs, extractReceiptYear(dateForCode));
    const finalErkamPlanId = transactionType === 'Keluar' ? erkamPlanIdInput : '';

    setSaving(true);
    setFeedback(null);
    try {
      if (editingTx) {
        await updateFinanceTransaction(editingTx, {
          classLevel: 'Umum',
          transactionType,
          amount: numericAmount,
          transactionDate,
          realizationDate: effectiveRealizationDate,
          realizationTime: effectiveRealizationTime,
          accountCode: finalAccountCode,
          receiptNumber: finalReceiptNumber,
          studentId: '',
          studentName: partyInput.trim(),
          title: effectiveTitle,
          paymentStatus: '',
          notes: notesInput.trim(),
          erkamPlanId: finalErkamPlanId,
        });
        setFeedback({
          type: 'success',
          text: `Catatan BOS "${effectiveTitle}" (${formatRupiah(numericAmount)}, Bukti ${finalReceiptNumber}) berhasil diperbarui.`,
        });
      } else {
        const createdId = await createFinanceTransaction({
          category: 'bos_madrasah',
          classLevel: 'Umum',
          transactionType,
          amount: numericAmount,
          transactionDate,
          realizationDate: effectiveRealizationDate,
          realizationTime: effectiveRealizationTime,
          accountCode: finalAccountCode,
          receiptNumber: finalReceiptNumber,
          studentId: '',
          studentName: partyInput.trim(),
          title: effectiveTitle,
          paymentStatus: '',
          notes: notesInput.trim(),
          erkamPlanId: finalErkamPlanId,
          actorUid: firebaseUser.uid,
          actorName: profile.displayName,
        });
        if (createdId && transactionType === 'Keluar') {
          setSelectedBosTxId(createdId);
          setReceiptTouched(false);
        }
        setFeedback({
          type: 'success',
          text: `Transaksi BOS "${effectiveTitle}" sebesar ${formatRupiah(numericAmount)} (Bukti ${finalReceiptNumber}) tersimpan otomatis.`,
        });
      }
      setFormOpen(false);
      resetForm();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyimpan catatan BOS Madrasah. Periksa kembali isian formulir Anda.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tx: FinanceTransactionRecord) => {
    setDeletingId(tx.id);
    setFeedback(null);
    try {
      await deleteFinanceTransaction(tx);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        text: `Catatan "${tx.title}" telah dihapus.`,
      });
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menghapus transaksi BOS.' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCurrent = () => {
    exportFinanceToExcel({
      transactions: filteredTransactions,
      sheetTitle: 'BOS Madrasah',
      filePrefix: 'BOS_Madrasah',
      madrasahName,
    });
  };

  const physicalProofStats = useMemo(() => {
    const totalNet = physicalProofs.reduce((sum, item) => sum + (item.totalNet || 0), 0);
    return {
      count: physicalProofs.length,
      totalNet,
    };
  }, [physicalProofs]);

  const handleCreateBosExpenseFromProof = (proof: PhysicalProofRecord) => {
    pendingProofExpenseRef.current = proof;
    onChangeSubmenu('bos_madrasah');
  };

  // Hub view when activeSubmenu is null
  if (!activeSubmenu) {
    return (
      <div className="space-y-6">
        <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C]">
          <p className="text-xs font-semibold text-[#F3D88B]">
            Administrasi Keuangan Madrasah
          </p>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
            Keuangan Madrasah
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Kelola pencatatan dana BOS Madrasah, perencanaan kegiatan ERKAM bulanan (Januari–Desember), cetak kwitansi resmi, dan dokumen Bukti Fisik / Daftar Penerima Honor secara terpadu.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => onChangeSubmenu('erkam')}
            className="w-full text-left bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 hover:border-[#064E3B]/60 hover:bg-[#F5F3EC] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-[#064E3B]/10 text-[#064E3B] flex items-center justify-center shrink-0 mt-0.5">
                <ClipboardList className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 group-hover:text-[#064E3B] transition-colors">
                    ERKAM (Jan–Des)
                  </h2>
                  <span className="text-[11px] font-semibold text-[#064E3B] bg-[#064E3B]/8 px-2 py-0.5 rounded-md">
                    Rencana Kegiatan &amp; Anggaran Tahunan
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Susun daftar pengeluaran kegiatan tiap bulan mulai Januari hingga Desember dalam 1 tahun anggaran agar otomatis tersedia sebagai pilihan saat mencatat Pengeluaran BOS.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#EAE6DB]">
              <div className="sm:text-right">
                <p className="font-mono text-sm font-bold text-[#062C21] tabular-nums">
                  {erkamYearStats.count} Kegiatan
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {erkamYearStats.activeMonths}/12 bulan ({erkamYearFilter})
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B]">
                <span>Buka</span>
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubmenu('bos_madrasah')}
            className="w-full text-left bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 hover:border-[#064E3B]/60 hover:bg-[#F5F3EC] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-[#064E3B]/10 text-[#064E3B] flex items-center justify-center shrink-0 mt-0.5">
                <Landmark className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 group-hover:text-[#064E3B] transition-colors">
                    BOS Madrasah
                  </h2>
                  <span className="text-[11px] font-semibold text-[#064E3B] bg-[#064E3B]/8 px-2 py-0.5 rounded-md">
                    Bantuan Operasional Sekolah
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Catat pencairan dana BOS, realisasi belanja (terhubung opsi kegiatan ERKAM, tanggal transaksi, tanggal realisasi, nomor kode, nomor bukti), sisa saldo, serta ekspor Excel.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#EAE6DB]">
              <div className="sm:text-right">
                <p className="font-mono text-sm font-bold text-[#062C21] tabular-nums">
                  {formatRupiah(viewStats.saldo)}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {viewStats.count} transaksi tercatat
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B]">
                <span>Buka</span>
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubmenu('cetak_kwitansi')}
            className="w-full text-left bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 hover:border-[#064E3B]/60 hover:bg-[#F5F3EC] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-[#064E3B]/10 text-[#064E3B] flex items-center justify-center shrink-0 mt-0.5">
                <Printer className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 group-hover:text-[#064E3B] transition-colors">
                    Cetak Kwitansi
                  </h2>
                  <span className="text-[11px] font-semibold text-[#064E3B] bg-[#064E3B]/8 px-2 py-0.5 rounded-md">
                    Format Resmi A4 &amp; PDF
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Susun, pratinjau, unduh PDF, dan cetak Kuitansi/Bukti Pembayaran BOS lengkap dengan Nomor Kode, Nomor Bukti, Terbilang otomatis, serta Tanda Tangan Penerima, Kepala, dan Bendahara.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#EAE6DB]">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B]">
                <span>Buka</span>
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubmenu('bukti_fisik')}
            className="w-full text-left bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 hover:border-amber-600/60 hover:bg-amber-50/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer group"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-amber-600/12 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 group-hover:text-amber-900 transition-colors">
                    Bukti Fisik (Daftar Penerima Honor &amp; Tanda Terima)
                  </h2>
                  <span className="text-[11px] font-semibold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md">
                    SPJ &amp; Daftar Penerima
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Susun daftar penerima Honor Guru, Honor Bendahara, Operator, Petugas Kebersihan, Pembina Ekstra, Panitia/ANBK, Transport Kegiatan, Konsumsi Kegiatan, dan bukti tanda terima lainnya lengkap dengan tanda tangan penerima, PDF resmi, &amp; ekspor Excel.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#EAE6DB]">
              <div className="sm:text-right">
                <p className="font-mono text-sm font-bold text-amber-950 tabular-nums">
                  {formatRupiah(physicalProofStats.totalNet)}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {physicalProofStats.count} dokumen tersimpan
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-900">
                <span>Buka</span>
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </button>
        </div>
      </div>
    );
  }

  // Submenu: ERKAM (Rencana Pengeluaran Kegiatan Januari–Desember)
  if (activeSubmenu === 'erkam') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onChangeSubmenu(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Keuangan Madrasah</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeSubmenu('bos_madrasah')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
            >
              <Landmark className="w-4 h-4" />
              <span>Buka Buku Kas BOS Madrasah</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSubmenu('bukti_fisik')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-amber-900 hover:bg-amber-50/70 transition-colors cursor-pointer"
            >
              <FileCheck2 className="w-4 h-4" />
              <span>Bukti Fisik</span>
            </button>
          </div>
        </div>

        {/* Executive Banner */}
        <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#F3D88B]">
              Submenu Keuangan Madrasah · Rencana Kerja &amp; Anggaran Madrasah
            </p>
            <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
              ERKAM Tahun {erkamYearFilter} (Januari – Desember)
            </h1>
            <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
              Catat rencana pengeluaran kegiatan madrasah setiap bulan selama 1 tahun agar saat input Pengeluaran BOS sudah tersedia opsi kegiatannya.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={erkamYearFilter}
              onChange={(e) => setErkamYearFilter(Number(e.target.value))}
              className="px-3.5 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-mono font-semibold"
              aria-label="Pilih Tahun Anggaran ERKAM"
            >
              {availableErkamYears.map((yr) => (
                <option key={yr} value={yr}>
                  Tahun {yr}
                </option>
              ))}
            </select>

            {filteredErkamPlans.length > 0 && (
              <button
                type="button"
                onClick={handleExportErkam}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-medium hover:bg-[#104A39] transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Ekspor Excel (.xlsx)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleOpenAddErkam()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Kegiatan ERKAM</span>
            </button>
          </div>
        </div>

        {erkamFeedback && (
          <div
            className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
              erkamFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {erkamFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{erkamFeedback.text}</span>
          </div>
        )}

        {/* Harmonized KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">
                Total Kegiatan ERKAM ({erkamYearFilter})
              </span>
              <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 text-[#064E3B] flex items-center justify-center shrink-0">
                <ClipboardList className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
              {erkamYearStats.count} <span className="text-xs font-sans font-medium text-slate-500">Kegiatan</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">Terjadwal untuk tahun {erkamYearFilter}</p>
          </div>

          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Cakupan Bulan</span>
              <span className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200/70 text-sky-700 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
              {erkamYearStats.activeMonths} / 12
            </p>
            <p className="text-xs text-slate-500 mt-1">Bulan Januari – Desember terisi</p>
          </div>

          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Standar SNP Terisi</span>
              <span className="w-8 h-8 rounded-lg bg-violet-50 border border-violet-200/70 text-violet-700 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
              {erkamYearStats.uniqueSnpCount} / 8
            </p>
            <p className="text-xs text-slate-500 mt-1">Komponen Standar Nasional Pendidikan</p>
          </div>

          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Realisasi di BOS</span>
              <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
                <Landmark className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-xl sm:text-2xl font-bold text-[#064E3B] tabular-nums mt-2">
              {formatRupiah(erkamYearStats.realizedTotal)}
            </p>
            <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {erkamYearStats.realizedCount} kegiatan sudah terealisasi
            </p>
          </div>
        </div>

        {/* Add / Edit ERKAM Form */}
        {erkamFormOpen && (
          <form
            onSubmit={handleSubmitErkam}
            className="bg-[#FCFBF8] border border-[#D8D3C6] rounded-xl overflow-hidden"
          >
            <div className="px-6 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  {editingErkam
                    ? 'Perbarui Kegiatan ERKAM'
                    : 'Tambah Pengeluaran Kegiatan ERKAM'}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Isi Uraian Kegiatan dan Bulan pelaksanaan (Januari – Desember {erkamYearInput}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErkamFormOpen(false);
                  resetErkamForm();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-[#FCFBF8] text-slate-700 text-xs font-medium hover:bg-[#EAE7DC] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </div>

            <div className="p-6 space-y-5">
              {editingErkam ? (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div className="md:col-span-8 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Uraian Kegiatan <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={LIMITS.ERKAM_ACTIVITY_MAX}
                      value={erkamActivityInput}
                      onChange={(e) => handleErkamActivityChange(e.target.value)}
                      placeholder="Ketik uraian kegiatan ERKAM..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                    />
                  </div>

                  <div className="md:col-span-4 space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Bulan <span className="text-red-600">*</span>
                    </label>
                    <select
                      required
                      value={erkamMonthInput}
                      onChange={(e) => setErkamMonthInput(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                    >
                      {MONTH_OPTIONS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {String(m.value).padStart(2, '0')} · {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Uraian Kegiatan <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={LIMITS.ERKAM_ACTIVITY_MAX}
                      value={erkamActivityInput}
                      onChange={(e) => handleErkamActivityChange(e.target.value)}
                      placeholder="Contoh: Pembayaran Honorarium Guru, Langganan Daya & Jasa, ATK..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Pilih Bulan Pelaksanaan (Ceklis Januari – Desember) <span className="text-red-600">*</span>
                        </label>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Ceklis lebih dari satu bulan untuk kegiatan rutin bulanan seperti honor guru. Terpilih:{' '}
                          <span className="font-semibold text-[#064E3B]">
                            {erkamSelectedMonths.length} bulan
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setErkamSelectedMonths([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
                          }
                          className="px-2.5 py-1 rounded-md border border-emerald-700/30 bg-emerald-50 text-[#064E3B] text-[11px] font-semibold hover:bg-emerald-100 transition-colors cursor-pointer"
                        >
                          Semua Bulan (Jan–Des)
                        </button>
                        <button
                          type="button"
                          onClick={() => setErkamSelectedMonths([1, 2, 3, 4, 5, 6])}
                          className="px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-white text-slate-700 text-[11px] font-medium hover:bg-[#F5F3EC] transition-colors cursor-pointer"
                        >
                          Jan–Jun
                        </button>
                        <button
                          type="button"
                          onClick={() => setErkamSelectedMonths([7, 8, 9, 10, 11, 12])}
                          className="px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-white text-slate-700 text-[11px] font-medium hover:bg-[#F5F3EC] transition-colors cursor-pointer"
                        >
                          Jul–Des
                        </button>
                        <button
                          type="button"
                          onClick={() => setErkamSelectedMonths([])}
                          className="px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-white text-slate-500 text-[11px] font-medium hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                      {MONTH_OPTIONS.map((m) => {
                        const checked = erkamSelectedMonths.includes(m.value);
                        return (
                          <label
                            key={m.value}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer select-none ${
                              checked
                                ? 'bg-emerald-50 border-[#064E3B] text-[#064E3B] font-semibold shadow-2xs'
                                : 'bg-white border-[#DDD9CE] text-slate-700 hover:bg-[#F5F3EC]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setErkamSelectedMonths((prev) =>
                                    Array.from(new Set([...prev, m.value])).sort((a, b) => a - b)
                                  );
                                } else {
                                  setErkamSelectedMonths((prev) =>
                                    prev.filter((item) => item !== m.value)
                                  );
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B] accent-[#064E3B] cursor-pointer"
                            />
                            <span className="truncate">
                              {String(m.value).padStart(2, '0')} · {m.label}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-4 border-t border-[#EAE6DB] bg-[#F5F3EC] flex items-center justify-end">
              <button
                type="submit"
                disabled={savingErkam}
                className="px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-medium hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
              >
                {savingErkam
                  ? 'Menyimpan...'
                  : editingErkam
                  ? 'Perbarui Kegiatan ERKAM'
                  : erkamSelectedMonths.length > 1
                  ? `Simpan Kegiatan (${erkamSelectedMonths.length} Bulan)`
                  : 'Simpan Kegiatan ERKAM'}
              </button>
            </div>
          </form>
        )}

        {/* 12-Month Calendar Summary (Januari – Desember) */}
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#064E3B]" />
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Rekap Bulanan ERKAM (Januari – Desember {erkamYearFilter})
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setErkamMonthFilter('Semua')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                erkamMonthFilter === 'Semua'
                  ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                  : 'bg-white text-slate-700 border-[#D4CFC2] hover:bg-[#F5F3EC]'
              }`}
            >
              Tampilkan Semua Bulan (Jan–Des)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {erkamMonthlySummary.map((item) => {
              const isSelected = erkamMonthFilter === item.month;
              const theme = ERKAM_MONTH_CARD_THEMES[item.month] || ERKAM_MONTH_CARD_THEMES[1];
              return (
                <button
                  key={item.month}
                  type="button"
                  onClick={() =>
                    setErkamMonthFilter((prev) => (prev === item.month ? 'Semua' : item.month))
                  }
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    isSelected ? theme.selectedCard : theme.idleCard
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs font-bold ${isSelected ? 'text-white' : theme.title}`}>
                      {item.label}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded ${
                        isSelected ? theme.badgeSelected : theme.badgeIdle
                      }`}
                    >
                      {item.count} keg
                    </span>
                  </div>
                  <p
                    className={`text-[11px] font-mono tabular-nums mt-1.5 truncate ${
                      isSelected ? theme.subSelected : theme.subIdle
                    }`}
                  >
                    {item.realized > 0 ? `BOS: ${formatRupiah(item.realized)}` : 'Belum realisasi'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* ERKAM Activity Table */}
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              Daftar Kegiatan ERKAM ·{' '}
              {erkamMonthFilter === 'Semua'
                ? `Januari – Desember ${erkamYearFilter}`
                : `${getMonthLabel(erkamMonthFilter)} ${erkamYearFilter}`}
            </h2>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={erkamSearch}
                  onChange={(e) => setErkamSearch(e.target.value)}
                  placeholder="Cari uraian kegiatan, standar SNP..."
                  className="pl-9 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-900 w-64"
                />
              </div>

              <select
                value={erkamMonthFilter === 'Semua' ? 'Semua' : String(erkamMonthFilter)}
                onChange={(e) =>
                  setErkamMonthFilter(e.target.value === 'Semua' ? 'Semua' : Number(e.target.value))
                }
                className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800"
              >
                <option value="Semua">Semua Bulan (Jan–Des)</option>
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-[#FAF9F5] border-b border-[#EAE6DB] text-slate-600 text-xs font-semibold">
                  <th className="px-4 py-3 whitespace-nowrap">Bulan</th>
                  <th className="px-4 py-3 whitespace-nowrap">Komponen / Standar SNP</th>
                  <th className="px-4 py-3 whitespace-nowrap">Uraian Kegiatan</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Realisasi BOS</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {filteredErkamPlans.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Belum ada kegiatan ERKAM untuk periode ini. Klik{' '}
                      <span className="font-semibold text-[#064E3B]">Tambah Kegiatan ERKAM</span> untuk
                      menambahkan rencana kegiatan bulanan Januari – Desember.
                    </td>
                  </tr>
                ) : (
                  filteredErkamPlans.map((plan) => {
                    const realized = realizedByErkamId.get(plan.id) || 0;
                    const statusBadge =
                      realized > 0 ? (
                        <span className="inline-flex px-2 py-0.5 rounded bg-emerald-100 text-[#064E3B] text-[11px] font-semibold">
                          Sudah Realisasi
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-semibold">
                          Belum Realisasi
                        </span>
                      );

                    return (
                      <tr key={plan.id} className="hover:bg-[#F5F3EC]/70">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="font-semibold text-[#064E3B]">
                            {getMonthLabel(plan.month)}
                          </span>
                          <span className="block text-[11px] font-mono text-slate-500">
                            {plan.year}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex px-2.5 py-1 rounded-md bg-[#E4EFE9]/70 text-[#064E3B] text-xs font-semibold">
                            {plan.componentCode || '-'}
                          </span>
                        </td>
                        <td className="px-4 py-3 min-w-[240px]">
                          <p className="font-semibold text-slate-900">{plan.activityName}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs sm:text-sm font-semibold text-amber-700 tabular-nums text-right whitespace-nowrap">
                          {realized > 0 ? formatRupiah(realized) : '-'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{statusBadge}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-right">
                          {confirmDeleteErkamId === plan.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingErkamId === plan.id}
                                onClick={() => void handleDeleteErkam(plan)}
                                className="px-2 py-1 rounded bg-red-600 text-white text-xs cursor-pointer disabled:opacity-50"
                              >
                                {deletingErkamId === plan.id ? '...' : 'Hapus'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteErkamId(null)}
                                className="px-2 py-1 rounded border border-slate-300 bg-white text-xs cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenExpenseFromErkam(plan)}
                                title="Catat sebagai Pengeluaran BOS"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold hover:bg-[#D2E6DC] cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Catat Pengeluaran</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditErkam(plan)}
                                title="Edit kegiatan ERKAM"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteErkamId(plan.id)}
                                title="Hapus kegiatan ERKAM"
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

  // Submenu: Cetak Kwitansi
  if (activeSubmenu === 'cetak_kwitansi') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5 no-print">
          <button
            type="button"
            onClick={() => onChangeSubmenu(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Keuangan Madrasah</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeSubmenu('bos_madrasah')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-medium text-slate-700 hover:bg-[#F5F3EC] transition-colors cursor-pointer"
            >
              <Landmark className="w-4 h-4 text-[#064E3B]" />
              <span>Lihat Buku Kas BOS Madrasah</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSubmenu('bukti_fisik')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-amber-900 hover:bg-amber-50/70 transition-colors cursor-pointer"
            >
              <FileCheck2 className="w-4 h-4" />
              <span>Bukti Fisik</span>
            </button>
          </div>
        </div>

        {/* Executive Banner */}
        <div className="no-print bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#F3D88B]">
              Submenu Keuangan Madrasah · Bukti Pengeluaran BOS
            </p>
            <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
              Cetak Kwitansi / Bukti Pembayaran
            </h1>
            <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
              Ambil data otomatis dari catatan BOS Madrasah atau isi manual, lalu unduh PDF atau cetak langsung sesuai format kuitansi resmi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadReceiptPdf}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] transition-colors cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Unduh PDF (A4)</span>
            </button>
            <button
              type="button"
              onClick={handlePrintReceipt}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-semibold hover:bg-[#104A39] transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 text-[#F3D88B]" />
              <span>Cetak / Print</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Form Editor */}
          <div className="no-print xl:col-span-5 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="px-5 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">
                Data Kuitansi Pembayaran
              </h2>
              <span className="text-[11px] font-medium text-slate-500">
                Terbilang otomatis
              </span>
            </div>

            <div className="p-5 space-y-4">
              {receiptFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    receiptFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {receiptFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{receiptFeedback.text}</span>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-[#E4EFE9]/60 border border-[#B8D5C6] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[#064E3B]">
                    Sinkron Transaksi BOS Madrasah
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleSyncReceiptToBos()}
                    disabled={syncingReceiptToBos}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#064E3B] text-[#FAF8F2] text-[11px] font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3 h-3" />
                    <span>
                      {syncingReceiptToBos
                        ? 'Menyinkronkan...'
                        : selectedBosTxId
                        ? 'Simpan Perubahan ke BOS'
                        : 'Catat ke Buku Kas BOS'}
                    </span>
                  </button>
                </div>
                {bosTransactions.length > 0 && (
                  <select
                    value={selectedBosTxId}
                    onChange={(e) => {
                      const tx = bosTransactions.find((item) => item.id === e.target.value);
                      if (tx) {
                        applyTransactionToReceipt(tx);
                      } else {
                        handleStartStandaloneReceipt();
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#B8D5C6] bg-white text-xs sm:text-sm text-slate-900"
                  >
                    <option value="">-- Buat kwitansi baru (nomor kode &amp; bukti otomatis) --</option>
                    {bosTransactions.map((tx) => (
                      <option key={tx.id} value={tx.id}>
                        {tx.receiptNumber ? `[${tx.receiptNumber}] ` : ''}
                        {tx.title} · Rp {formatReceiptRupiahNumber(tx.amount)} (Realisasi:{' '}
                        {tx.realizationDate || tx.transactionDate})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Nomor Kode (Otomatis)
                    </label>
                    {manualReceiptKode && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualReceiptKode(false);
                          const linkedTx = bosTransactions.find((t) => t.id === selectedBosTxId);
                          const effectiveDate =
                            receiptData.tanggalLunas ||
                            linkedTx?.realizationDate ||
                            linkedTx?.transactionDate ||
                            todayIsoDate();
                          const otherTxs = linkedTx
                            ? bosTransactions.filter((t) => t.id !== linkedTx.id)
                            : bosTransactions;
                          const nextKode =
                            linkedTx?.accountCode?.trim() ||
                            generateNextBosNomorKode(otherTxs, {
                              transactionType: linkedTx?.transactionType || 'Keluar',
                              effectiveDate,
                              extraText: receiptData.untukPembayaran,
                            });
                          updateReceiptField('nomorKode', nextKode);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Sinkron Otomatis</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={receiptData.nomorKode}
                    onChange={(e) => {
                      setManualReceiptKode(true);
                      updateReceiptField('nomorKode', e.target.value);
                    }}
                    placeholder="INV/PENGELUARAN/APBN_BOS_SEMESTER_1/TUNAI/2026/01"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Nomor Bukti (Otomatis)
                    </label>
                    {manualReceiptBukti && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualReceiptBukti(false);
                          const linkedTx = bosTransactions.find((t) => t.id === selectedBosTxId);
                          const otherTxs = linkedTx
                            ? bosTransactions.filter((t) => t.id !== linkedTx.id)
                            : bosTransactions;
                          const nextBukti =
                            linkedTx?.receiptNumber?.trim() ||
                            generateNextBosNomorBukti(
                              otherTxs,
                              extractReceiptYear(receiptData.tanggalLunas)
                            );
                          updateReceiptField('nomorBukti', nextBukti);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Otomatis</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={receiptData.nomorBukti}
                    onChange={(e) => {
                      setManualReceiptBukti(true);
                      updateReceiptField('nomorBukti', e.target.value);
                    }}
                    placeholder="Contoh: 080/BOS/MI.NI/2026"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Lunas Dibayar / Tgl. Realisasi
                  </label>
                  <input
                    type="date"
                    value={receiptData.tanggalLunas}
                    onChange={(e) => updateReceiptField('tanggalLunas', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sudah Terima Dari
                  </label>
                  <input
                    type="text"
                    value={receiptData.sudahTerimaDari}
                    onChange={(e) => updateReceiptField('sudahTerimaDari', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Satuan Pendidikan
                  </label>
                  <input
                    type="text"
                    value={receiptData.namaSatuanPendidikan}
                    onChange={(e) => updateReceiptField('namaSatuanPendidikan', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Desa/Kecamatan
                  </label>
                  <input
                    type="text"
                    value={receiptData.desaKecamatan}
                    onChange={(e) => updateReceiptField('desaKecamatan', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kabupaten
                  </label>
                  <input
                    type="text"
                    value={receiptData.kabupaten}
                    onChange={(e) => updateReceiptField('kabupaten', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Provinsi
                  </label>
                  <input
                    type="text"
                    value={receiptData.provinsi}
                    onChange={(e) => updateReceiptField('provinsi', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah Uang (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={receiptData.jumlahUang ? String(receiptData.jumlahUang) : ''}
                    onChange={(e) => {
                      const num = Number(e.target.value.replace(/[^0-9]/g, '')) || 0;
                      updateReceiptField('jumlahUang', num);
                    }}
                    placeholder="50000"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                  />
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Terbilang
                    </label>
                    {manualTerbilang && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualTerbilang(false);
                          updateReceiptField('terbilang', terbilangRupiah(receiptData.jumlahUang));
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Hitung Otomatis</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={receiptData.terbilang}
                    onChange={(e) => {
                      setManualTerbilang(true);
                      updateReceiptField('terbilang', e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm italic font-medium text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Untuk Pembayaran
                  </label>
                  <input
                    type="text"
                    value={receiptData.untukPembayaran}
                    onChange={(e) => updateReceiptField('untukPembayaran', e.target.value)}
                    placeholder="Contoh: Transport Kepala Madrasah Bulan Juni 2026"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Sumber Dana
                    </label>
                    {manualSumberDana && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualSumberDana(false);
                          updateReceiptField(
                            'sumberDana',
                            detectBosSumberDana({
                              nomorKode: receiptData.nomorKode,
                              tanggalLunas: receiptData.tanggalLunas,
                            })
                          );
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Deteksi Otomatis</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={receiptData.sumberDana}
                    onChange={(e) => {
                      setManualSumberDana(true);
                      updateReceiptField('sumberDana', e.target.value);
                    }}
                    placeholder="Bantuan BOS Madrasah Tahap 1 Tahun 2026"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      Otomatis mengikuti kode (Semester 1/2) atau tanggal lunas (Jan–Jun = Tahap 1, Jul–Des = Tahap 2).
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      {([1, 2] as const).map((stage) => {
                        const isActiveStage = new RegExp(`Tahap\\s*${stage}\\b`, 'i').test(
                          receiptData.sumberDana
                        );
                        return (
                          <button
                            key={stage}
                            type="button"
                            onClick={() => {
                              setManualSumberDana(true);
                              const nextSumber = buildBosSumberDanaForStage(
                                stage,
                                receiptData.tanggalLunas,
                                receiptData.nomorKode
                              );
                              setReceiptTouched(true);
                              setReceiptData((prev) => {
                                const nextKode = !manualReceiptKode
                                  ? prev.nomorKode.replace(
                                      /APBN_BOS_SEMESTER_[12]/i,
                                      `APBN_BOS_SEMESTER_${stage}`
                                    )
                                  : prev.nomorKode;
                                const next: ReceiptFormData = {
                                  ...prev,
                                  nomorKode: nextKode,
                                  sumberDana: nextSumber,
                                };
                                saveReceiptInstitutionalDefaults(next);
                                return next;
                              });
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                              isActiveStage
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            Tahap {stage}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Penerima Uang
                  </label>
                  <input
                    type="text"
                    value={receiptData.penerimaUang}
                    onChange={(e) => updateReceiptField('penerimaUang', e.target.value)}
                    placeholder="Nama penerima uang"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kepala Madrasah
                  </label>
                  <input
                    type="text"
                    value={receiptData.namaKepala}
                    onChange={(e) => updateReceiptField('namaKepala', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bendahara
                  </label>
                  <input
                    type="text"
                    value={receiptData.namaBendahara}
                    onChange={(e) => updateReceiptField('namaBendahara', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Live Receipt Sheet Preview matching attached PDF */}
          <div className="xl:col-span-7 bg-[#E7E5DC] border border-[#D4CFC2] rounded-xl p-4 sm:p-8 overflow-x-auto">
            <div className="print-receipt-sheet bg-white border border-slate-950 text-slate-950 mx-auto w-full max-w-[170mm] p-6 sm:p-8 shadow-md font-sans text-[12px] sm:text-[13px] leading-snug">
              {/* Centered Title */}
              <h2 className="text-center text-sm sm:text-[15px] font-bold tracking-wide text-slate-950 mb-5">
                KUITANSI/BUKTI PEMBAYARAN
              </h2>

              {/* Top-Right Metadata: Nomor Kode (maks. 2 baris) & Nomor Bukti */}
              <div className="flex justify-end mb-6">
                <table className="w-full sm:w-[66%] border-collapse text-[12px] sm:text-[12.5px]">
                  <tbody>
                    <tr className="align-top">
                      <td className="w-[82px] whitespace-nowrap py-0.5">Nomor Kode</td>
                      <td className="w-3 text-center py-0.5">:</td>
                      <td
                        className={`py-0.5 leading-snug ${
                          (receiptData.nomorKode || '').length > 42
                            ? 'text-[10.5px] sm:text-[11px]'
                            : ''
                        }`}
                      >
                        {formatNomorKodeTwoLines(receiptData.nomorKode).map((line, idx) => (
                          <span key={idx} className="block break-words">
                            {line}
                          </span>
                        ))}
                      </td>
                    </tr>
                    <tr className="align-top">
                      <td className="w-[82px] whitespace-nowrap py-0.5">Nomor Bukti</td>
                      <td className="w-3 text-center py-0.5">:</td>
                      <td className="py-0.5">{receiptData.nomorBukti || '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Detail Table */}
              <table className="w-full border-collapse text-[12px] sm:text-[13px] mb-8">
                <tbody>
                  <tr className="align-top">
                    <td className="w-[155px] sm:w-[168px] whitespace-nowrap py-0.5">
                      Sudah terima dari
                    </td>
                    <td className="w-4 text-center py-0.5">:</td>
                    <td className="py-0.5">{receiptData.sudahTerimaDari || '-'}</td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Nama Satuan Pendidikan</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5">{receiptData.namaSatuanPendidikan || '-'}</td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Desa/Kecamatan</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5">{receiptData.desaKecamatan || '-'}</td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Kabupaten</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5">{receiptData.kabupaten || '-'}</td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Provinsi</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5">{receiptData.provinsi || '-'}</td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Jumlah uang</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5 font-bold">
                      Rp. {formatReceiptRupiahNumber(receiptData.jumlahUang)}
                    </td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Terbilang</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5 font-bold italic">
                      {receiptData.terbilang || terbilangRupiah(receiptData.jumlahUang)}
                    </td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5 pb-4">Untuk pembayaran</td>
                    <td className="text-center py-0.5 pb-4">:</td>
                    <td className="py-0.5 pb-4">{receiptData.untukPembayaran || '-'}</td>
                  </tr>
                  <tr className="align-top">
                    <td className="whitespace-nowrap py-0.5">Sumber Dana</td>
                    <td className="text-center py-0.5">:</td>
                    <td className="py-0.5">{receiptData.sumberDana || '-'}</td>
                  </tr>
                </tbody>
              </table>

              {/* Right-aligned Penerima Uang Block */}
              <div className="flex justify-end mb-8">
                <div className="w-[50%] sm:w-[46%] pr-2">
                  <p>Penerima Uang</p>
                  <div className="h-14" />
                  <p className="font-bold underline underline-offset-2">
                    {receiptData.penerimaUang || '-'}
                  </p>
                </div>
              </div>

              {/* Bottom Signatures: Kepala (left) and Lunas + Bendahara (right) */}
              <div className="flex justify-between items-end gap-4 pt-2">
                <div className="w-[46%] pl-4 sm:pl-8">
                  <p className="invisible select-none">Lunas</p>
                  <p>Kepala</p>
                  <p>{receiptData.namaSatuanPendidikan || '-'}</p>
                  <div className="h-14" />
                  <p className="font-bold underline underline-offset-2">
                    {receiptData.namaKepala || '-'}
                  </p>
                </div>

                <div className="w-[50%] sm:w-[46%] pr-2">
                  <p>Lunas dibayar tanggal, {formatReceiptIndoDate(receiptData.tanggalLunas)}</p>
                  <p>Bendahara</p>
                  <p>{receiptData.namaSatuanPendidikan || '-'}</p>
                  <div className="h-14" />
                  <p className="font-bold">{receiptData.namaBendahara || '-'}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Submenu: Bukti Fisik (Daftar Penerima Honor & Tanda Terima)
  if (activeSubmenu === 'bukti_fisik') {
    return (
      <PhysicalProofView
        proofs={physicalProofs}
        customProofTypes={physicalProofTypes}
        bosTransactions={bosTransactions}
        teachers={teachers}
        publicProfiles={publicProfiles}
        madrasahIdentity={madrasahIdentity}
        onBack={() => onChangeSubmenu(null)}
        onOpenBos={() => onChangeSubmenu('bos_madrasah')}
        onOpenErkam={() => onChangeSubmenu('erkam')}
        onOpenKwitansi={() => onChangeSubmenu('cetak_kwitansi')}
        onCreateBosExpenseFromProof={handleCreateBosExpenseFromProof}
      />
    );
  }

  // Submenu: BOS Madrasah
  return (
    <div className="space-y-6">
      {/* Back navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => onChangeSubmenu(null)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Keuangan Madrasah</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeSubmenu('erkam')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <ClipboardList className="w-4 h-4" />
            <span>Kelola Rencana ERKAM</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubmenu('cetak_kwitansi')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-[#064E3B] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Kwitansi</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSubmenu('bukti_fisik')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#DDD9CE] bg-[#FCFBF8] text-xs sm:text-sm font-semibold text-amber-900 hover:bg-amber-50/70 transition-colors cursor-pointer"
          >
            <FileCheck2 className="w-4 h-4" />
            <span>Bukti Fisik</span>
          </button>
        </div>
      </div>

      {/* Executive Banner */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F3D88B]">
            Submenu Keuangan Madrasah · Bantuan Operasional Sekolah
          </p>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
            BOS Madrasah
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Kelola penerimaan dana BOS dan realisasi belanja operasional lengkap dengan tanggal transaksi, tanggal realisasi, nomor kode, nomor bukti, cetak kwitansi, serta laporan Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {filteredTransactions.length > 0 && (
            <button
              type="button"
              onClick={handleExportCurrent}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-medium hover:bg-[#104A39] transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor Excel (.xlsx)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleOpenAdd('Masuk')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-semibold hover:bg-[#104A39] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#F3D88B]" />
            <span>Penerimaan BOS</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenAdd('Keluar')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Pengeluaran BOS</span>
          </button>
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

      {/* Harmonized KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Total Penerimaan BOS</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 text-[#064E3B] flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-[#064E3B] tabular-nums mt-2">
            {formatRupiah(viewStats.masuk)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Akumulasi dana BOS masuk</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Total Realisasi Belanja</span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-amber-700 tabular-nums mt-2">
            {formatRupiah(viewStats.keluar)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Akumulasi belanja BOS</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Sisa Saldo BOS</span>
            <span
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                viewStats.saldo < 0
                  ? 'bg-rose-50 border-rose-200/70 text-rose-700'
                  : 'bg-sky-50 border-sky-200/70 text-sky-700'
              }`}
            >
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p
            className={`font-mono text-xl sm:text-2xl font-bold tabular-nums mt-2 ${
              viewStats.saldo < 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {formatRupiah(viewStats.saldo)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Penerimaan dikurangi belanja</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">Serapan &amp; Transaksi</span>
            <span className="w-8 h-8 rounded-lg bg-violet-50 border border-violet-200/70 text-violet-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-2">
            {viewStats.serapanPct}%
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {viewStats.count} riwayat transaksi
          </p>
        </div>
      </div>

      {/* Add / Edit BOS Transaction Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#FCFBF8] border border-[#D8D3C6] rounded-xl overflow-hidden"
        >
          <div className="px-6 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                {editingTx
                  ? 'Perbarui Catatan BOS Madrasah'
                  : transactionType === 'Keluar'
                  ? 'Catat Pengeluaran / Realisasi BOS Madrasah'
                  : 'Catat Penerimaan Dana BOS Madrasah'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Data transaksi BOS tersimpan langsung di basis data Keuangan Madrasah.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-[#FCFBF8] text-slate-700 text-xs font-medium hover:bg-[#EAE7DC] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>

          <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jenis Transaksi BOS <span className="text-red-600">*</span>
              </label>
              <select
                value={transactionType}
                onChange={(e) => {
                  const nextType = e.target.value as FinanceTransactionType;
                  setTransactionType(nextType);
                  if (nextType === 'Masuk') {
                    setErkamPlanIdInput('');
                  } else {
                    if (!realizationDate) {
                      setRealizationDate(transactionDate || todayIsoDate());
                    }
                    if (!realizationTime) {
                      setRealizationTime(currentIsoTime());
                    }
                  }
                  if (!editingTx) {
                    setPartyInput(nextType === 'Masuk' ? 'Kementerian Agama / RKAM BOS' : '');
                    setTitleInput(
                      nextType === 'Masuk'
                        ? 'Pencairan Dana BOS Tahap I'
                        : 'Belanja ATK & Operasional Madrasah'
                    );
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="Masuk">Penerimaan Dana BOS (Masuk)</option>
                <option value="Keluar">Pengeluaran / Realisasi BOS (Keluar)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Transaksi <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>

            {transactionType === 'Keluar' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tanggal Realisasi <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={realizationDate}
                    onChange={(e) => setRealizationDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Jam Realisasi
                  </label>
                  <input
                    type="time"
                    value={realizationTime}
                    onChange={(e) => setRealizationTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nominal (Rp) <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={amountInput}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                    setAmountInput(digitsOnly);
                  }}
                  placeholder="Contoh: 15000000"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Nomor Kode <span className="text-[11px] font-normal text-[#064E3B]">(Otomatis)</span>
                </label>
                {manualAccountCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualAccountCode(false);
                      const effectiveDate =
                        transactionType === 'Keluar'
                          ? realizationDate || transactionDate || todayIsoDate()
                          : transactionDate || todayIsoDate();
                      const otherTxs = editingTx
                        ? bosTransactions.filter((item) => item.id !== editingTx.id)
                        : bosTransactions;
                      setAccountCodeInput(
                        generateNextBosNomorKode(otherTxs, {
                          transactionType,
                          effectiveDate,
                          extraText: `${titleInput} ${partyInput}`,
                        })
                      );
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Otomatis</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                maxLength={LIMITS.FINANCE_CODE_MAX}
                value={accountCodeInput}
                onChange={(e) => {
                  setManualAccountCode(true);
                  setAccountCodeInput(e.target.value);
                }}
                placeholder="INV/PENGELUARAN/APBN_BOS_SEMESTER_1/TUNAI/2026/01"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm text-slate-900"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Nomor Bukti <span className="text-[11px] font-normal text-[#064E3B]">(Otomatis)</span>
                </label>
                {manualReceiptNumber && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualReceiptNumber(false);
                      const effectiveDate =
                        transactionType === 'Keluar'
                          ? realizationDate || transactionDate || todayIsoDate()
                          : transactionDate || todayIsoDate();
                      const otherTxs = editingTx
                        ? bosTransactions.filter((item) => item.id !== editingTx.id)
                        : bosTransactions;
                      setReceiptNumberInput(
                        generateNextBosNomorBukti(otherTxs, extractReceiptYear(effectiveDate))
                      );
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Otomatis</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                maxLength={LIMITS.FINANCE_RECEIPT_MAX}
                value={receiptNumberInput}
                onChange={(e) => {
                  setManualReceiptNumber(true);
                  setReceiptNumberInput(e.target.value);
                }}
                placeholder="Contoh: 080/BOS/MI.NI/2026"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
              />
            </div>

            {transactionType === 'Keluar' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nominal (Rp) <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={amountInput}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                    setAmountInput(digitsOnly);
                  }}
                  placeholder="Contoh: 50000"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {transactionType === 'Masuk' ? 'Sumber Dana / Tahap' : 'Penerima Uang / Toko / Vendor'}
              </label>
              <input
                type="text"
                maxLength={LIMITS.DISPLAY_NAME_MAX}
                value={partyInput}
                onChange={(e) => setPartyInput(e.target.value)}
                placeholder={
                  transactionType === 'Masuk'
                    ? 'Contoh: Kemenag / Penyaluran Tahap 1'
                    : 'Contoh: Hanik Mufariyah / Toko Buku'
                }
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              />
            </div>

            {transactionType === 'Keluar' && (
              <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-[#E4EFE9]/55 border border-[#B8D5C6] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#064E3B]">
                      Opsi Pengeluaran dari ERKAM ({getMonthLabel(activeExpensePeriod.month)}{' '}
                      {activeExpensePeriod.year})
                    </label>
                    <p className="text-[11px] text-slate-600">
                      Pilih kegiatan dari ERKAM agar Standar SNP dan uraian pengeluaran terisi otomatis.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setErkamYearFilter(activeExpensePeriod.year);
                      onChangeSubmenu('erkam');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#B8D5C6] bg-white text-[11px] font-semibold text-[#064E3B] hover:bg-[#F5F3EC] cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>Atur ERKAM</span>
                  </button>
                </div>

                <select
                  value={erkamPlanIdInput}
                  onChange={(e) => handleSelectErkamForExpense(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#B8D5C6] bg-white text-xs sm:text-sm text-slate-900"
                >
                  <option value="">-- Input Manual / Belum Ada di ERKAM --</option>
                  {erkamOptionsForActiveYear.matchingMonth.length > 0 && (
                    <optgroup
                      label={`Bulan ${getMonthLabel(activeExpensePeriod.month)} ${activeExpensePeriod.year}`}
                    >
                      {erkamOptionsForActiveYear.matchingMonth.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.componentCode ? `${plan.componentCode} — ` : ''}
                          {plan.activityName}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {erkamOptionsForActiveYear.otherMonths.length > 0 && (
                    <optgroup label={`Bulan Lainnya (${activeExpensePeriod.year})`}>
                      {erkamOptionsForActiveYear.otherMonths.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          [{getMonthLabel(plan.month)}] {plan.componentCode ? `${plan.componentCode} — ` : ''}
                          {plan.activityName}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {erkamOptionsForActiveYear.otherYears.length > 0 && (
                    <optgroup label="Tahun Anggaran Lainnya">
                      {erkamOptionsForActiveYear.otherYears.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          [{getMonthLabel(plan.month)} {plan.year}] {plan.componentCode ? `${plan.componentCode} — ` : ''}
                          {plan.activityName}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                {erkamOptionsForActiveYear.matchingMonth.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {erkamOptionsForActiveYear.matchingMonth.map((plan) => {
                      const active = erkamPlanIdInput === plan.id;
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => handleSelectErkamForExpense(plan.id)}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                              : 'bg-white text-[#064E3B] border-[#B8D5C6] hover:bg-[#D7E9DF]'
                          }`}
                        >
                          {plan.componentCode ? `${plan.componentCode} · ` : ''}
                          {plan.activityName}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-600">
                    Belum ada kegiatan ERKAM untuk bulan {getMonthLabel(activeExpensePeriod.month)}{' '}
                    {activeExpensePeriod.year}. Klik <span className="font-semibold text-[#064E3B]">Atur ERKAM</span> jika ingin menambahkan rencana bulanan.
                  </p>
                )}

                {selectedErkamPlan && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#062C21] pt-1 border-t border-[#C4DDD0]">
                    <span>
                      Kegiatan ERKAM:{' '}
                      <strong>
                        {getMonthLabel(selectedErkamPlan.month)} {selectedErkamPlan.year}
                      </strong>
                    </span>
                    <span>
                      Standar SNP:{' '}
                      <strong>{selectedErkamPlan.componentCode || '-'}</strong>
                    </span>
                    <span>
                      Total Realisasi BOS Tercatat:{' '}
                      <strong className="font-mono">
                        {formatRupiah(realizedByErkamId.get(selectedErkamPlan.id) || 0)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Komponen / Uraian Transaksi BOS <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={LIMITS.FINANCE_TITLE_MAX}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Contoh: Transport Kepala Madrasah Bulan Juni 2026"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {(transactionType === 'Masuk'
                  ? BOS_PRESET_TITLES_MASUK
                  : BOS_PRESET_TITLES_KELUAR
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTitleInput(preset)}
                    className="px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-[#FAF8F2] text-[11px] font-medium text-[#4A5550] hover:bg-[#EAE6DB] cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan RKAM Tambahan (Opsional)
              </label>
              <input
                type="text"
                maxLength={LIMITS.FINANCE_NOTES_MAX}
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder="Keterangan tambahan atau detail nota belanja"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="px-6 py-4 border-t border-[#EAE6DB] bg-[#F5F3EC] flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-medium hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : editingTx ? 'Perbarui Catatan BOS' : 'Simpan Catatan BOS'}
            </button>
          </div>
        </form>
      )}

      {/* Main BOS Transaction Ledger Table */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">
            Buku Kas Umum · BOS Madrasah
          </h2>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari uraian, kode, bukti, penerima..."
                className="pl-9 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-900 w-64"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'Semua' | FinanceTransactionType)}
              className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800"
            >
              <option value="Semua">Semua Jenis</option>
              <option value="Masuk">Penerimaan BOS</option>
              <option value="Keluar">Belanja BOS</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-[#FAF9F5] border-b border-[#EAE6DB] text-slate-600 text-xs font-semibold">
                <th className="px-4 py-3 whitespace-nowrap">Tgl. Transaksi</th>
                <th className="px-4 py-3 whitespace-nowrap">Tgl. Realisasi</th>
                <th className="px-4 py-3 whitespace-nowrap">Nomor Kode</th>
                <th className="px-4 py-3 whitespace-nowrap">Nomor Bukti</th>
                <th className="px-4 py-3 whitespace-nowrap">Jenis</th>
                <th className="px-4 py-3 whitespace-nowrap">Sumber / Penerima</th>
                <th className="px-4 py-3 whitespace-nowrap">Uraian Transaksi BOS</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">Nominal</th>
                <th className="px-4 py-3 whitespace-nowrap">Catatan</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2]">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    Belum ada transaksi BOS Madrasah tercatat. Klik{' '}
                    <span className="font-semibold text-[#064E3B]">Penerimaan BOS</span> atau{' '}
                    <span className="font-semibold text-[#064E3B]">Pengeluaran BOS</span> untuk menambah data pertama.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F5F3EC]/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {tx.transactionDate}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      <div>{tx.realizationDate || '-'}</div>
                      {tx.realizationTime && (
                        <div className="text-[11px] text-slate-500">Jam {tx.realizationTime}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {tx.accountCode || '-'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {tx.receiptNumber || '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          tx.transactionType === 'Masuk' ? 'text-[#064E3B]' : 'text-amber-700'
                        }`}
                      >
                        {tx.transactionType === 'Masuk' ? 'Penerimaan BOS' : 'Belanja BOS'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                      {tx.studentName || '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-800 min-w-[200px]">
                      <p>{tx.title}</p>
                      {tx.erkamPlanId && erkamPlanById.get(tx.erkamPlanId) && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#064E3B] bg-[#E4EFE9] px-1.5 py-0.5 rounded mt-0.5">
                          ERKAM · {getMonthLabel(erkamPlanById.get(tx.erkamPlanId)!.month)}{' '}
                          {erkamPlanById.get(tx.erkamPlanId)!.year}
                        </span>
                      )}
                    </td>
                    <td
                      className={`px-4 py-3 font-mono text-xs sm:text-sm font-bold tabular-nums text-right whitespace-nowrap ${
                        tx.transactionType === 'Masuk' ? 'text-[#064E3B]' : 'text-amber-700'
                      }`}
                    >
                      {tx.transactionType === 'Masuk' ? '+' : '-'} {formatRupiah(tx.amount)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-[200px] truncate" title={tx.notes}>
                      {tx.notes || '-'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      {confirmDeleteId === tx.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === tx.id}
                            onClick={() => void handleDelete(tx)}
                            className="px-2 py-1 rounded bg-red-600 text-white text-xs cursor-pointer disabled:opacity-50"
                          >
                            {deletingId === tx.id ? '...' : 'Hapus'}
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
                            onClick={() => handleOpenReceiptForTx(tx)}
                            title="Cetak Kwitansi"
                            className="p-1.5 rounded-lg text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(tx)}
                            title="Edit catatan BOS"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(tx.id)}
                            title="Hapus catatan BOS"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
