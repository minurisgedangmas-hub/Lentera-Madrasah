import { jsPDF } from 'jspdf';

const INDONESIAN_MONTHS = [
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

export function formatReceiptIndoDate(isoDate: string): string {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(isoDate)) return isoDate || '-';
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${d} ${INDONESIAN_MONTHS[(m - 1) % 12]} ${y}`;
}

export function formatReceiptRupiahNumber(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(safe);
}

const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function convertBelowThousand(n: number): string {
  if (n < 12) return SATUAN[n];
  if (n < 20) return `${SATUAN[n - 10]} Belas`;
  if (n < 100) {
    const puluh = Math.floor(n / 10);
    const sisa = n % 10;
    return `${SATUAN[puluh]} Puluh${sisa ? ` ${SATUAN[sisa]}` : ''}`;
  }
  const ratus = Math.floor(n / 100);
  const sisa = n % 100;
  const prefix = ratus === 1 ? 'Seratus' : `${SATUAN[ratus]} Ratus`;
  return `${prefix}${sisa ? ` ${convertBelowThousand(sisa)}` : ''}`;
}

function convertIntegerToWords(n: number): string {
  if (n === 0) return 'Nol';
  if (n < 1000) return convertBelowThousand(n);

  const scales: Array<{ divisor: number; label: string; onePrefix?: string }> = [
    { divisor: 1_000_000_000_000, label: 'Triliun' },
    { divisor: 1_000_000_000, label: 'Miliar' },
    { divisor: 1_000_000, label: 'Juta' },
    { divisor: 1_000, label: 'Ribu', onePrefix: 'Seribu' },
  ];

  for (const scale of scales) {
    if (n >= scale.divisor) {
      const head = Math.floor(n / scale.divisor);
      const tail = n % scale.divisor;
      const headWords =
        head === 1 && scale.onePrefix
          ? scale.onePrefix
          : `${convertIntegerToWords(head)} ${scale.label}`;
      return `${headWords}${tail ? ` ${convertIntegerToWords(tail)}` : ''}`;
    }
  }
  return '';
}

export function terbilangRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  if (safe === 0) return 'Nol Rupiah';
  return `${convertIntegerToWords(safe)} Rupiah`;
}

export interface ReceiptFormData {
  nomorKode: string;
  nomorBukti: string;
  sudahTerimaDari: string;
  namaSatuanPendidikan: string;
  desaKecamatan: string;
  kabupaten: string;
  provinsi: string;
  jumlahUang: number;
  terbilang: string;
  untukPembayaran: string;
  sumberDana: string;
  penerimaUang: string;
  tanggalLunas: string;
  namaKepala: string;
  namaBendahara: string;
}

export function formatNomorKodeTwoLines(rawCode: string): [string] | [string, string] {
  const code = (rawCode || '').trim();
  if (!code) return ['-'];
  if (code.length <= 26) return [code];

  const slashIndices: number[] = [];
  for (let i = 0; i < code.length - 1; i += 1) {
    if (code[i] === '/') slashIndices.push(i);
  }

  if (slashIndices.length > 0) {
    const targetSplit = Math.round(code.length * 0.58);
    let bestIdx = slashIndices[0];
    let bestScore = Math.abs(bestIdx + 1 - targetSplit);
    for (const idx of slashIndices) {
      const score = Math.abs(idx + 1 - targetSplit);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
    const line1 = code.slice(0, bestIdx + 1);
    const line2 = code.slice(bestIdx + 1);
    if (line1 && line2) return [line1, line2];
  }

  const mid = Math.ceil(code.length / 2);
  return [code.slice(0, mid), code.slice(mid)];
}

function fitNomorKodeForPdf(
  doc: jsPDF,
  rawCode: string,
  maxW: number
): { lines: string[]; fontSize: number } {
  const code = (rawCode || '-').trim() || '-';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  if (doc.getTextWidth(code) <= maxW) {
    return { lines: [code], fontSize: 9.5 };
  }

  // Try slash-boundary splits first across comfortable readable font sizes
  const slashSplits: Array<[string, string]> = [];
  for (let i = 0; i < code.length - 1; i += 1) {
    if (code[i] === '/') {
      const part1 = code.slice(0, i + 1);
      const part2 = code.slice(i + 1);
      if (part1 && part2) slashSplits.push([part1, part2]);
    }
  }

  // Prefer splits where line 1 and line 2 are balanced
  slashSplits.sort(
    (a, b) => Math.max(a[0].length, a[1].length) - Math.max(b[0].length, b[1].length)
  );

  for (let size = 9.5; size >= 6.75; size -= 0.25) {
    doc.setFontSize(size);
    for (const [l1, l2] of slashSplits) {
      if (doc.getTextWidth(l1) <= maxW && doc.getTextWidth(l2) <= maxW) {
        return { lines: [l1, l2], fontSize: size };
      }
    }
    const wrapped = doc.splitTextToSize(code, maxW) as string[];
    if (wrapped.length <= 2) {
      return { lines: wrapped, fontSize: size };
    }
  }

  doc.setFontSize(6.75);
  const fallback = formatNomorKodeTwoLines(code);
  return { lines: fallback, fontSize: 6.75 };
}

export function downloadReceiptPdf(data: ReceiptFormData): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  // Outer receipt rectangle matching the sample PDF proportions on A4 portrait
  const boxX = 20;
  const boxY = 30;
  const boxW = 170;
  const boxPaddingX = 8;

  // Compute dynamic height gracefully while keeping crisp sample proportions (min 156mm)
  const contentLeft = boxX + boxPaddingX;
  const colonX = contentLeft + 44;
  const valueX = colonX + 3.5;
  const valueMaxW = boxX + boxW - boxPaddingX - valueX;

  const rightMetaLabelX = boxX + 78;
  const rightMetaColonX = rightMetaLabelX + 21;
  const rightMetaValX = rightMetaColonX + 2.5;
  const rightMetaMaxW = boxX + boxW - boxPaddingX - rightMetaValX;

  // Title
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('KUITANSI/BUKTI PEMBAYARAN', boxX + boxW / 2, boxY + 9, { align: 'center' });

  // Top-right metadata: Nomor Kode (max 2 lines) & Nomor Bukti
  let y = boxY + 17;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Nomor Kode', rightMetaLabelX, y);
  doc.text(':', rightMetaColonX, y);

  const fittedKode = fitNomorKodeForPdf(doc, data.nomorKode || '-', rightMetaMaxW);
  doc.setFontSize(fittedKode.fontSize);
  doc.text(fittedKode.lines, rightMetaValX, y);
  const kodeLineHeight = fittedKode.fontSize <= 8 ? 3.9 : 4.4;
  y += Math.max(1, fittedKode.lines.length) * kodeLineHeight + 1.5;

  doc.setFontSize(9.5);
  const buktiLines = doc.splitTextToSize(data.nomorBukti || '-', rightMetaMaxW);
  doc.text('Nomor Bukti', rightMetaLabelX, y);
  doc.text(':', rightMetaColonX, y);
  doc.text(buktiLines, rightMetaValX, y);
  y += Math.max(1, buktiLines.length) * 4.5 + 8;

  // Main detail rows
  const detailRows: Array<{
    label: string;
    value: string;
    style?: 'normal' | 'bold' | 'bolditalic';
    extraBottomGap?: number;
  }> = [
    { label: 'Sudah terima dari', value: data.sudahTerimaDari || '-' },
    { label: 'Nama Satuan Pendidikan', value: data.namaSatuanPendidikan || '-' },
    { label: 'Desa/Kecamatan', value: data.desaKecamatan || '-' },
    { label: 'Kabupaten', value: data.kabupaten || '-' },
    { label: 'Provinsi', value: data.provinsi || '-' },
    {
      label: 'Jumlah uang',
      value: `Rp. ${formatReceiptRupiahNumber(data.jumlahUang)}`,
      style: 'bold',
    },
    {
      label: 'Terbilang',
      value: data.terbilang || terbilangRupiah(data.jumlahUang),
      style: 'bolditalic',
    },
    {
      label: 'Untuk pembayaran',
      value: data.untukPembayaran || '-',
      extraBottomGap: 4.5,
    },
    {
      label: 'Sumber Dana',
      value: data.sumberDana || '-',
    },
  ];

  for (const row of detailRows) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(row.label, contentLeft, y);
    doc.text(':', colonX, y);

    doc.setFont('helvetica', row.style || 'normal');
    const lines = doc.splitTextToSize(row.value, valueMaxW);
    doc.text(lines, valueX, y);
    y += Math.max(1, lines.length) * 4.7 + 0.8 + (row.extraBottomGap || 0);
  }

  // Right-side "Penerima Uang" block aligned with Nomor Kode & Bendahara column
  const leftSigX = contentLeft + 14;
  const rightSigX = boxX + 94;
  const rightSigMaxW = boxX + boxW - boxPaddingX - rightSigX;

  y += 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Penerima Uang', rightSigX, y);
  y += 18;

  doc.setFont('helvetica', 'bold');
  const penerimaText = data.penerimaUang || '-';
  doc.text(penerimaText, rightSigX, y, { maxWidth: rightSigMaxW });
  const penerimaW = Math.min(doc.getTextWidth(penerimaText), rightSigMaxW);
  doc.setLineWidth(0.3);
  doc.setDrawColor(15, 23, 42);
  doc.line(rightSigX, y + 0.8, rightSigX + penerimaW, y + 0.8);

  // Bottom 2-column signature section: Kepala (left) and Lunas dibayar + Bendahara (right)
  y += 14;
  const satuanPendidikan = data.namaSatuanPendidikan || 'Madrasah Ibtidaiyah';
  const lunasDateLabel = `Lunas dibayar tanggal, ${formatReceiptIndoDate(data.tanggalLunas)}`;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const lunasLines = doc.splitTextToSize(lunasDateLabel, rightSigMaxW);
  doc.text(lunasLines, rightSigX, y);
  y += Math.max(1, lunasLines.length) * 4.5 + 0.3;

  doc.text('Kepala', leftSigX, y);
  doc.text('Bendahara', rightSigX, y);
  y += 4.5;

  const leftOrgLines = doc.splitTextToSize(satuanPendidikan, 68);
  const rightOrgLines = doc.splitTextToSize(satuanPendidikan, rightSigMaxW);
  doc.text(leftOrgLines, leftSigX, y);
  doc.text(rightOrgLines, rightSigX, y);

  y += Math.max(leftOrgLines.length, rightOrgLines.length) * 4.5 + 18;

  doc.setFont('helvetica', 'bold');
  const kepalaText = data.namaKepala || '-';
  doc.text(kepalaText, leftSigX, y);
  const kepalaW = doc.getTextWidth(kepalaText);
  doc.line(leftSigX, y + 0.8, leftSigX + kepalaW, y + 0.8);

  const bendaharaText = data.namaBendahara || '-';
  doc.text(bendaharaText, rightSigX, y, { maxWidth: rightSigMaxW });

  const boxHeight = Math.max(156, y + 12 - boxY);

  // Draw crisp black border rectangle around the receipt
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.rect(boxX, boxY, boxW, boxHeight);

  const safeBukti = (data.nomorBukti || 'Kwitansi').replace(/[^a-zA-Z0-9._-]+/g, '_');
  doc.save(`Kwitansi_${safeBukti}.pdf`);
}
