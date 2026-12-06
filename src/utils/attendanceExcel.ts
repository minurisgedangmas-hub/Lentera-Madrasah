import * as XLSX from 'xlsx';
import { AttendanceRecord, StudentRecord } from '../types/school';

export function exportMonthlyAttendanceToExcel(input: {
  students: StudentRecord[];
  attendance: AttendanceRecord[];
  yearMonth: string; // e.g. '2026-12'
  className: string;
  madrasahName?: string;
}) {
  const [yStr, mStr] = input.yearMonth.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || (new Date().getMonth() + 1);
  const daysInMonth = new Date(year, month, 0).getDate();

  // Map attendance by studentId and date string ('YYYY-MM-DD')
  const attMap = new Map<string, string>(); // key: `${studentId}_${date}` -> status
  for (const rec of input.attendance) {
    if (rec.date && rec.date.startsWith(input.yearMonth)) {
      const code =
        rec.status === 'Hadir'
          ? 'H'
          : rec.status === 'Izin'
          ? 'I'
          : rec.status === 'Sakit'
          ? 'S'
          : rec.status === 'Alpha'
          ? 'A'
          : '-';
      attMap.set(`${rec.studentId}_${rec.date}`, code);
    }
  }

  const rows = input.students.map((stu, idx) => {
    const rowObj: Record<string, string | number> = {
      'No.': idx + 1,
      'NISN': stu.nisn || '-',
      'Nama Siswa': stu.fullName,
    };

    let countH = 0;
    let countI = 0;
    let countS = 0;
    let countA = 0;
    let recordedDays = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dd = String(day).padStart(2, '0');
      const dateStr = `${input.yearMonth}-${dd}`;
      const code = attMap.get(`${stu.id}_${dateStr}`) || '-';
      rowObj[`Tgl ${dd}`] = code;

      if (code === 'H') countH++;
      else if (code === 'I') countI++;
      else if (code === 'S') countS++;
      else if (code === 'A') countA++;

      if (code !== '-') recordedDays++;
    }

    const pct = recordedDays > 0 ? Math.round((countH / recordedDays) * 100) : 0;

    rowObj['Total Hadir (H)'] = countH;
    rowObj['Total Izin (I)'] = countI;
    rowObj['Total Sakit (S)'] = countS;
    rowObj['Total Alpha (A)'] = countA;
    rowObj['Kehadiran (%)'] = `${pct}%`;

    return rowObj;
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);

  const colWidths = [{ wch: 6 }, { wch: 16 }, { wch: 28 }];
  for (let day = 1; day <= daysInMonth; day++) {
    colWidths.push({ wch: 7 });
  }
  colWidths.push({ wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 });
  ws['!cols'] = colWidths;

  const monthNames = [
    '',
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
  const monthName = monthNames[month] || input.yearMonth;
  const sheetName = `Rekap_${monthName}_${year}`.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const safeBrand = (input.madrasahName || 'Madrasah')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 24);
  const safeClass = input.className
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 20);

  XLSX.writeFile(wb, `Rekap_Absensi_${safeClass}_${monthName}_${year}_${safeBrand}.xlsx`);
}
