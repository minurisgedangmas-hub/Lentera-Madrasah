import {
  BuiltinPhysicalProofType,
  PhysicalProofTypeColorKey,
  PhysicalProofTypeRecord,
} from '../types/school';

export interface PhysicalProofTypeTemplate {
  type: string;
  label: string;
  shortLabel: string;
  defaultTitle: string;
  defaultRole: string;
  defaultActivity: string;
  defaultUnit: string;
  colorKey: PhysicalProofTypeColorKey;
  badgeClass: string;
  isCustom: boolean;
  isHidden: boolean;
  hasOverride: boolean;
  orderNo: number;
}

export const PROOF_TYPE_COLOR_OPTIONS: Array<{
  key: PhysicalProofTypeColorKey;
  label: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    key: 'emerald',
    label: 'Hijau Zamrud',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
    dotClass: 'bg-emerald-500',
  },
  {
    key: 'sky',
    label: 'Biru Langit',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
    dotClass: 'bg-sky-500',
  },
  {
    key: 'indigo',
    label: 'Biru Nila',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100',
    dotClass: 'bg-indigo-500',
  },
  {
    key: 'teal',
    label: 'Toska',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100',
    dotClass: 'bg-teal-500',
  },
  {
    key: 'amber',
    label: 'Emas Amber',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
    dotClass: 'bg-amber-500',
  },
  {
    key: 'violet',
    label: 'Ungu Violet',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100',
    dotClass: 'bg-violet-500',
  },
  {
    key: 'orange',
    label: 'Oranye',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100',
    dotClass: 'bg-orange-500',
  },
  {
    key: 'cyan',
    label: 'Sian',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200 hover:bg-cyan-100',
    dotClass: 'bg-cyan-500',
  },
  {
    key: 'rose',
    label: 'Merah Mawar',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100',
    dotClass: 'bg-rose-500',
  },
];

export function getProofColorBadgeClass(colorKey: PhysicalProofTypeColorKey): string {
  return (
    PROOF_TYPE_COLOR_OPTIONS.find((c) => c.key === colorKey)?.badgeClass ||
    PROOF_TYPE_COLOR_OPTIONS[0].badgeClass
  );
}

export const BUILTIN_PROOF_TYPE_TEMPLATES: Array<{
  type: BuiltinPhysicalProofType;
  label: string;
  shortLabel: string;
  defaultTitle: string;
  defaultRole: string;
  defaultActivity: string;
  defaultUnit: string;
  colorKey: PhysicalProofTypeColorKey;
  orderNo: number;
}> = [
  {
    type: 'honor_guru',
    label: 'Honorarium Guru',
    shortLabel: 'Honor Guru',
    defaultTitle: 'Daftar Penerima Honorarium Guru',
    defaultRole: 'Guru Madrasah',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    colorKey: 'emerald',
    orderNo: 10,
  },
  {
    type: 'honor_bendahara',
    label: 'Honorarium Bendahara',
    shortLabel: 'Honor Bendahara',
    defaultTitle: 'Daftar Penerima Honorarium Bendahara BOS',
    defaultRole: 'Bendahara Madrasah',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    colorKey: 'sky',
    orderNo: 20,
  },
  {
    type: 'honor_operator',
    label: 'Honorarium Operator Madrasah',
    shortLabel: 'Honor Operator',
    defaultTitle: 'Daftar Penerima Honorarium Operator Madrasah',
    defaultRole: 'Operator Madrasah',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    colorKey: 'indigo',
    orderNo: 30,
  },
  {
    type: 'honor_kebersihan',
    label: 'Honorarium Petugas Kebersihan',
    shortLabel: 'Petugas Kebersihan',
    defaultTitle: 'Daftar Penerima Honorarium Petugas Kebersihan',
    defaultRole: 'Petugas Kebersihan',
    defaultActivity: 'Honor Guru dan Pegawai',
    defaultUnit: 'Bulan',
    colorKey: 'teal',
    orderNo: 40,
  },
  {
    type: 'honor_ekstra',
    label: 'Honorarium Pembina Ekstrakurikuler',
    shortLabel: 'Pembina Ekstra',
    defaultTitle: 'Daftar Penerima Honorarium Pembina Ekstrakurikuler',
    defaultRole: 'Pembina Ekstrakurikuler',
    defaultActivity: 'Kegiatan Pramuka / Ekstrakurikuler',
    defaultUnit: 'Pertemuan',
    colorKey: 'amber',
    orderNo: 50,
  },
  {
    type: 'honor_panitia',
    label: 'Honorarium Panitia / Proktor / Pengawas',
    shortLabel: 'Panitia / ANBK / Ujian',
    defaultTitle: 'Daftar Penerima Honorarium Panitia / Proktor / Pengawas',
    defaultRole: 'Panitia Kegiatan',
    defaultActivity: 'Kegiatan ANBK / Ujian Madrasah',
    defaultUnit: 'Kegiatan',
    colorKey: 'violet',
    orderNo: 60,
  },
  {
    type: 'honor_ppdb',
    label: 'Honorarium Panitia PPDB',
    shortLabel: 'Panitia PPDB',
    defaultTitle: 'Daftar Penerima Honorarium Panitia PPDB',
    defaultRole: 'Panitia PPDB',
    defaultActivity: 'Penerimaan Peserta Didik Baru (PPDB)',
    defaultUnit: 'Kegiatan',
    colorKey: 'emerald',
    orderNo: 70,
  },
  {
    type: 'honor_ujian',
    label: 'Honorarium Panitia & Pengawas Ujian',
    shortLabel: 'Panitia Ujian / Asesmen',
    defaultTitle: 'Daftar Penerima Honorarium Panitia & Pengawas Ujian',
    defaultRole: 'Pengawas / Panitia Ujian',
    defaultActivity: 'Penyelenggaraan Ujian / Asesmen Madrasah',
    defaultUnit: 'Hari',
    colorKey: 'sky',
    orderNo: 80,
  },
  {
    type: 'transport_kegiatan',
    label: 'Transport Kegiatan',
    shortLabel: 'Transport Kegiatan',
    defaultTitle: 'Daftar Penerima Transport Kegiatan',
    defaultRole: 'Peserta / Utusan Madrasah',
    defaultActivity: 'Kegiatan KKM/KKG/MGMP',
    defaultUnit: 'Hari',
    colorKey: 'orange',
    orderNo: 90,
  },
  {
    type: 'konsumsi_kegiatan',
    label: 'Konsumsi Kegiatan',
    shortLabel: 'Konsumsi Kegiatan',
    defaultTitle: 'Daftar Penerima / Pengeluaran Konsumsi Kegiatan',
    defaultRole: 'Panitia / Peserta Kegiatan',
    defaultActivity: 'Konsumsi Rapat / Kegiatan Madrasah',
    defaultUnit: 'Paket',
    colorKey: 'cyan',
    orderNo: 100,
  },
  {
    type: 'bukti_lainnya',
    label: 'Bukti Fisik Lainnya',
    shortLabel: 'Bukti Fisik Lainnya',
    defaultTitle: 'Daftar Tanda Terima Pembayaran',
    defaultRole: 'Penerima',
    defaultActivity: 'Operasional Madrasah',
    defaultUnit: 'Kegiatan',
    colorKey: 'rose',
    orderNo: 110,
  },
];

export const BUILTIN_PROOF_TYPE_KEYS = new Set<string>(
  BUILTIN_PROOF_TYPE_TEMPLATES.map((t) => t.type)
);

export function mergeProofTemplates(
  customRecords: PhysicalProofTypeRecord[] = []
): PhysicalProofTypeTemplate[] {
  const byId = new Map<string, PhysicalProofTypeRecord>();
  for (const rec of customRecords) {
    if (rec?.id) byId.set(rec.id, rec);
  }

  const merged: PhysicalProofTypeTemplate[] = BUILTIN_PROOF_TYPE_TEMPLATES.map((base) => {
    const override = byId.get(base.type);
    if (!override) {
      return {
        type: base.type,
        label: base.label,
        shortLabel: base.shortLabel,
        defaultTitle: base.defaultTitle,
        defaultRole: base.defaultRole,
        defaultActivity: base.defaultActivity,
        defaultUnit: base.defaultUnit,
        colorKey: base.colorKey,
        badgeClass: getProofColorBadgeClass(base.colorKey),
        isCustom: false,
        isHidden: false,
        hasOverride: false,
        orderNo: base.orderNo,
      };
    }
    const colorKey = override.colorKey || base.colorKey;
    return {
      type: base.type,
      label: override.label || base.label,
      shortLabel: override.shortLabel || base.shortLabel,
      defaultTitle: override.defaultTitle || base.defaultTitle,
      defaultRole: override.defaultRole ?? base.defaultRole,
      defaultActivity: override.defaultActivity ?? base.defaultActivity,
      defaultUnit: override.defaultUnit || base.defaultUnit,
      colorKey,
      badgeClass: getProofColorBadgeClass(colorKey),
      isCustom: false,
      isHidden: Boolean(override.isHidden),
      hasOverride: true,
      orderNo: Number.isFinite(override.orderNo) ? override.orderNo : base.orderNo,
    };
  });

  for (const rec of customRecords) {
    if (!rec?.id || BUILTIN_PROOF_TYPE_KEYS.has(rec.id)) continue;
    const colorKey = rec.colorKey || 'emerald';
    merged.push({
      type: rec.id,
      label: rec.label,
      shortLabel: rec.shortLabel || rec.label,
      defaultTitle: rec.defaultTitle || `Daftar ${rec.label}`,
      defaultRole: rec.defaultRole || 'Penerima',
      defaultActivity: rec.defaultActivity || rec.label,
      defaultUnit: rec.defaultUnit || 'Kegiatan',
      colorKey,
      badgeClass: getProofColorBadgeClass(colorKey),
      isCustom: true,
      isHidden: Boolean(rec.isHidden),
      hasOverride: true,
      orderNo: Number.isFinite(rec.orderNo) ? rec.orderNo : 200,
    });
  }

  return merged.sort((a, b) => a.orderNo - b.orderNo || a.label.localeCompare(b.label, 'id-ID'));
}

export function resolveProofTypeLabel(
  proofType: string,
  templates?: PhysicalProofTypeTemplate[],
  snapshotLabel?: string
): string {
  const fromTpl = templates?.find((t) => t.type === proofType)?.label;
  if (fromTpl) return fromTpl;
  if (snapshotLabel && snapshotLabel.trim()) return snapshotLabel.trim();
  const fromBuiltin = BUILTIN_PROOF_TYPE_TEMPLATES.find((t) => t.type === proofType)?.label;
  if (fromBuiltin) return fromBuiltin;
  return proofType ? proofType.replace(/_/g, ' ') : 'Bukti Fisik BOS';
}

export function buildProofTypeLabelMap(
  templates: PhysicalProofTypeTemplate[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const tpl of templates) {
    map[tpl.type] = tpl.label;
  }
  return map;
}
