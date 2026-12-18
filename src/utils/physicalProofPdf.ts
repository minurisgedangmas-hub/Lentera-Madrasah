import { jsPDF } from 'jspdf';
import { MadrasahIdentity, PhysicalProofRecord } from '../types/school';
import {
  BUILTIN_PROOF_TYPE_TEMPLATES,
  PhysicalProofTypeTemplate,
  resolveProofTypeLabel,
} from './physicalProofTypes';
import { formatReceiptIndoDate, formatReceiptRupiahNumber } from './receiptPdf';

export const PHYSICAL_PROOF_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  BUILTIN_PROOF_TYPE_TEMPLATES.map((t) => [t.type, t.label])
);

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

const TEMPLATE_DEFAULT_TITLES = BUILTIN_PROOF_TYPE_TEMPLATES.map((t) => t.defaultTitle);

export function resolveProofDisplayTitle(
  proof: Pick<PhysicalProofRecord, 'title' | 'budgetYear' | 'budgetMonth' | 'periodLabel'>,
  extraDefaultTitles?: string[]
): string {
  const rawTitle = (proof.title || 'DAFTAR PENERIMA HONORARIUM').trim();
  const monthIdx = Math.max(1, Math.min(12, Number(proof.budgetMonth) || 1)) - 1;
  const fallbackPeriod = `${PROOF_MONTH_NAMES[monthIdx]} ${proof.budgetYear || new Date().getFullYear()}`;
  const targetPeriod = (proof.periodLabel || '').trim() || fallbackPeriod;

  const candidateTitles = extraDefaultTitles
    ? [...TEMPLATE_DEFAULT_TITLES, ...extraDefaultTitles]
    : TEMPLATE_DEFAULT_TITLES;

  const match = rawTitle.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    const baseTitle = match[1].trim();
    const parenPeriod = match[2].trim();
    const isTemplateTitle = candidateTitles.some(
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

export function isKkgPhysicalProof(
  proof: Pick<
    PhysicalProofRecord,
    'proofType' | 'proofTypeLabel' | 'title' | 'activityName' | 'notes'
  >
): boolean {
  if (proof.proofType === 'transport_kegiatan') return true;
  const haystack = [
    proof.proofType,
    proof.proofTypeLabel,
    proof.title,
    proof.activityName,
    proof.notes,
  ]
    .filter(Boolean)
    .join(' ');
  return /\b(kkg|kkm|mgmp)\b|transport\s+kegiatan/i.test(haystack);
}

interface PdfDensityPreset {
  topY: number;
  bottomMargin: number;
  titleFont: number;
  titleLineStep: number;
  instFont: number;
  instStep: number;
  addrFont: number;
  addrStep: number;
  metaFont: number;
  metaStep: number;
  tableHeaderH: number;
  tableHeaderFont: number;
  bodyFont: number;
  bodyLineStep: number;
  rowPadY: number;
  minRowH: number;
  totalH: number;
  gapAfterTotal: number;
  sigFont: number;
  sigStep: number;
  sigBlankGap: number;
}

const PDF_DENSITY_PRESETS: PdfDensityPreset[] = [
  // Preset 0: Standard spacious layout
  {
    topY: 14,
    bottomMargin: 10,
    titleFont: 12,
    titleLineStep: 5.2,
    instFont: 10,
    instStep: 4.5,
    addrFont: 8.5,
    addrStep: 4.5,
    metaFont: 8.5,
    metaStep: 4.6,
    tableHeaderH: 11,
    tableHeaderFont: 8,
    bodyFont: 8.5,
    bodyLineStep: 4.2,
    rowPadY: 4.0,
    minRowH: 9.5,
    totalH: 8.5,
    gapAfterTotal: 6,
    sigFont: 9,
    sigStep: 4.5,
    sigBlankGap: 18,
  },
  // Preset 1: Compact (fits ~10-15 rows on 1 page)
  {
    topY: 10.5,
    bottomMargin: 8,
    titleFont: 11,
    titleLineStep: 4.6,
    instFont: 9.5,
    instStep: 4.1,
    addrFont: 8,
    addrStep: 3.8,
    metaFont: 8,
    metaStep: 4.0,
    tableHeaderH: 9.2,
    tableHeaderFont: 7.5,
    bodyFont: 8,
    bodyLineStep: 3.6,
    rowPadY: 3.0,
    minRowH: 7.5,
    totalH: 7.5,
    gapAfterTotal: 4.5,
    sigFont: 8.5,
    sigStep: 4.0,
    sigBlankGap: 14,
  },
  // Preset 2: Dense (fits ~16-21 rows on 1 page)
  {
    topY: 9,
    bottomMargin: 7,
    titleFont: 10.5,
    titleLineStep: 4.2,
    instFont: 9,
    instStep: 3.8,
    addrFont: 7.5,
    addrStep: 3.5,
    metaFont: 7.5,
    metaStep: 3.6,
    tableHeaderH: 8.2,
    tableHeaderFont: 7,
    bodyFont: 7.4,
    bodyLineStep: 3.1,
    rowPadY: 2.0,
    minRowH: 6.0,
    totalH: 6.5,
    gapAfterTotal: 3.5,
    sigFont: 8,
    sigStep: 3.6,
    sigBlankGap: 12,
  },
  // Preset 3: Ultra-Compact (fits ~22-28 rows on 1 page)
  {
    topY: 7.5,
    bottomMargin: 6,
    titleFont: 10,
    titleLineStep: 3.9,
    instFont: 8.5,
    instStep: 3.5,
    addrFont: 7,
    addrStep: 3.2,
    metaFont: 7.1,
    metaStep: 3.3,
    tableHeaderH: 7.4,
    tableHeaderFont: 6.6,
    bodyFont: 6.7,
    bodyLineStep: 2.75,
    rowPadY: 1.5,
    minRowH: 4.9,
    totalH: 5.8,
    gapAfterTotal: 3.0,
    sigFont: 7.5,
    sigStep: 3.3,
    sigBlankGap: 10,
  },
  // Preset 4: Max-Fit (fits up to ~38 rows on 1 page)
  {
    topY: 6.5,
    bottomMargin: 5,
    titleFont: 9.5,
    titleLineStep: 3.6,
    instFont: 8,
    instStep: 3.2,
    addrFont: 6.5,
    addrStep: 2.9,
    metaFont: 6.8,
    metaStep: 3.0,
    tableHeaderH: 6.8,
    tableHeaderFont: 6.2,
    bodyFont: 6.0,
    bodyLineStep: 2.4,
    rowPadY: 1.0,
    minRowH: 4.0,
    totalH: 5.2,
    gapAfterTotal: 2.4,
    sigFont: 7,
    sigStep: 3.0,
    sigBlankGap: 9,
  },
];

function drawTableHeader(
  doc: jsPDF,
  startX: number,
  y: number,
  colWidths: number[],
  headers: string[],
  headerH = 11,
  fontSize = 8
): number {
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
  doc.setFontSize(fontSize);
  doc.setTextColor(15, 23, 42);
  cx = startX;
  for (let i = 0; i < headers.length; i += 1) {
    const w = colWidths[i];
    const lines = doc.splitTextToSize(headers[i], w - 2.4) as string[];
    const textY = lines.length > 1 ? y + headerH * 0.39 : y + headerH * 0.62;
    doc.text(lines, cx + w / 2, textY, { align: 'center' });
    cx += w;
  }
  return y + headerH;
}

export async function downloadPhysicalProofPdf(
  proof: PhysicalProofRecord,
  madrasahIdentity?: MadrasahIdentity | null,
  customTemplates?: PhysicalProofTypeTemplate[],
  options?: { fitOnePage?: boolean }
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
  const extraTitles = customTemplates?.map((t) => t.defaultTitle);
  const displayTitle = resolveProofDisplayTitle(proof, extraTitles);
  const recipients = proof.recipients || [];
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

  const shouldFitOnePage = options?.fitOnePage ?? isKkgPhysicalProof(proof);

  const measureLayoutForPreset = (preset: PdfDensityPreset) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(preset.titleFont);
    const titleLines = doc.splitTextToSize(displayTitle.toUpperCase(), usableW) as string[];

    let headerEndY = preset.topY;
    headerEndY += titleLines.length * preset.titleLineStep;
    headerEndY += preset.instStep;
    if (institutionAddress) {
      headerEndY += preset.addrStep;
    }
    headerEndY += 1.5 + 4.5; // divider + gap
    headerEndY += 3 * preset.metaStep + 1.5; // 3 meta rows + gap before table

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(preset.bodyFont);
    const rowHeights = recipients.map((item) => {
      const nameLines = doc.splitTextToSize(item.recipientName || '-', colWidths[1] - 3) as string[];
      const roleLines = doc.splitTextToSize(item.roleTitle || '-', colWidths[2] - 3) as string[];
      const maxLines = Math.max(1, nameLines.length, roleLines.length);
      return Math.max(preset.minRowH, maxLines * preset.bodyLineStep + preset.rowPadY);
    });

    const rowsTotalH = rowHeights.reduce((sum, h) => sum + h, 0);
    const sigTotalH = preset.sigStep * 3 + preset.sigBlankGap + 2;
    const totalEndY =
      headerEndY +
      preset.tableHeaderH +
      rowsTotalH +
      preset.totalH +
      preset.gapAfterTotal +
      sigTotalH;

    return {
      titleLines,
      rowHeights,
      totalEndY,
      maxAllowedY: pageH - preset.bottomMargin,
    };
  };

  let activePreset = PDF_DENSITY_PRESETS[0];
  let measured = measureLayoutForPreset(activePreset);

  if (shouldFitOnePage) {
    for (let pIdx = 0; pIdx < PDF_DENSITY_PRESETS.length; pIdx += 1) {
      const candidate = PDF_DENSITY_PRESETS[pIdx];
      const check = measureLayoutForPreset(candidate);
      activePreset = candidate;
      measured = check;
      if (check.totalEndY <= check.maxAllowedY) {
        break;
      }
    }

    // If even the tightest preset slightly overflows (e.g. 34-45 rows), proportionally tighten row heights so it stays on 1 page
    if (measured.totalEndY > measured.maxAllowedY && recipients.length > 0) {
      const overflow = measured.totalEndY - measured.maxAllowedY;
      const currentRowsH = measured.rowHeights.reduce((sum, h) => sum + h, 0);
      const targetRowsH = currentRowsH - overflow;
      if (targetRowsH >= recipients.length * 3.5) {
        const ratio = targetRowsH / currentRowsH;
        measured.rowHeights = measured.rowHeights.map((h) => Math.max(3.5, h * ratio));
        measured.totalEndY = measured.maxAllowedY;
      }
    }
  }

  // Document Title (without logo)
  let y = activePreset.topY;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(activePreset.titleFont);
  doc.text(measured.titleLines, pageW / 2, y, { align: 'center' });
  y += measured.titleLines.length * activePreset.titleLineStep;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(activePreset.instFont);
  doc.text(institutionName.toUpperCase(), pageW / 2, y, { align: 'center' });
  y += activePreset.instStep;

  if (institutionAddress) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(activePreset.addrFont);
    doc.text(institutionAddress, pageW / 2, y, { align: 'center' });
    y += activePreset.addrStep;
  }

  // Divider line
  y += 1.5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, marginX + usableW, y);
  y += 4.5;

  // Metadata 2-column grid
  const leftX = marginX;
  const leftColonX = leftX + 34;
  const leftValX = leftColonX + 3;
  const rightX = marginX + 148;
  const rightColonX = rightX + 30;
  const rightValX = rightColonX + 3;

  doc.setFontSize(activePreset.metaFont);
  const metaRows: Array<{
    lLabel: string;
    lVal: string;
    rLabel: string;
    rVal: string;
  }> = [
    {
      lLabel: 'Jenis Bukti Fisik',
      lVal: resolveProofTypeLabel(proof.proofType, customTemplates, proof.proofTypeLabel),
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

    y += activePreset.metaStep;
  }

  y += 1.5;

  y = drawTableHeader(
    doc,
    marginX,
    y,
    colWidths,
    headers,
    activePreset.tableHeaderH,
    activePreset.tableHeaderFont
  );

  const singlePageLock = shouldFitOnePage && measured.totalEndY <= measured.maxAllowedY + 0.5;

  for (let idx = 0; idx < recipients.length; idx += 1) {
    const item = recipients[idx];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(activePreset.bodyFont);

    const nameLines = doc.splitTextToSize(item.recipientName || '-', colWidths[1] - 3) as string[];
    const roleLines = doc.splitTextToSize(item.roleTitle || '-', colWidths[2] - 3) as string[];
    const rowH = measured.rowHeights[idx] ?? activePreset.minRowH;

    if (!singlePageLock && y + rowH > pageH - 22) {
      doc.addPage();
      y = activePreset.topY;
      y = drawTableHeader(
        doc,
        marginX,
        y,
        colWidths,
        headers,
        activePreset.tableHeaderH,
        activePreset.tableHeaderFont
      );
    }

    let cx = marginX;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    for (const w of colWidths) {
      doc.rect(cx, y, w, rowH);
      cx += w;
    }

    const midY = y + rowH * 0.62;
    const topTextY =
      nameLines.length > 1 || roleLines.length > 1
        ? y + Math.min(activePreset.bodyLineStep + 0.6, rowH * 0.45)
        : midY;
    cx = marginX;

    // 0: No
    doc.text(String(idx + 1), cx + colWidths[0] / 2, midY, { align: 'center' });
    cx += colWidths[0];

    // 1: Nama Penerima
    doc.setFont('helvetica', 'bold');
    doc.text(
      nameLines.length > 1 ? nameLines : nameLines[0] || '-',
      cx + 1.8,
      nameLines.length > 1 ? topTextY : midY
    );
    cx += colWidths[1];

    // 2: Jabatan / Tugas
    doc.setFont('helvetica', 'normal');
    doc.text(
      roleLines.length > 1 ? roleLines : roleLines[0] || '-',
      cx + 1.8,
      roleLines.length > 1 ? topTextY : midY
    );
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
    doc.setFontSize(Math.max(5.8, activePreset.bodyFont - 0.5));
    const sigText = `${idx + 1}. ..............`;
    if (idx % 2 === 0) {
      doc.text(sigText, cx + 2, midY);
    } else {
      doc.text(sigText, cx + colWidths[9] / 2, midY);
    }

    y += rowH;
  }

  // Total Row
  const totalH = activePreset.totalH;
  if (!singlePageLock && y + totalH > pageH - 22) {
    doc.addPage();
    y = activePreset.topY;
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
  doc.setFontSize(activePreset.bodyFont);
  doc.setTextColor(15, 23, 42);
  const totalTextY = y + totalH * 0.65;

  tx = marginX;
  doc.text('JUMLAH TOTAL', tx + labelSpanW - 3, totalTextY, { align: 'right' });
  tx += labelSpanW;

  doc.text(`Rp ${formatReceiptRupiahNumber(proof.totalGross)}`, tx + colWidths[6] - 1.8, totalTextY, {
    align: 'right',
  });
  tx += colWidths[6];

  doc.text(
    proof.totalTax > 0 ? `Rp ${formatReceiptRupiahNumber(proof.totalTax)}` : '-',
    tx + colWidths[7] - 1.8,
    totalTextY,
    { align: 'right' }
  );
  tx += colWidths[7];

  doc.text(`Rp ${formatReceiptRupiahNumber(proof.totalNet)}`, tx + colWidths[8] - 1.8, totalTextY, {
    align: 'right',
  });

  y += totalH + activePreset.gapAfterTotal;

  // Signature block (Kepala & Bendahara)
  const sigNeededH = activePreset.sigStep * 3 + activePreset.sigBlankGap + 4;
  if (!singlePageLock && y + sigNeededH > pageH - 10) {
    doc.addPage();
    y = 18;
  }

  const leftSigX = marginX + 18;
  const rightSigX = marginX + usableW - 76;
  const sigPlace = resolveProofSignaturePlace(proof.signaturePlace, madrasahIdentity);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(activePreset.sigFont);
  doc.text('Mengetahui,', leftSigX, y);
  doc.text(`${sigPlace}, ${formatReceiptIndoDate(proof.proofDate)}`, rightSigX, y);
  y += activePreset.sigStep;

  doc.text('Kepala Madrasah', leftSigX, y);
  doc.text('Bendahara', rightSigX, y);
  y += activePreset.sigStep;

  doc.text(institutionName, leftSigX, y);
  doc.text(institutionName, rightSigX, y);
  y += activePreset.sigBlankGap;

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
