export interface IndonesiaHolidayInfo {
  isoDate: string;
  isSunday: boolean;
  isNationalHoliday: boolean;
  isHoliday: boolean;
  nationalHolidayName: string | null;
  dayName: string;
  title: string;
  description: string;
}

const FIXED_NATIONAL_HOLIDAYS: Record<string, string> = {
  '01-01': 'Tahun Baru Masehi',
  '05-01': 'Hari Buruh Internasional',
  '06-01': 'Hari Lahir Pancasila',
  '08-17': 'Hari Kemerdekaan Republik Indonesia (HUT RI)',
  '12-25': 'Hari Raya Natal',
};

// Official Indonesian National Holidays (SKB 3 Menteri RI) for 2025–2028
const VARIABLE_NATIONAL_HOLIDAYS: Record<string, string> = {
  // 2025
  '2025-01-27': 'Isra Mikraj Nabi Muhammad SAW',
  '2025-01-29': 'Tahun Baru Imlek 2576 Kongzili',
  '2025-03-29': 'Hari Suci Nyepi (Tahun Baru Saka 1947)',
  '2025-03-31': 'Hari Raya Idulfitri 1446 Hijriah',
  '2025-04-01': 'Hari Raya Idulfitri 1446 Hijriah (Hari Kedua)',
  '2025-04-18': 'Wafat Yesus Kristus',
  '2025-04-20': 'Kebangkitan Yesus Kristus (Paskah)',
  '2025-05-12': 'Hari Raya Waisak 2569 BE',
  '2025-05-29': 'Kenaikan Yesus Kristus',
  '2025-06-06': 'Hari Raya Iduladha 1446 Hijriah',
  '2025-06-27': '1 Muharam Tahun Baru Islam 1447 Hijriah',
  '2025-09-05': 'Maulid Nabi Muhammad SAW',

  // 2026
  '2026-01-16': 'Isra Mikraj Nabi Muhammad SAW',
  '2026-02-17': 'Tahun Baru Imlek 2577 Kongzili',
  '2026-03-19': 'Hari Suci Nyepi (Tahun Baru Saka 1948)',
  '2026-03-21': 'Hari Raya Idulfitri 1447 Hijriah',
  '2026-03-22': 'Hari Raya Idulfitri 1447 Hijriah (Hari Kedua)',
  '2026-04-03': 'Wafat Yesus Kristus',
  '2026-04-05': 'Kebangkitan Yesus Kristus (Paskah)',
  '2026-05-14': 'Kenaikan Yesus Kristus',
  '2026-05-27': 'Hari Raya Iduladha 1447 Hijriah',
  '2026-05-31': 'Hari Raya Waisak 2570 BE',
  '2026-06-16': '1 Muharam Tahun Baru Islam 1448 Hijriah',
  '2026-08-25': 'Maulid Nabi Muhammad SAW',

  // 2027
  '2027-01-05': 'Isra Mikraj Nabi Muhammad SAW (1448 H)',
  '2027-02-06': 'Tahun Baru Imlek 2578 Kongzili',
  '2027-03-09': 'Hari Suci Nyepi (Tahun Baru Saka 1949)',
  '2027-03-10': 'Hari Raya Idulfitri 1448 Hijriah',
  '2027-03-11': 'Hari Raya Idulfitri 1448 Hijriah (Hari Kedua)',
  '2027-03-26': 'Wafat Yesus Kristus',
  '2027-03-28': 'Kebangkitan Yesus Kristus (Paskah)',
  '2027-05-06': 'Kenaikan Yesus Kristus',
  '2027-05-17': 'Hari Raya Iduladha 1448 Hijriah',
  '2027-05-20': 'Hari Raya Waisak 2571 BE',
  '2027-06-06': '1 Muharam Tahun Baru Islam 1449 Hijriah',
  '2027-08-14': 'Maulid Nabi Muhammad SAW',
  '2027-12-26': 'Isra Mikraj Nabi Muhammad SAW (1449 H)',

  // 2028
  '2028-01-26': 'Tahun Baru Imlek 2579 Kongzili',
  '2028-02-27': 'Hari Raya Idulfitri 1449 Hijriah',
  '2028-02-28': 'Hari Raya Idulfitri 1449 Hijriah (Hari Kedua)',
  '2028-03-26': 'Hari Suci Nyepi (Tahun Baru Saka 1950)',
  '2028-04-14': 'Wafat Yesus Kristus',
  '2028-04-16': 'Kebangkitan Yesus Kristus (Paskah)',
  '2028-05-05': 'Hari Raya Iduladha 1449 Hijriah',
  '2028-05-09': 'Hari Raya Waisak 2572 BE',
  '2028-05-25': '1 Muharam Tahun Baru Islam 1450 Hijriah & Kenaikan Yesus Kristus',
  '2028-08-03': 'Maulid Nabi Muhammad SAW',
  '2028-12-14': 'Isra Mikraj Nabi Muhammad SAW',
};

const DAY_NAMES_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function detectIndonesiaHoliday(isoDate: string): IndonesiaHolidayInfo {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return {
      isoDate: isoDate || '',
      isSunday: false,
      isNationalHoliday: false,
      isHoliday: false,
      nationalHolidayName: null,
      dayName: '-',
      title: '',
      description: '',
    };
  }

  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dayIdx = dt.getDay();
  const dayName = DAY_NAMES_ID[dayIdx] || '-';
  const isSunday = dayIdx === 0;

  const mmdd = isoDate.slice(5);
  const nationalHolidayName =
    VARIABLE_NATIONAL_HOLIDAYS[isoDate] || FIXED_NATIONAL_HOLIDAYS[mmdd] || null;
  const isNationalHoliday = Boolean(nationalHolidayName);
  const isHoliday = isSunday || isNationalHoliday;

  let title = '';
  let description = '';

  if (isSunday && isNationalHoliday) {
    title = `Hari Minggu & Libur Nasional (${nationalHolidayName})`;
    description = `Tanggal ini bertepatan dengan hari Minggu dan Hari Libur Nasional "${nationalHolidayName}". Tidak ada kegiatan belajar mengajar (KBM) reguler.`;
  } else if (isNationalHoliday) {
    title = `Hari Libur Nasional: ${nationalHolidayName}`;
    description = `Tanggal ini ditetapkan sebagai Hari Libur Nasional (${nationalHolidayName}). Absensi reguler diliburkan kecuali ada kegiatan khusus madrasah.`;
  } else if (isSunday) {
    title = 'Hari Libur Akhir Pekan (Hari Minggu)';
    description = 'Hari Minggu merupakan hari libur akhir pekan madrasah. Tidak ada absensi KBM reguler pada hari ini.';
  }

  return {
    isoDate,
    isSunday,
    isNationalHoliday,
    isHoliday,
    nationalHolidayName,
    dayName,
    title,
    description,
  };
}

export interface MonthlyHolidaySummary {
  yearMonth: string;
  sundays: string[];
  nationalHolidays: Array<{ isoDate: string; name: string; dayName: string }>;
  effectiveSchoolDays: number;
  totalDaysInMonth: number;
}

export function getMonthlyHolidaySummary(yearMonth: string): MonthlyHolidaySummary {
  if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
    return {
      yearMonth,
      sundays: [],
      nationalHolidays: [],
      effectiveSchoolDays: 0,
      totalDaysInMonth: 0,
    };
  }

  const [year, month] = yearMonth.split('-').map(Number);
  const totalDaysInMonth = new Date(year, month, 0).getDate();
  const sundays: string[] = [];
  const nationalHolidays: Array<{ isoDate: string; name: string; dayName: string }> = [];
  let effectiveSchoolDays = 0;

  for (let day = 1; day <= totalDaysInMonth; day += 1) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const info = detectIndonesiaHoliday(iso);
    if (info.isSunday) sundays.push(iso);
    if (info.isNationalHoliday && info.nationalHolidayName) {
      nationalHolidays.push({
        isoDate: iso,
        name: info.nationalHolidayName,
        dayName: info.dayName,
      });
    }
    if (!info.isHoliday) {
      effectiveSchoolDays += 1;
    }
  }

  return {
    yearMonth,
    sundays,
    nationalHolidays,
    effectiveSchoolDays,
    totalDaysInMonth,
  };
}
