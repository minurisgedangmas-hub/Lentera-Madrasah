import * as XLSX from 'xlsx';
import { FinanceTransactionRecord } from '../types/school';

function formatRupiahPlain(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount) : 0;
}

export function exportFinanceToExcel(input: {
  transactions: FinanceTransactionRecord[];
  sheetTitle: string;
  filePrefix: string;
  madrasahName?: string;
}) {
  const rows = input.transactions.map((tx, idx) => ({
    'No.': idx + 1,
    'Tanggal Transaksi': tx.transactionDate,
    'Tanggal Realisasi': tx.realizationDate || '-',
    'Jam Realisasi': tx.realizationTime || '-',
    'Nomor Kode': tx.accountCode || '-',
    'Nomor Bukti': tx.receiptNumber || '-',
    Submenu: 'BOS Madrasah',
    Jenis: tx.transactionType === 'Masuk' ? 'Penerimaan BOS' : 'Belanja BOS',
    'Sumber Dana / Penerima': tx.studentName || '-',
    'Uraian Transaksi BOS': tx.title,
    'Nominal (Rp)': formatRupiahPlain(tx.amount),
    Catatan: tx.notes || '-',
    'Dicatat Oleh': tx.createdByName,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 24 },
    { wch: 34 },
    { wch: 16 },
    { wch: 26 },
    { wch: 20 },
  ];

  const safeSheetName = input.sheetTitle.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'BOS_Madrasah';
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

  const safeBrand = (input.madrasahName || 'Madrasah')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 28);
  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${input.filePrefix}_${safeBrand}_${dateTag}.xlsx`);
}

export interface ErkamExportRow {
  monthLabel: string;
  componentCode: string;
  activityName: string;
  realizedAmount: number;
  statusLabel: string;
}

export function exportErkamToExcel(input: {
  rows: ErkamExportRow[];
  year: number;
  madrasahName?: string;
}) {
  const sheetRows = input.rows.map((row, idx) => ({
    'No.': idx + 1,
    Tahun: input.year,
    Bulan: row.monthLabel,
    'Komponen / Standar SNP': row.componentCode || '-',
    'Uraian Kegiatan': row.activityName,
    'Realisasi BOS (Rp)': formatRupiahPlain(row.realizedAmount),
    Status: row.statusLabel,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 8 },
    { wch: 14 },
    { wch: 30 },
    { wch: 40 },
    { wch: 18 },
    { wch: 18 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, `ERKAM_${input.year}`);

  const safeBrand = (input.madrasahName || 'Madrasah')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 28);
  XLSX.writeFile(wb, `ERKAM_${input.year}_${safeBrand}.xlsx`);
}

export function exportPhysicalProofToExcel(input: {
  proof: import('../types/school').PhysicalProofRecord;
  madrasahName?: string;
}) {
  const rows = input.proof.recipients.map((item, idx) => ({
    'No.': idx + 1,
    'Nama Penerima': item.recipientName,
    'Jabatan / Tugas': item.roleTitle || '-',
    Volume: item.volume,
    Satuan: item.unitLabel,
    'Honor / Satuan (Rp)': formatRupiahPlain(item.unitRate),
    'Jumlah Kotor (Rp)': formatRupiahPlain(item.grossAmount),
    'Potongan PPh (Rp)': formatRupiahPlain(item.taxAmount),
    'Jumlah Bersih (Rp)': formatRupiahPlain(item.netAmount),
    Keterangan: item.notes || '-',
  }));

  rows.push({
    'No.': input.proof.recipients.length + 1,
    'Nama Penerima': 'JUMLAH TOTAL',
    'Jabatan / Tugas': input.proof.periodLabel || '-',
    Volume: input.proof.recipientCount,
    Satuan: 'Orang/Baris',
    'Honor / Satuan (Rp)': 0,
    'Jumlah Kotor (Rp)': formatRupiahPlain(input.proof.totalGross),
    'Potongan PPh (Rp)': formatRupiahPlain(input.proof.totalTax),
    'Jumlah Bersih (Rp)': formatRupiahPlain(input.proof.totalNet),
    Keterangan: input.proof.receiptNumber || '-',
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 24 },
    { wch: 8 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 24 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Daftar_Penerima');

  const safeBrand = (input.madrasahName || 'Madrasah')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 24);
  const safeTitle = input.proof.title
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 28);
  XLSX.writeFile(wb, `Bukti_Fisik_${safeTitle}_${safeBrand}.xlsx`);
}

export function exportPhysicalProofsSummaryToExcel(input: {
  proofs: import('../types/school').PhysicalProofRecord[];
  typeLabels: Record<string, string>;
  madrasahName?: string;
}) {
  const rows = input.proofs.map((proof, idx) => ({
    'No.': idx + 1,
    Tanggal: proof.proofDate,
    'Jenis Bukti Fisik': input.typeLabels[proof.proofType] || proof.proofType,
    'Judul Dokumen': proof.title,
    Periode: proof.periodLabel || '-',
    'Sumber Dana': proof.sourceOfFunds || '-',
    'Nomor Kode': proof.accountCode || '-',
    'Nomor Bukti': proof.receiptNumber || '-',
    'Jumlah Penerima': proof.recipientCount,
    'Jumlah Kotor (Rp)': formatRupiahPlain(proof.totalGross),
    'Potongan Pajak (Rp)': formatRupiahPlain(proof.totalTax),
    'Jumlah Bersih (Rp)': formatRupiahPlain(proof.totalNet),
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 13 },
    { wch: 28 },
    { wch: 36 },
    { wch: 18 },
    { wch: 24 },
    { wch: 28 },
    { wch: 18 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Bukti_Fisik');
  const safeBrand = (input.madrasahName || 'Madrasah')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 24);
  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Rekap_Bukti_Fisik_${safeBrand}_${dateTag}.xlsx`);
}

