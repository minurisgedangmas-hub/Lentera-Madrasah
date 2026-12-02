import { jsPDF } from 'jspdf';
import { MadrasahIdentity, PhysicalProofRecord } from '../types/school';
import { formatReceiptIndoDate, formatReceiptRupiahNumber } from './receiptPdf';

export const PHYSICAL_PROOF_TYPE_LABELS: Record<PhysicalProofRecord['proofType'], string> = {
  honor_guru: 'Honorarium Guru',
  honor_bendahara: 'Honorarium Bendahara',
  honor_operator: 'Honorarium Operator Madrasah',
  honor_kebersihan: 'Honorarium Petugas Kebersihan',
  honor_ekstra: 'Honorarium Pembina Ekstrakurikuler',
  honor_panitia: 'Honorarium Panitia / Proktor / Pengawas',
  honor_ppdb: 'Honorarium Panitia PPDB',
  honor_ujian: 'Honorarium Panitia & Pengawas Ujian',
  transport_kegiatan: 'Transport Kegiatan',
  konsumsi_kegiatan: 'Konsumsi Kegiatan',
  bukti_lainnya: 'Bukti Fisik Lainnya',
};

const PROOF_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const TEMPLATE_DEFAULT_TITLES = [
  'Daftar Penerima Honorarium Guru',
  'Daftar Penerima Honorarium Bendahara BOS',
  'Daftar Penerima Honorarium Operator Madrasah',
  'Daftar Penerima Honorarium Petugas Kebersihan',
  'Daftar Penerima Honorarium Pembina Ekstrakurikuler',
  'Daftar Penerima Honorarium Panitia / Proktor / Pengawas',
  'Daftar Penerima Transport Kegiatan',
  'Daftar Penerima / Pengeluaran Konsumsi Kegiatan',
  'Daftar Tanda Terima Pembayaran',
];

export function resolveProofDisplayTitle(
  proof: Pick<PhysicalProofRecord, 'title' | 'budgetYear' | 'budgetMonth' | 'periodLabel'>
): string {
  const rawTitle = (proof.title || 'DAFTAR PENERIMA HONORARIUM').trim();
  const monthIdx = Math.max(1, Math.min(12, Number(proof.budgetMonth) || 1)) - 1;
  const fallbackPeriod = `${PROOF_MONTH_NAMES[monthIdx]} ${proof.budgetYear || new Date().getFullYear()}`;
  const targetPeriod = (proof.periodLabel || '').trim() || fallbackPeriod;

  const match = rawTitle.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    const baseTitle = match[1].trim();
    const parenPeriod = match[2].trim();
    const isTemplateTitle = TEMPLATE_DEFAULT_TITLES.some(
      (tpl) => tpl.toLowerCase() === baseTitle.toLowerCase()
    );
    if (isTemplateTitle && parenPeriod.toLowerCase() !== targetPeriod.toLowerCase()) {
      return `${baseTitle} (${targetPeriod})`;
    }
  }

  return rawTitle;
}

export function resolveProofSignaturePlace(
  proofPlace?: string,
  madrasahIdentity?: MadrasahIdentity | null
): string {
  const custom = (proofPlace || '').trim();
  if (custom) return custom;

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem('lentera_madrasah_kwitansi_defaults_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { kabupaten?: string };
        const kab = (parsed.kabupaten || '').trim();
        if (kab) return kab;
      }
    } catch {
      // Ignore storage error
    }
  }

  const addr = (madrasahIdentity?.alamat || '').trim();
  if (addr) {
    const kabMatch = addr.match(/Kab(?:upaten)?\.?\s+([A-Za-z\s]+?)(?:,|$|\n)/i);
    if (kabMatch?.[1]?.trim()) {
      return kabMatch[1].trim();
    }
  }

  return 'Lumajang';
}

function drawTableHeader(
  doc: jsPDF,
  startX: number,
  y: number,
  colWidths: number[],
  headers: string[]
): number {
  const headerH = 11;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);

  // Pass 1: Draw all header cell backgrounds & borders before any doc.text() call
  // (jsPDF shares non-stroking color `rg` between fillColor and textColor)
  let cx = startX;
  for (let i = 0; i < headers.length; i += 1) {
    const w = colWidths[i];
    doc.rect(cx, y, w, headerH, 'FD');
    cx += w;
  }

  // Pass 2: Draw header labels in dark slate
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  cx = startX;
  for (let i = 0; i < headers.length; i += 1) {
    const w = colWidths[i];
    const lines = doc.splitTextToSize(headers[i], w - 2.4) as string[];
    const textY = lines.length > 1 ? y + 4.3 : y + 6.7;
    doc.text(lines, cx + w / 2, textY, { align: 'center' });
    cx += w;
  }
  return y + headerH;
}

export async function downloadPhysicalProofPdf(
  proof: PhysicalProofRecord,
  madrasahIdentity?: MadrasahIdentity | null
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const marginX = 14;
  const usableW = pageW - marginX * 2; // 269mm

  const institutionName =
    madrasahIdentity?.namaMadrasah?.trim() || 'MI Nurul Islam Gedangmas';
  const institutionAddress = madrasahIdentity?.alamat?.trim() || '';
  const displayTitle = resolveProofDisplayTitle(proof);

  // Document Title (without logo)
  let y = 14;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  const titleLines = doc.splitTextToSize(displayTitle.toUpperCase(), usableW) as string[];
  doc.text(titleLines, pageW / 2, y, { align: 'center' });
  y += titleLines.length * 5.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(institutionName.toUpperCase(), pageW / 2, y, { align: 'center' });
  y += 4.5;

  if (institutionAddress) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(institutionAddress, pageW / 2, y, { align: 'center' });
    y += 4.5;
  }

  // Divider line
  y += 1.5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, marginX + usableW, y);
  y += 5;

  // Metadata 2-column grid
  const leftX = marginX;
  const leftColonX = leftX + 34;
  const leftValX = leftColonX + 3;
  const rightX = marginX + 148;
  const rightColonX = rightX + 30;
  const rightValX = rightColonX + 3;

  doc.setFontSize(8.5);
  const metaRows: Array<{
    lLabel: string;
    lVal: string;
    rLabel: string;
    rVal: string;
  }> = [
    {
      lLabel: 'Jenis Bukti Fisik',
      lVal: PHYSICAL_PROOF_TYPE_LABELS[proof.proofType] || 'Bukti Fisik BOS',
      rLabel: 'Tahun / Periode',
      rVal: `${proof.budgetYear}${proof.periodLabel ? ` · ${proof.periodLabel}` : ''}`,
    },
    {
      lLabel: 'Uraian Kegiatan',
      lVal: proof.activityName || '-',
      rLabel: 'Nomor Kode',
      rVal: proof.accountCode || '-',
    },
    {
      lLabel: 'Sumber Dana',
      lVal: proof.sourceOfFunds || 'BOS Madrasah',
      rLabel: 'Nomor Bukti',
      rVal: proof.receiptNumber || '-',
    },
  ];

  for (const row of metaRows) {
    doc.setFont('helvetica', 'normal');
    doc.text(row.lLabel, leftX, y);
    doc.text(':', leftColonX, y);
    doc.setFont('helvetica', 'bold');
    const lLines = doc.splitTextToSize(row.lVal, 104) as string[];
    doc.text(lLines[0] || '-', leftValX, y);

    doc.setFont('helvetica', 'normal');
    doc.text(row.rLabel, rightX, y);
    doc.text(':', rightColonX, y);
    doc.setFont('helvetica', 'bold');
    const rLines = doc.splitTextToSize(row.rVal, usableW - (rightValX - marginX)) as string[];
    doc.text(rLines[0] || '-', rightValX, y);

    y += 4.6;
  }

  y += 2;

  const colWidths = [9, 48, 36, 12, 20, 26, 26, 22, 28, 42]; // Sum = 269mm
  const headers = [
    'No.',
    'Nama Penerima',
    'Jabatan / Tugas',
    'Vol',
    'Satuan',
    'Honor / Satuan (Rp)',
    'Jumlah Kotor (Rp)',
    'Pot. PPh (Rp)',
    'Jumlah Bersih (Rp)',
    'Tanda Tangan Penerima',
  ];

  y = drawTableHeader(doc, marginX, y, colWidths, headers);

  const recipients = proof.recipients || [];
  for (let idx = 0; idx < recipients.length; idx += 1) {
    const item = recipients[idx];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);

    const nameLines = doc.splitTextToSize(item.recipientName || '-', colWidths[1] - 3) as string[];
    const roleLines = doc.splitTextToSize(item.roleTitle || '-', colWidths[2] - 3) as string[];
    const maxLines = Math.max(1, nameLines.length, roleLines.length);
    const rowH = Math.max(9.5, maxLines * 4.2 + 4);

    if (y + rowH > pageH - 22) {
      doc.addPage();
      y = 14;
      y = drawTableHeader(doc, marginX, y, colWidths, headers);
    }

    let cx = marginX;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    for (const w of colWidths) {
      doc.rect(cx, y, w, rowH);
      cx += w;
    }

    const midY = y + 5.6;
    cx = marginX;

    // 0: No
    doc.text(String(idx + 1), cx + colWidths[0] / 2, midY, { align: 'center' });
    cx += colWidths[0];

    // 1: Nama Penerima
    doc.setFont('helvetica', 'bold');
    doc.text(nameLines, cx + 1.8, y + 4.8);
    cx += colWidths[1];

    // 2: Jabatan / Tugas
    doc.setFont('helvetica', 'normal');
    doc.text(roleLines, cx + 1.8, y + 4.8);
    cx += colWidths[2];

    // 3: Vol
    doc.text(String(item.volume ?? 1), cx + colWidths[3] / 2, midY, { align: 'center' });
    cx += colWidths[3];

    // 4: Satuan
    doc.text(item.unitLabel || 'Bulan', cx + colWidths[4] / 2, midY, { align: 'center' });
    cx += colWidths[4];

    // 5: Honor / Satuan
    doc.text(formatReceiptRupiahNumber(item.unitRate), cx + colWidths[5] - 1.8, midY, {
      align: 'right',
    });
    cx += colWidths[5];

    // 6: Jumlah Kotor
    doc.text(formatReceiptRupiahNumber(item.grossAmount), cx + colWidths[6] - 1.8, midY, {
      align: 'right',
    });
    cx += colWidths[6];

    // 7: Potongan PPh
    doc.text(
      item.taxAmount > 0 ? formatReceiptRupiahNumber(item.taxAmount) : '-',
      cx + colWidths[7] - 1.8,
      midY,
      { align: 'right' }
    );
    cx += colWidths[7];

    // 8: Jumlah Bersih
    doc.setFont('helvetica', 'bold');
    doc.text(formatReceiptRupiahNumber(item.netAmount), cx + colWidths[8] - 1.8, midY, {
      align: 'right',
    });
    cx += colWidths[8];

    // 9: Tanda Tangan Penerima (zig-zag left/right numbering)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const sigText = `${idx + 1}. ..............`;
    if (idx % 2 === 0) {
      doc.text(sigText, cx + 2, midY);
    } else {
      doc.text(sigText, cx + colWidths[9] / 2, midY);
    }

    y += rowH;
  }

  // Total Row
  const totalH = 8.5;
  if (y + totalH > pageH - 22) {
    doc.addPage();
    y = 14;
  }

  const labelSpanW = colWidths.slice(0, 6).reduce((a, b) => a + b, 0);
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);

  // Pass 1: Draw all total-row cells with light slate fill before any doc.text() call
  let tx = marginX;
  doc.rect(tx, y, labelSpanW, totalH, 'FD');
  tx += labelSpanW;
  doc.rect(tx, y, colWidths[6], totalH, 'FD');
  tx += colWidths[6];
  doc.rect(tx, y, colWidths[7], totalH, 'FD');
  tx += colWidths[7];
  doc.rect(tx, y, colWidths[8], totalH, 'FD');
  tx += colWidths[8];
  doc.rect(tx, y, colWidths[9], totalH, 'FD');

  // Pass 2: Draw total-row labels & values
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);

  tx = marginX;
  doc.text('JUMLAH TOTAL', tx + labelSpanW - 3, y + 5.6, { align: 'right' });
  tx += labelSpanW;

  doc.text(`Rp ${formatReceiptRupiahNumber(proof.totalGross)}`, tx + colWidths[6] - 1.8, y + 5.6, {
    align: 'right',
  });
  tx += colWidths[6];

  doc.text(
    proof.totalTax > 0 ? `Rp ${formatReceiptRupiahNumber(proof.totalTax)}` : '-',
    tx + colWidths[7] - 1.8,
    y + 5.6,
    { align: 'right' }
  );
  tx += colWidths[7];

  doc.text(`Rp ${formatReceiptRupiahNumber(proof.totalNet)}`, tx + colWidths[8] - 1.8, y + 5.6, {
    align: 'right',
  });

  y += totalH + 6;

  // Signature block (Kepala & Bendahara)
  if (y + 38 > pageH - 10) {
    doc.addPage();
    y = 18;
  }

  const leftSigX = marginX + 18;
  const rightSigX = marginX + usableW - 76;
  const sigPlace = resolveProofSignaturePlace(proof.signaturePlace, madrasahIdentity);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Mengetahui,', leftSigX, y);
  doc.text(`${sigPlace}, ${formatReceiptIndoDate(proof.proofDate)}`, rightSigX, y);
  y += 4.5;

  doc.text('Kepala Madrasah', leftSigX, y);
  doc.text('Bendahara', rightSigX, y);
  y += 4.5;

  doc.text(institutionName, leftSigX, y);
  doc.text(institutionName, rightSigX, y);
  y += 18;

  doc.setFont('helvetica', 'bold');
  const headmasterText = proof.headmasterName || madrasahIdentity?.namaKepalaMadrasah || '-';
  doc.text(headmasterText, leftSigX, y);
  const headW = doc.getTextWidth(headmasterText);
  doc.setLineWidth(0.3);
  doc.line(leftSigX, y + 0.8, leftSigX + headW, y + 0.8);

  const treasurerText = proof.treasurerName || '-';
  doc.text(treasurerText, rightSigX, y);
  const treasW = doc.getTextWidth(treasurerText);
  doc.line(rightSigX, y + 0.8, rightSigX + treasW, y + 0.8);

  const safeSlug = (proof.title || 'Bukti_Fisik')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 36);
  doc.save(`Bukti_Fisik_${safeSlug}_${proof.proofDate}.pdf`);
}
