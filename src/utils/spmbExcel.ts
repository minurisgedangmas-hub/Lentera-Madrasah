import * as XLSX from 'xlsx';
import { clampString, formatIndonesianDate, LIMITS, maskKeepFirstThreeDigits } from '../lib/validation';
import { SpmbRegistrantRecord } from '../types/school';

export const SPMB_EXCEL_HEADERS = [
  'No.',
  'Nama',
  'Tempat Lahir',
  'Tanggal Lahir',
  'NIK',
  'NISN',
  'Nama Ayah',
  'Nama Ibu',
  'Alamat',
  'Asal TK/RA/PAUD',
] as const;

function sanitizeExcelCell(val: string): string {
  const trimmed = val.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export function exportSpmbToExcel(input: {
  registrants: SpmbRegistrantRecord[];
  madrasahName?: string;
  masked?: boolean;
}) {
  const wb = XLSX.utils.book_new();
  const headers = [...SPMB_EXCEL_HEADERS];

  const rows: Array<Array<string | number>> = [
    headers,
    ...input.registrants.map((item, idx) => [
      idx + 1,
      sanitizeExcelCell(item.fullName || '-'),
      sanitizeExcelCell(item.birthPlace || '-'),
      sanitizeExcelCell(
        input.masked
          ? maskKeepFirstThreeDigits(item.birthDate, true)
          : formatIndonesianDate(item.birthDate)
      ),
      sanitizeExcelCell(input.masked ? maskKeepFirstThreeDigits(item.nik) : item.nik || '-'),
      sanitizeExcelCell(input.masked ? maskKeepFirstThreeDigits(item.nisn) : item.nisn || '-'),
      sanitizeExcelCell(item.fatherName || '-'),
      sanitizeExcelCell(item.motherName || '-'),
      sanitizeExcelCell(item.address || '-'),
      sanitizeExcelCell(item.previousSchool || '-'),
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 24 },
    { wch: 24 },
    { wch: 36 },
    { wch: 26 },
  ];

  // Ensure NIK and NISN cells stay text so Excel never turns 16 digits into scientific notation
  for (let r = 2; r <= rows.length; r++) {
    for (const col of ['E', 'F']) {
      const addr = `${col}${r}`;
      if (ws[addr]) {
        ws[addr].t = 's';
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, ws, 'Laporan Pendaftar SPMB');
  const slug = (input.madrasahName || 'Madrasah_MI')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28);
  const modeTag = input.masked ? 'Publik_Tersamar' : 'Admin_Lengkap';
  XLSX.writeFile(wb, `Laporan_SPMB_${modeTag}_${slug || 'MI'}.xlsx`);
}

export function downloadSpmbExcelTemplate(): void {
  const wb = XLSX.utils.book_new();
  const rows: Array<Array<string | number>> = [
    [...SPMB_EXCEL_HEADERS],
    [
      1,
      'Ahmad Zaki Pratama',
      'Lumajang',
      '2019-05-14',
      '3508121405190001',
      '0194827101',
      'Budi Santoso',
      'Siti Aminah',
      'Dusun Krajan RT 02 RW 01, Gedangmas',
      'TK Muslimat NU 01',
    ],
    [
      2,
      'Nayla Azzahra',
      'Jember',
      '2019-08-21',
      '3509116108190002',
      '0194827102',
      'Hendra Wijaya',
      'Dewi Lestari',
      'Jl. KH. Hasyim Asyari No. 15, Gedangmas',
      'RA Perwanida Gedangmas',
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 24 },
    { wch: 24 },
    { wch: 36 },
    { wch: 26 },
  ];
  for (const addr of ['E2', 'F2', 'E3', 'F3']) {
    if (ws[addr]) ws[addr].t = 's';
  }
  XLSX.utils.book_append_sheet(wb, ws, 'Data SPMB');
  XLSX.writeFile(wb, 'Templat_Laporan_SPMB.xlsx');
}

export interface ParsedSpmbInput {
  orderNo: number;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  nik: string;
  nisn: string;
  fatherName: string;
  motherName: string;
  address: string;
  previousSchool: string;
}

export interface ParsedSpmbRow {
  rowNumber: number;
  data: ParsedSpmbInput;
  errors: string[];
  isValid: boolean;
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

type SpmbFieldKey =
  | 'orderNo'
  | 'fullName'
  | 'birthPlace'
  | 'birthDate'
  | 'nik'
  | 'nisn'
  | 'fatherName'
  | 'motherName'
  | 'address'
  | 'previousSchool';

function mapSpmbHeader(header: string): SpmbFieldKey | null {
  if (!header) return null;
  if (['no', 'nomor', 'nourut', 'urut'].includes(header)) return 'orderNo';
  if (['nama', 'namalengkap', 'namasiswa', 'namacalon', 'calonsiswa'].includes(header)) {
    return 'fullName';
  }
  if (['tempatlahir', 'tmplahir', 'kotalahir'].includes(header)) return 'birthPlace';
  if (['tanggallahir', 'tgllahir', 'lahirtanggal'].includes(header)) return 'birthDate';
  if (['nik', 'nomornik', 'nonik'].includes(header)) return 'nik';
  if (['nisn', 'nis', 'nonisn', 'nonis'].includes(header)) return 'nisn';
  if (header.includes('ayah') || header === 'bapak' || header === 'namaayah') return 'fatherName';
  if (header.includes('ibu') || header === 'namaibu') return 'motherName';
  if (['alamat', 'alamatlengkap', 'alamt', 'domisili'].includes(header)) return 'address';
  if (
    header.includes('tk') ||
    header.includes('paud') ||
    header.includes('asalsekolah') ||
    header.includes('sekolahasal') ||
    header === 'asalra' ||
    header === 'asaltkra' ||
    header === 'ra'
  ) {
    return 'previousSchool';
  }
  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseExcelDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 90000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y >= 1900 && parsed.m >= 1 && parsed.d >= 1) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
  }
  const str = String(raw).trim();
  if (!str) return '';
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) return `${isoMatch[1]}-${pad2(Number(isoMatch[2]))}-${pad2(Number(isoMatch[3]))}`;
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) return `${dmyMatch[3]}-${pad2(Number(dmyMatch[2]))}-${pad2(Number(dmyMatch[1]))}`;
  return clampString(str, LIMITS.TEACHER_DATE_MAX);
}

function formatIdCell(cell: XLSX.CellObject | undefined, raw: unknown, maxLen: number): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (cell?.w && !/[eE][+-]?\d+/.test(cell.w)) {
      return clampString(cell.w.trim(), maxLen);
    }
    return clampString(Math.round(raw).toFixed(0), maxLen);
  }
  return clampString(String(raw).trim(), maxLen);
}

export async function parseSpmbExcelFile(file: File): Promise<{
  rows: ParsedSpmbRow[];
  validCount: number;
  invalidCount: number;
  errorMessage?: string;
}> {
  if (file.size > 5 * 1024 * 1024) {
    return {
      rows: [],
      validCount: 0,
      invalidCount: 0,
      errorMessage: 'Ukuran file Excel melebihi batas maksimal 5 MB.',
    };
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false, cellFormula: false, cellHTML: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], validCount: 0, invalidCount: 0, errorMessage: 'Sheet Excel tidak ditemukan.' };
  }

  const ws = wb.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<Array<unknown>>(ws, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (matrix.length === 0) {
    return { rows: [], validCount: 0, invalidCount: 0, errorMessage: 'File Excel kosong.' };
  }

  let headerRowIdx = 0;
  let colMap: Partial<Record<SpmbFieldKey, number>> = {};
  for (let r = 0; r < Math.min(matrix.length, 10); r++) {
    const candidate: Partial<Record<SpmbFieldKey, number>> = {};
    (matrix[r] || []).forEach((cellVal, colIdx) => {
      const mapped = mapSpmbHeader(normalizeHeader(cellVal));
      if (mapped && candidate[mapped] === undefined) {
        candidate[mapped] = colIdx;
      }
    });
    if (candidate.fullName !== undefined && Object.keys(candidate).length >= 2) {
      headerRowIdx = r;
      colMap = candidate;
      break;
    }
  }

  if (colMap.fullName === undefined) {
    return {
      rows: [],
      validCount: 0,
      invalidCount: 0,
      errorMessage: 'Kolom "Nama" tidak ditemukan pada baris header Excel.',
    };
  }

  const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 } };
  const rows: ParsedSpmbRow[] = [];

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r] || [];
    if (!rawRow.some((c) => String(c ?? '').trim() !== '')) continue;

    const getCellObj = (idx: number | undefined): XLSX.CellObject | undefined => {
      if (idx === undefined) return undefined;
      const addr = XLSX.utils.encode_cell({ r: range.s.r + r, c: range.s.c + idx });
      return ws[addr] as XLSX.CellObject | undefined;
    };

    const getVal = (k: SpmbFieldKey) => {
      const idx = colMap[k];
      return idx !== undefined ? rawRow[idx] : '';
    };

    const rawOrder = Number(getVal('orderNo'));
    const orderNo =
      Number.isFinite(rawOrder) && rawOrder >= 0
        ? Math.min(LIMITS.TEACHER_ORDER_MAX, Math.round(rawOrder))
        : rows.length + 1;

    const fullName = clampString(String(getVal('fullName') ?? ''), LIMITS.DISPLAY_NAME_MAX);
    const birthPlace = clampString(String(getVal('birthPlace') ?? ''), LIMITS.TEACHER_BIRTH_PLACE_MAX);
    const birthDate = parseExcelDate(getVal('birthDate'));
    const nik = formatIdCell(getCellObj(colMap.nik), getVal('nik'), LIMITS.NIK_MAX);
    const nisn = formatIdCell(getCellObj(colMap.nisn), getVal('nisn'), LIMITS.NISN_MAX);
    const fatherName = clampString(String(getVal('fatherName') ?? ''), LIMITS.PARENT_NAME_MAX);
    const motherName = clampString(String(getVal('motherName') ?? ''), LIMITS.PARENT_NAME_MAX);
    const address = clampString(String(getVal('address') ?? ''), LIMITS.ADDRESS_MAX);
    const previousSchool = clampString(String(getVal('previousSchool') ?? ''), LIMITS.SCHOOL_NAME_MAX);

    const errors: string[] = [];
    if (fullName.length < 2) {
      errors.push('Nama minimal 2 karakter');
    }

    rows.push({
      rowNumber: r + 1,
      data: {
        orderNo,
        fullName,
        birthPlace,
        birthDate,
        nik,
        nisn,
        fatherName,
        motherName,
        address,
        previousSchool,
      },
      errors,
      isValid: errors.length === 0,
    });
  }

  return {
    rows,
    validCount: rows.filter((r) => r.isValid).length,
    invalidCount: rows.filter((r) => !r.isValid).length,
  };
}
