import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { MadrasahIdentity, ReportCardHandoverRecord } from '../types/school';
import { resolveProofSignaturePlace } from './physicalProofPdf';
import { formatReceiptIndoDate } from './receiptPdf';

function formatShortDate(isoDate?: string): string {
  const clean = (isoDate || '').trim();
  if (!clean) return '-';
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return clean;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

interface RaportPdfPreset {
  topY: number;
  bottomMargin: number;
  titleFont: number;
  titleLineStep: number;
  instFont: number;
  instStep: number;
  subFont: number;
  subStep: number;
  metaFont: number;
  metaStep: number;
  metaBottomGap: number;
  groupHeaderH: number;
  subHeaderH: number;
  headerGroupFont: number;
  headerSubFont: number;
  bodyFont: number;
  subCellFont: number;
  bodyLineStep: number;
  rowPadY: number;
  minRowH: number;
  gapBeforeSig: number;
  sigFont: number;
  sigStep: number;
  sigBlankGap: number;
}

const RAPORT_DENSITY_PRESETS: RaportPdfPreset[] = [
  // Preset 0: Spacious (<= 14 rows)
  {
    topY: 11.5,
    bottomMargin: 8,
    titleFont: 12,
    titleLineStep: 4.8,
    instFont: 10,
    instStep: 4.2,
    subFont: 8.2,
    subStep: 3.6,
    metaFont: 8.5,
    metaStep: 4.2,
    metaBottomGap: 2.5,
    groupHeaderH: 5.5,
    subHeaderH: 6.2,
    headerGroupFont: 7.8,
    headerSubFont: 7.3,
    bodyFont: 8,
    subCellFont: 7.4,
    bodyLineStep: 3.6,
    rowPadY: 3.0,
    minRowH: 7.2,
    gapBeforeSig: 5,
    sigFont: 8.6,
    sigStep: 4.2,
    sigBlankGap: 17,
  },
  // Preset 1: Standard Compact (15–20 rows)
  {
    topY: 9.5,
    bottomMargin: 7,
    titleFont: 11,
    titleLineStep: 4.4,
    instFont: 9.5,
    instStep: 3.9,
    subFont: 7.8,
    subStep: 3.3,
    metaFont: 8,
    metaStep: 3.8,
    metaBottomGap: 2.0,
    groupHeaderH: 4.8,
    subHeaderH: 5.4,
    headerGroupFont: 7.4,
    headerSubFont: 6.9,
    bodyFont: 7.4,
    subCellFont: 6.9,
    bodyLineStep: 3.1,
    rowPadY: 2.2,
    minRowH: 5.9,
    gapBeforeSig: 4,
    sigFont: 8.2,
    sigStep: 3.8,
    sigBlankGap: 14,
  },
  // Preset 2: Dense (21–27 rows)
  {
    topY: 8,
    bottomMargin: 6,
    titleFont: 10.2,
    titleLineStep: 4.0,
    instFont: 8.8,
    instStep: 3.5,
    subFont: 7.2,
    subStep: 3.0,
    metaFont: 7.4,
    metaStep: 3.4,
    metaBottomGap: 1.6,
    groupHeaderH: 4.3,
    subHeaderH: 4.8,
    headerGroupFont: 7.0,
    headerSubFont: 6.5,
    bodyFont: 6.8,
    subCellFont: 6.4,
    bodyLineStep: 2.7,
    rowPadY: 1.6,
    minRowH: 4.8,
    gapBeforeSig: 3.2,
    sigFont: 7.6,
    sigStep: 3.4,
    sigBlankGap: 11.5,
  },
  // Preset 3: Ultra-Compact (28–36 rows)
  {
    topY: 6.5,
    bottomMargin: 5,
    titleFont: 9.6,
    titleLineStep: 3.7,
    instFont: 8.2,
    instStep: 3.2,
    subFont: 6.8,
    subStep: 2.8,
    metaFont: 7.0,
    metaStep: 3.1,
    metaBottomGap: 1.4,
    groupHeaderH: 3.9,
    subHeaderH: 4.3,
    headerGroupFont: 6.6,
    headerSubFont: 6.1,
    bodyFont: 6.2,
    subCellFont: 5.8,
    bodyLineStep: 2.4,
    rowPadY: 1.2,
    minRowH: 3.9,
    gapBeforeSig: 2.5,
    sigFont: 7.2,
    sigStep: 3.1,
    sigBlankGap: 9.5,
  },
  // Preset 4: Max-Fit (37–50+ rows on 1 single page)
  {
    topY: 5.5,
    bottomMargin: 4.5,
    titleFont: 9.0,
    titleLineStep: 3.4,
    instFont: 7.8,
    instStep: 3.0,
    subFont: 6.4,
    subStep: 2.6,
    metaFont: 6.6,
    metaStep: 2.9,
    metaBottomGap: 1.2,
    groupHeaderH: 3.6,
    subHeaderH: 4.0,
    headerGroupFont: 6.2,
    headerSubFont: 5.8,
    bodyFont: 5.6,
    subCellFont: 5.3,
    bodyLineStep: 2.1,
    rowPadY: 0.9,
    minRowH: 3.2,
    gapBeforeSig: 2.0,
    sigFont: 6.8,
    sigStep: 2.8,
    sigBlankGap: 8.0,
  },
];

export function downloadReportCardHandoverPdf(
  record: ReportCardHandoverRecord,
  madrasahIdentity?: MadrasahIdentity | null
): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 297;
  const pageHeight = 210;
  const marginX = 10;
  const contentWidth = pageWidth - marginX * 2; // 277mm

  const madrasahName = (madrasahIdentity?.namaMadrasah || 'LENTERA MADRASAH').toUpperCase();
  const yayasanName = (madrasahIdentity?.namaYayasan || '').trim();
  const addressText = (madrasahIdentity?.alamat || '').trim();
  const signaturePlace = resolveProofSignaturePlace(record.signaturePlace, madrasahIdentity);
  const headmasterName =
    (record.headmasterName || madrasahIdentity?.namaKepalaMadrasah || '').trim() ||
    'Kepala Madrasah';

  // Exact column widths summing to 277mm
  const colWidths = {
    no: 9,
    nisn: 23,
    studentName: 52,
    pickupDate: 21,
    pickupPerson: 37,
    pickupSig: 32,
    returnDate: 21,
    returnReceiver: 34,
    returnSig: 32,
    notes: 16,
  };

  const titleText = (record.title || 'DAFTAR PENGAMBILAN DAN PENERIMAAN RAPORT').toUpperCase();
  const subText = [yayasanName, addressText].filter(Boolean).join(' · ');
  const trimmedNotes = (record.notes || '').trim();

  const buildRowStrings = (entry: ReportCardHandoverRecord['entries'][number]) => {
    const pickupLabel =
      entry.pickupStatus === 'Sudah Diambil'
        ? [entry.pickupPersonName || '', entry.pickupRelation ? `(${entry.pickupRelation})` : '']
            .filter(Boolean)
            .join(' ')
        : '';

    const returnLabel =
      entry.returnStatus === 'Sudah Diterima'
        ? entry.returnReceiverName || record.homeroomTeacherName || ''
        : '';

    const noteText =
      entry.notes?.trim() ||
      (entry.pickupStatus === 'Sudah Diambil' && entry.returnStatus === 'Sudah Diterima'
        ? 'Selesai'
        : entry.pickupStatus === 'Sudah Diambil'
        ? 'Diambil'
        : '');

    return { pickupLabel, returnLabel, noteText };
  };

  const measurePreset = (preset: RaportPdfPreset) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(preset.titleFont);
    const titleLines = doc.splitTextToSize(titleText, contentWidth);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(preset.subFont);
    const subLines = subText ? doc.splitTextToSize(subText, contentWidth) : [];

    const headerMetaH =
      titleLines.length * preset.titleLineStep +
      preset.instStep +
      (subLines.length > 0 ? subLines.length * preset.subStep : 0) +
      4.0 +
      3 * preset.metaStep +
      preset.metaBottomGap;

    const tableHeaderH = preset.groupHeaderH + preset.subHeaderH;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(preset.bodyFont);
    let rowsTotalH = 0;
    const measuredRows = record.entries.map((entry) => {
      const { pickupLabel, returnLabel, noteText } = buildRowStrings(entry);
      doc.setFontSize(preset.bodyFont);
      const nameLines = doc.splitTextToSize(entry.studentName || '-', colWidths.studentName - 3);
      doc.setFontSize(preset.subCellFont);
      const pickLines = pickupLabel ? doc.splitTextToSize(pickupLabel, colWidths.pickupPerson - 3) : [];
      const retLines = returnLabel ? doc.splitTextToSize(returnLabel, colWidths.returnReceiver - 3) : [];
      const noteLines = noteText ? doc.splitTextToSize(noteText, colWidths.notes - 2.5) : [];
      const maxLines = Math.max(
        1,
        nameLines.length,
        pickLines.length,
        retLines.length,
        noteLines.length
      );
      const rowH = Math.max(preset.minRowH, maxLines * preset.bodyLineStep + preset.rowPadY);
      rowsTotalH += rowH;
      return { nameLines, pickLines, retLines, noteLines, maxLines, rowH };
    });

    doc.setFontSize(preset.sigFont);
    const noteBlock = trimmedNotes
      ? doc.splitTextToSize(`Catatan: ${trimmedNotes}`, contentWidth)
      : [];
    const notesH = noteBlock.length > 0 ? noteBlock.length * (preset.sigStep * 0.9) + 2 : 0;
    const sigBlockH = preset.gapBeforeSig + notesH + preset.sigStep + preset.sigBlankGap + 2;

    const totalEndY = preset.topY + headerMetaH + tableHeaderH + rowsTotalH + sigBlockH;
    return {
      titleLines,
      subLines,
      measuredRows,
      noteBlock,
      totalEndY,
      rowsTotalH,
      headerMetaH,
      tableHeaderH,
      sigBlockH,
    };
  };

  let chosenPreset = RAPORT_DENSITY_PRESETS[RAPORT_DENSITY_PRESETS.length - 1];
  let layout = measurePreset(chosenPreset);

  for (const candidate of RAPORT_DENSITY_PRESETS) {
    const attempt = measurePreset(candidate);
    if (attempt.totalEndY <= pageHeight - candidate.bottomMargin) {
      chosenPreset = candidate;
      layout = attempt;
      break;
    }
  }

  // Final safeguard: if a very large class (>50 rows) still exceeds 1 A4 Landscape sheet,
  // shrink row heights & signature gap proportionally so it stays strictly on 1 page.
  const maxAllowedEndY = pageHeight - chosenPreset.bottomMargin;
  let effectiveSigBlankGap = chosenPreset.sigBlankGap;
  let effectiveBodyFont = chosenPreset.bodyFont;
  let effectiveSubCellFont = chosenPreset.subCellFont;
  let effectiveBodyLineStep = chosenPreset.bodyLineStep;

  if (layout.totalEndY > maxAllowedEndY && layout.rowsTotalH > 0) {
    effectiveSigBlankGap = Math.max(6, chosenPreset.sigBlankGap * 0.75);
    const savedFromSig = chosenPreset.sigBlankGap - effectiveSigBlankGap;
    const excess = layout.totalEndY - savedFromSig - maxAllowedEndY;
    if (excess > 0) {
      const targetRowsTotalH = Math.max(40, layout.rowsTotalH - excess);
      const shrinkRatio = Math.max(0.55, targetRowsTotalH / layout.rowsTotalH);
      effectiveBodyFont = Math.max(4.8, chosenPreset.bodyFont * shrinkRatio);
      effectiveSubCellFont = Math.max(4.6, chosenPreset.subCellFont * shrinkRatio);
      effectiveBodyLineStep = Math.max(1.7, chosenPreset.bodyLineStep * shrinkRatio);
      layout.measuredRows = layout.measuredRows.map((row) => ({
        ...row,
        rowH: Math.max(2.5, row.rowH * shrinkRatio),
      }));
    }
  }

  let y = chosenPreset.topY;

  // Title & Institutional Header
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(chosenPreset.titleFont);
  doc.text(layout.titleLines, pageWidth / 2, y, { align: 'center' });
  y += layout.titleLines.length * chosenPreset.titleLineStep;

  doc.setFontSize(chosenPreset.instFont);
  doc.text(madrasahName, pageWidth / 2, y, { align: 'center' });
  y += chosenPreset.instStep;

  if (layout.subLines.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(chosenPreset.subFont);
    doc.setTextColor(71, 85, 105);
    doc.text(layout.subLines, pageWidth / 2, y, { align: 'center' });
    y += layout.subLines.length * chosenPreset.subStep;
  }

  doc.setDrawColor(6, 78, 59);
  doc.setLineWidth(0.45);
  doc.line(marginX, y + 0.6, pageWidth - marginX, y + 0.6);
  y += 4.0;

  // Metadata 2 columns
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(chosenPreset.metaFont);
  doc.setTextColor(30, 41, 59);

  const leftColX = marginX;
  const rightColX = marginX + 148;

  const leftMeta = [
    `Kelas / Rombel : ${record.className}`,
    `Semester / TA  : ${record.semester} · ${record.academicYear}`,
    `Wali Kelas     : ${record.homeroomTeacherName || '-'}`,
  ];
  const hasRecordedActivity = record.pickedUpCount > 0 || record.returnedCount > 0;
  const rightMeta = [
    `Jadwal Pengambilan : ${formatReceiptIndoDate(record.scheduledPickupDate)}`,
    `Jadwal Penerimaan  : ${
      record.scheduledReturnDate ? formatReceiptIndoDate(record.scheduledReturnDate) : '........................'
    }`,
    hasRecordedActivity
      ? `Rekap Status       : ${record.pickedUpCount}/${record.entryCount} Diambil · ${record.returnedCount}/${record.entryCount} Diterima`
      : `Jumlah Siswa       : ${record.entryCount} Siswa`,
  ];

  leftMeta.forEach((line, idx) => {
    doc.text(line, leftColX, y + idx * chosenPreset.metaStep);
  });
  rightMeta.forEach((line, idx) => {
    doc.text(line, rightColX, y + idx * chosenPreset.metaStep);
  });

  y += Math.max(leftMeta.length, rightMeta.length) * chosenPreset.metaStep + chosenPreset.metaBottomGap;

  // Table Header
  const drawTableHeader = (startY: number): number => {
    const groupH = chosenPreset.groupHeaderH;
    const subH = chosenPreset.subHeaderH;
    const totalHeaderH = groupH + subH;

    const xNo = marginX;
    const xNisn = xNo + colWidths.no;
    const xName = xNisn + colWidths.nisn;
    const xPickStart = xName + colWidths.studentName;
    const pickGroupW = colWidths.pickupDate + colWidths.pickupPerson + colWidths.pickupSig;
    const xRetStart = xPickStart + pickGroupW;
    const retGroupW = colWidths.returnDate + colWidths.returnReceiver + colWidths.returnSig;
    const xNotes = xRetStart + retGroupW;

    // Pass 1: Background fills and borders
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.22);

    doc.setFillColor(228, 239, 233);
    doc.rect(xNo, startY, colWidths.no, totalHeaderH, 'FD');
    doc.rect(xNisn, startY, colWidths.nisn, totalHeaderH, 'FD');
    doc.rect(xName, startY, colWidths.studentName, totalHeaderH, 'FD');

    doc.setFillColor(220, 236, 229);
    doc.rect(xPickStart, startY, pickGroupW, groupH, 'FD');
    doc.setFillColor(232, 240, 248);
    doc.rect(xRetStart, startY, retGroupW, groupH, 'FD');

    let cx = xPickStart;
    doc.setFillColor(241, 245, 249);
    [colWidths.pickupDate, colWidths.pickupPerson, colWidths.pickupSig].forEach((w) => {
      doc.rect(cx, startY + groupH, w, subH, 'FD');
      cx += w;
    });

    cx = xRetStart;
    [colWidths.returnDate, colWidths.returnReceiver, colWidths.returnSig].forEach((w) => {
      doc.rect(cx, startY + groupH, w, subH, 'FD');
      cx += w;
    });

    doc.setFillColor(228, 239, 233);
    doc.rect(xNotes, startY, colWidths.notes, totalHeaderH, 'FD');

    // Pass 2: Header text
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(chosenPreset.headerGroupFont);
    doc.setTextColor(15, 23, 42);

    const midY = startY + totalHeaderH / 2 + 0.9;
    doc.text('No', xNo + colWidths.no / 2, midY, { align: 'center' });
    doc.text('NISN', xNisn + colWidths.nisn / 2, midY, { align: 'center' });
    doc.text('Nama Peserta Didik', xName + 1.8, midY);

    doc.text(
      'PENGAMBILAN RAPORT (ORTU / WALI)',
      xPickStart + pickGroupW / 2,
      startY + groupH * 0.7,
      { align: 'center' }
    );
    doc.text(
      'PENERIMAAN / PENGEMBALIAN RAPORT',
      xRetStart + retGroupW / 2,
      startY + groupH * 0.7,
      { align: 'center' }
    );
    doc.text('Ket', xNotes + colWidths.notes / 2, midY, { align: 'center' });

    doc.setFontSize(chosenPreset.headerSubFont);
    const subY = startY + groupH + subH * 0.7;
    let sx = xPickStart;
    doc.text('Tgl Ambil', sx + colWidths.pickupDate / 2, subY, { align: 'center' });
    sx += colWidths.pickupDate;
    doc.text('Nama Pengambil', sx + 1.8, subY);
    sx += colWidths.pickupPerson;
    doc.text('Tanda Tangan', sx + colWidths.pickupSig / 2, subY, { align: 'center' });

    sx = xRetStart;
    doc.text('Tgl Terima', sx + colWidths.returnDate / 2, subY, { align: 'center' });
    sx += colWidths.returnDate;
    doc.text('Nama Penerima', sx + 1.8, subY);
    sx += colWidths.returnReceiver;
    doc.text('Tanda Tangan', sx + colWidths.returnSig / 2, subY, { align: 'center' });

    return startY + totalHeaderH;
  };

  y = drawTableHeader(y);

  const colOrder: Array<keyof typeof colWidths> = [
    'no',
    'nisn',
    'studentName',
    'pickupDate',
    'pickupPerson',
    'pickupSig',
    'returnDate',
    'returnReceiver',
    'returnSig',
    'notes',
  ];

  // Student Rows (guaranteed 1 page, zero doc.addPage)
  record.entries.forEach((entry, index) => {
    const measured = layout.measuredRows[index];
    const rowH = measured.rowH;

    // Pass 1: Background & grid
    const isEven = index % 2 === 1;
    let cx = marginX;
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.18);
    colOrder.forEach((key) => {
      const w = colWidths[key];
      if (isEven) {
        doc.setFillColor(249, 250, 251);
      } else {
        doc.setFillColor(255, 255, 255);
      }
      doc.rect(cx, y, w, rowH, 'FD');
      cx += w;
    });

    // Pass 2: Row Text
    doc.setTextColor(15, 23, 42);
    const blockH = (measured.maxLines - 1) * effectiveBodyLineStep + effectiveBodyFont * 0.35;
    const textY = y + Math.max(effectiveBodyFont * 0.4 + 0.6, (rowH - blockH) / 2 + effectiveBodyFont * 0.32);
    cx = marginX;

    // No
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(effectiveSubCellFont);
    doc.text(String(index + 1), cx + colWidths.no / 2, textY, { align: 'center' });
    cx += colWidths.no;

    // NISN
    doc.text(entry.nisn || '-', cx + colWidths.nisn / 2, textY, { align: 'center' });
    cx += colWidths.nisn;

    // Student Name
    doc.setFontSize(effectiveBodyFont);
    doc.setFont('helvetica', 'bold');
    doc.text(measured.nameLines, cx + 1.5, textY, {
      lineHeightFactor: effectiveBodyLineStep / Math.max(1, effectiveBodyFont * 0.3528),
    });
    doc.setFont('helvetica', 'normal');
    cx += colWidths.studentName;

    // Pickup Date
    doc.setFontSize(effectiveSubCellFont);
    if (entry.pickupStatus === 'Sudah Diambil' && entry.pickupDate) {
      doc.text(formatShortDate(entry.pickupDate), cx + colWidths.pickupDate / 2, textY, {
        align: 'center',
      });
    }
    cx += colWidths.pickupDate;

    // Pickup Person
    if (measured.pickLines.length > 0) {
      doc.text(measured.pickLines, cx + 1.5, textY);
    }
    cx += colWidths.pickupPerson;

    // Pickup Signature (zig-zag)
    const sigXPick = index % 2 === 0 ? cx + 1.5 : cx + colWidths.pickupSig / 2;
    doc.setFontSize(Math.max(4.6, effectiveSubCellFont - 0.3));
    doc.setTextColor(100, 116, 139);
    doc.text(`${index + 1}. ......`, sigXPick, textY);
    doc.setTextColor(15, 23, 42);
    cx += colWidths.pickupSig;

    // Return Date
    doc.setFontSize(effectiveSubCellFont);
    if (entry.returnStatus === 'Sudah Diterima' && entry.returnDate) {
      doc.text(formatShortDate(entry.returnDate), cx + colWidths.returnDate / 2, textY, {
        align: 'center',
      });
    }
    cx += colWidths.returnDate;

    // Return Receiver
    if (measured.retLines.length > 0) {
      doc.text(measured.retLines, cx + 1.5, textY);
    }
    cx += colWidths.returnReceiver;

    // Return Signature (zig-zag)
    const sigXRet = index % 2 === 0 ? cx + 1.5 : cx + colWidths.returnSig / 2;
    doc.setFontSize(Math.max(4.6, effectiveSubCellFont - 0.3));
    doc.setTextColor(100, 116, 139);
    doc.text(`${index + 1}. ......`, sigXRet, textY);
    doc.setTextColor(15, 23, 42);
    cx += colWidths.returnSig;

    // Notes
    if (measured.noteLines.length > 0) {
      doc.setFontSize(Math.max(4.6, effectiveSubCellFont - 0.2));
      doc.text(measured.noteLines, cx + 1.3, textY);
    }

    y += rowH;
  });

  // Footer & Signatures block (all kept on the same single page)
  y += chosenPreset.gapBeforeSig;

  if (layout.noteBlock.length > 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(Math.max(6.2, chosenPreset.sigFont - 0.8));
    doc.setTextColor(71, 85, 105);
    doc.text(layout.noteBlock, marginX, y);
    y += layout.noteBlock.length * (chosenPreset.sigStep * 0.9) + 1.5;
  }

  const leftSigX = marginX + 26;
  const rightSigX = pageWidth - marginX - 66;
  const dateLabel = formatReceiptIndoDate(record.scheduledPickupDate);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(chosenPreset.sigFont);
  doc.setTextColor(15, 23, 42);

  doc.text('Mengetahui,', leftSigX, y);
  doc.text('Kepala Madrasah,', leftSigX, y + chosenPreset.sigStep);

  doc.text(`${signaturePlace}, ${dateLabel}`, rightSigX, y);
  doc.text(`Wali Kelas ${record.className},`, rightSigX, y + chosenPreset.sigStep);

  const sigNameY = Math.min(pageHeight - chosenPreset.bottomMargin, y + chosenPreset.sigStep + effectiveSigBlankGap);
  doc.setFont('helvetica', 'bold');
  doc.text(headmasterName, leftSigX, sigNameY);
  doc.text(record.homeroomTeacherName || 'Wali Kelas', rightSigX, sigNameY);

  const safeClass = (record.className || 'Kelas').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeSem = record.semester || 'Ganjil';
  const fileName = `Daftar_Pengambilan_Penerimaan_Raport_${safeClass}_${safeSem}.pdf`;
  doc.save(fileName);
}

export function exportReportCardHandoverExcel(
  record: ReportCardHandoverRecord,
  madrasahIdentity?: MadrasahIdentity | null
): void {
  const rows = record.entries.map((e, idx) => ({
    No: idx + 1,
    NISN: e.nisn || '-',
    'Nama Siswa': e.studentName,
    'Status Pengambilan': e.pickupStatus === 'Sudah Diambil' ? 'Sudah Diambil' : '',
    'Tanggal Ambil': e.pickupDate || '',
    'Nama Pengambil (Ortu/Wali)': e.pickupPersonName || '',
    Hubungan: e.pickupRelation || '',
    'Status Penerimaan / Kembali': e.returnStatus === 'Sudah Diterima' ? 'Sudah Diterima' : '',
    'Tanggal Terima': e.returnDate || '',
    'Nama Penerima / Penyerah': e.returnReceiverName || '',
    Keterangan: e.notes || '',
  }));

  const summaryRows = [
    { Keterangan: 'Judul Daftar', Nilai: record.title },
    { Keterangan: 'Madrasah', Nilai: madrasahIdentity?.namaMadrasah || 'Lentera Madrasah' },
    { Keterangan: 'Kelas / Rombel', Nilai: record.className },
    { Keterangan: 'Semester', Nilai: record.semester },
    { Keterangan: 'Tahun Ajaran', Nilai: record.academicYear },
    { Keterangan: 'Jadwal Pengambilan', Nilai: record.scheduledPickupDate },
    { Keterangan: 'Jadwal Penerimaan / Kembali', Nilai: record.scheduledReturnDate || '-' },
    { Keterangan: 'Wali Kelas', Nilai: record.homeroomTeacherName },
    { Keterangan: 'Total Siswa', Nilai: record.entryCount },
    { Keterangan: 'Sudah Diambil', Nilai: record.pickedUpCount },
    { Keterangan: 'Belum Diambil', Nilai: Math.max(0, record.entryCount - record.pickedUpCount) },
    { Keterangan: 'Sudah Diterima Kembali', Nilai: record.returnedCount },
    {
      Keterangan: 'Belum Dikembalikan',
      Nilai: Math.max(0, record.entryCount - record.returnedCount),
    },
  ];

  const wb = XLSX.utils.book_new();
  const wsList = XLSX.utils.json_to_sheet(rows);
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);

  XLSX.utils.book_append_sheet(wb, wsList, 'Daftar Raport');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Kelas');

  const safeClass = (record.className || 'Kelas').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Daftar_Raport_${safeClass}_${record.semester}_${record.academicYear.replace(
    /[^a-zA-Z0-9]/g,
    '_'
  )}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
