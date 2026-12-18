import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DATE_PATTERN,
  ID_PATTERN,
  LIMITS,
  clampString,
  makeDocId,
  sanitizeIdToken,
} from '../lib/validation';
import {
  ReportCardHandoverEntry,
  ReportCardHandoverRecord,
  ReportCardPickupRelation,
  ReportCardSemester,
} from '../types/school';

const ALLOWED_RELATIONS: ReportCardPickupRelation[] = [
  '',
  'Ayah',
  'Ibu',
  'Wali',
  'Siswa',
  'Saudara',
];

function normalizeEntries(entries: ReportCardHandoverEntry[]): ReportCardHandoverEntry[] {
  return entries.slice(0, LIMITS.RAPORT_ENTRIES_MAX).map((entry, idx) => {
    const cleanStudentId = ID_PATTERN.test(entry.studentId || '')
      ? entry.studentId
      : sanitizeIdToken(entry.studentId || `manual_${idx + 1}`, `manual_${idx + 1}`);
    const cleanStudentName = clampString(entry.studentName || `Siswa ${idx + 1}`, LIMITS.DISPLAY_NAME_MAX);
    const pickupStatus = entry.pickupStatus === 'Sudah Diambil' ? 'Sudah Diambil' : 'Belum Diambil';
    const rawPickupDate = (entry.pickupDate || '').trim();
    const pickupDate = DATE_PATTERN.test(rawPickupDate) ? rawPickupDate : '';
    const pickupPersonName = clampString(entry.pickupPersonName || '', LIMITS.RAPORT_PERSON_MAX);
    const pickupRelation: ReportCardPickupRelation = ALLOWED_RELATIONS.includes(entry.pickupRelation)
      ? entry.pickupRelation
      : '';

    const returnStatus = entry.returnStatus === 'Sudah Diterima' ? 'Sudah Diterima' : 'Belum Dikembalikan';
    const rawReturnDate = (entry.returnDate || '').trim();
    const returnDate = DATE_PATTERN.test(rawReturnDate) ? rawReturnDate : '';
    const returnReceiverName = clampString(entry.returnReceiverName || '', LIMITS.RAPORT_PERSON_MAX);

    return {
      studentId: cleanStudentId,
      nisn: clampString(entry.nisn || '', LIMITS.NISN_MAX),
      studentName: cleanStudentName || `Siswa ${idx + 1}`,
      pickupStatus,
      pickupDate,
      pickupPersonName,
      pickupRelation,
      returnStatus,
      returnDate,
      returnReceiverName,
      notes: clampString(entry.notes || '', LIMITS.RAPORT_ENTRY_NOTES_MAX),
    };
  });
}

export async function saveReportCardHandover(
  input: {
    id?: string;
    title: string;
    classId: string;
    className: string;
    semester: ReportCardSemester;
    academicYear: string;
    scheduledPickupDate: string;
    scheduledReturnDate: string;
    homeroomTeacherUid: string;
    homeroomTeacherName: string;
    headmasterName: string;
    signaturePlace: string;
    notes: string;
    teacherUids: string[];
    entries: ReportCardHandoverEntry[];
  },
  actorUid: string,
  actorName: string
): Promise<string> {
  if (!ID_PATTERN.test(actorUid)) {
    throw new Error('Identitas pengguna tidak valid.');
  }
  if (!ID_PATTERN.test(input.classId)) {
    throw new Error('Kelas belum dipilih atau tidak valid.');
  }

  const title = clampString(input.title, LIMITS.RAPORT_TITLE_MAX);
  if (title.length < 2) {
    throw new Error('Judul daftar pengambilan & penerimaan Raport wajib diisi.');
  }

  const className = clampString(input.className || 'MI', LIMITS.CLASS_NAME_MAX);
  const semester: ReportCardSemester = input.semester === 'Genap' ? 'Genap' : 'Ganjil';
  const academicYear = clampString(input.academicYear || '2026/2027', LIMITS.ACADEMIC_YEAR_MAX);
  if (academicYear.length < 4) {
    throw new Error('Tahun ajaran wajib diisi (minimal 4 karakter).');
  }

  const scheduledPickupDate = input.scheduledPickupDate.trim();
  if (!DATE_PATTERN.test(scheduledPickupDate)) {
    throw new Error('Tanggal jadwal pengambilan Raport harus berformat YYYY-MM-DD.');
  }

  const rawReturnSched = (input.scheduledReturnDate || '').trim();
  if (rawReturnSched && !DATE_PATTERN.test(rawReturnSched)) {
    throw new Error('Tanggal jadwal pengembalian Raport harus berformat YYYY-MM-DD.');
  }

  const homeroomTeacherUid = clampString(input.homeroomTeacherUid || '', LIMITS.ID_MAX);
  const homeroomTeacherName = clampString(
    input.homeroomTeacherName || actorName || 'Wali Kelas',
    LIMITS.DISPLAY_NAME_MAX
  );
  const headmasterName = clampString(input.headmasterName || '', LIMITS.HEADMASTER_MAX);
  const signaturePlace = clampString(input.signaturePlace || '', LIMITS.RAPORT_PLACE_MAX);
  const notes = clampString(input.notes || '', LIMITS.RAPORT_NOTES_MAX);

  const uniqueTeacherUids = Array.from(
    new Set(
      [...input.teacherUids, homeroomTeacherUid, actorUid].filter(
        (uid) => uid && ID_PATTERN.test(uid)
      )
    )
  ).slice(0, LIMITS.TEACHER_UIDS_MAX);

  const normalizedEntries = normalizeEntries(input.entries);
  if (normalizedEntries.length === 0) {
    throw new Error('Minimal harus terdapat 1 siswa pada daftar pengambilan & penerimaan Raport.');
  }

  const entryCount = normalizedEntries.length;
  const pickedUpCount = normalizedEntries.filter((e) => e.pickupStatus === 'Sudah Diambil').length;
  const returnedCount = normalizedEntries.filter((e) => e.returnStatus === 'Sudah Diterima').length;

  const targetId = input.id && ID_PATTERN.test(input.id) ? input.id : makeDocId('raport');
  const docRef = doc(db, 'reportCardHandovers', targetId);

  try {
    const existing = input.id ? await getDoc(docRef) : null;
    if (existing && existing.exists()) {
      await updateDoc(docRef, {
        title,
        semester,
        academicYear,
        scheduledPickupDate,
        scheduledReturnDate: rawReturnSched,
        homeroomTeacherUid,
        homeroomTeacherName,
        headmasterName,
        signaturePlace,
        notes,
        teacherUids: uniqueTeacherUids,
        entryCount,
        pickedUpCount,
        returnedCount,
        entries: normalizedEntries,
        updatedAt: serverTimestamp(),
      });
    } else {
      const now = serverTimestamp();
      await setDoc(docRef, {
        id: targetId,
        title,
        classId: input.classId,
        className,
        semester,
        academicYear,
        scheduledPickupDate,
        scheduledReturnDate: rawReturnSched,
        homeroomTeacherUid,
        homeroomTeacherName,
        headmasterName,
        signaturePlace,
        notes,
        teacherUids: uniqueTeacherUids,
        entryCount,
        pickedUpCount,
        returnedCount,
        entries: normalizedEntries,
        createdBy: actorUid,
        createdByName: clampString(actorName || 'Guru Madrasah', LIMITS.DISPLAY_NAME_MAX),
        createdAt: now,
        updatedAt: now,
      });
    }
    return targetId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `reportCardHandovers/${targetId}`);
  }
}

export async function updateReportCardHandoverEntries(
  record: ReportCardHandoverRecord,
  nextEntries: ReportCardHandoverEntry[]
): Promise<void> {
  if (!ID_PATTERN.test(record.id)) {
    throw new Error('ID daftar Raport tidak valid.');
  }
  const normalizedEntries = normalizeEntries(nextEntries);
  if (normalizedEntries.length === 0) {
    throw new Error('Minimal 1 siswa harus ada di daftar.');
  }
  const entryCount = normalizedEntries.length;
  const pickedUpCount = normalizedEntries.filter((e) => e.pickupStatus === 'Sudah Diambil').length;
  const returnedCount = normalizedEntries.filter((e) => e.returnStatus === 'Sudah Diterima').length;

  try {
    await updateDoc(doc(db, 'reportCardHandovers', record.id), {
      entryCount,
      pickedUpCount,
      returnedCount,
      entries: normalizedEntries,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reportCardHandovers/${record.id}`);
  }
}

export async function deleteReportCardHandover(handoverId: string): Promise<void> {
  if (!ID_PATTERN.test(handoverId)) {
    throw new Error('ID daftar Raport tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'reportCardHandovers', handoverId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reportCardHandovers/${handoverId}`);
  }
}
