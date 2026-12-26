import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  clampString,
  DATE_PATTERN,
  extractNikFromAuthEmail,
  generateStudentInitialPassword,
  generateTeacherInitialPassword,
  getCandidateNikAuthEmails,
  getCandidateNisnAuthEmails,
  isValidNikUsername,
  isValidNisnUsername,
  LIMITS,
  makeDocId,
  maskKeepFirstThreeDigits,
  normalizeEmailKey,
  normalizeNikUsername,
  normalizeNisnUsername,
  sanitizeIdToken,
  TIME_PATTERN,
  todayIsoDate,
  YEAR_PATTERN,
} from '../lib/validation';
import {
  AccreditationStatus,
  AnnouncementCategory,
  AnnouncementRecord,
  AttendanceClassLevel,
  AttendanceRecord,
  AttendanceReportLink,
  AttendanceStatus,
  ErkamPlanRecord,
  FinanceCategory,
  FinanceClassLevel,
  FinancePaymentStatus,
  FinanceTransactionRecord,
  FinanceTransactionType,
  GradeLevel,
  NotificationRecord,
  OutgoingMailCategory,
  OutgoingMailPriority,
  OutgoingMailRecord,
  PhysicalProofRecipientItem,
  PhysicalProofRecord,
  PhysicalProofType,
  PhysicalProofTypeColorKey,
  AssessmentType,
  GradeRecord,
  SemesterType,
  StudentViolationRecord,
  ViolationStatus,
  PhysicalProofTypeRecord,
  OutgoingMailStatus,
  SchoolClass,
  StudentEntryType,
  StudentMutationRecord,
  StudentRecord,
  StudentStatus,
  TargetAudience,
  TeacherGender,
  TeacherRecord,
  UserProfile,
  UserRole,
  MadrasahRegistrationRecord,
  LmsAnswerValue,
  LmsExamRecord,
  LmsExamSubmissionRecord,
  LmsExamType,
  LmsQuestion,
  LmsQuestionType,
  TeachingJournalStatus,
  ClassScheduleRecord,
  ScheduleDay,
  SpmbRegistrantRecord,
  SpmbRegistrationStatus,
  StudentSavingsTransactionType,
  ClassCashTransactionType,
  ClassCashCategory,
} from '../types/school';
import {
  gradeLmsQuestion,
  MAX_LMS_QUESTIONS,
  normalizeLmsQuestion,
} from '../utils/lmsQuestionExcel';
import {
  findMatchingSchoolClass,
  formatAutoClassName,
  inferGradeLevelFromClassName,
  normalizeClassKey,
  type ParsedStudentInput,
} from '../utils/studentExcel';
import { dispatchBackgroundPush } from '../utils/webPushClient';

function mapAudienceToPushRoles(audience: TargetAudience): string[] {
  switch (audience) {
    case 'Guru':
      return ['guru'];
    case 'Siswa':
      return ['siswa'];
    case 'Orang Tua':
      return ['orangtua'];
    case 'Semua':
    default:
      return ['ALL'];
  }
}

const GRADE_LEVEL_TO_ATTENDANCE_LEVEL: Record<string, AttendanceClassLevel> = {
  I: 'Kelas 1',
  II: 'Kelas 2',
  III: 'Kelas 3',
  IV: 'Kelas 4',
  V: 'Kelas 5',
  VI: 'Kelas 6',
};

function mergeTeacherUids(
  ...sources: Array<Array<string | undefined | null> | string | undefined | null>
): string[] {
  const result = new Set<string>();
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      for (const raw of src) {
        const clean = (raw || '').trim();
        if (clean && clean !== 'unassigned') {
          result.add(clean);
        }
      }
    } else {
      const clean = src.trim();
      if (clean && clean !== 'unassigned') {
        result.add(clean);
      }
    }
  }
  return Array.from(result).slice(0, LIMITS.TEACHER_UIDS_MAX);
}

function classMatchesAttendanceLink(cls: SchoolClass, link: AttendanceReportLink): boolean {
  const expectedLevel = GRADE_LEVEL_TO_ATTENDANCE_LEVEL[cls.gradeLevel];
  if (expectedLevel && link.classLevel !== expectedLevel) {
    return false;
  }
  const clsNorm = normalizeClassKey(cls.name);
  const rombelNorm = normalizeClassKey(link.rombel);
  const combinedNorm = normalizeClassKey(`${cls.gradeLevel} ${link.rombel}`);
  return (
    (clsNorm && rombelNorm && clsNorm === rombelNorm) ||
    (clsNorm && combinedNorm && clsNorm === combinedNorm) ||
    link.rombel.trim().toLowerCase() === cls.name.trim().toLowerCase()
  );
}

async function syncTeacherUidAcrossClassCollections(input: {
  teacherUid: string;
  addClassIds: string[];
  removeClassIds: string[];
  classes: SchoolClass[];
}) {
  const safeUid = sanitizeIdToken(input.teacherUid, '');
  if (!safeUid) return;
  const addSet = new Set(input.addClassIds.filter(Boolean));
  const removeSet = new Set(input.removeClassIds.filter((id) => Boolean(id) && !addSet.has(id)));
  if (addSet.size === 0 && removeSet.size === 0) return;

  const classMap = new Map(input.classes.map((c) => [c.id, c]));
  const affectedClassIds = Array.from(new Set([...addSet, ...removeSet]));

  const commitDocPatches = async (
    patches: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }>,
    label: string
  ) => {
    if (patches.length === 0) return;
    const CHUNK = 350;
    try {
      for (let i = 0; i < patches.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const p of patches.slice(i, i + CHUNK)) {
          batch.update(p.ref, p.data);
        }
        await batch.commit();
      }
    } catch (err) {
      console.warn(`Sync teacherUids (${label}) skipped:`, err);
    }
  };

  const nextTeacherUidsFor = (existing: unknown, mode: 'add' | 'remove'): string[] => {
    const base = Array.isArray(existing)
      ? existing.filter((v): v is string => typeof v === 'string' && v.trim().length > 0 && v !== 'unassigned')
      : [];
    if (mode === 'add') {
      return Array.from(new Set([...base, safeUid])).slice(0, LIMITS.TEACHER_UIDS_MAX);
    }
    return base.filter((u) => u !== safeUid).slice(0, LIMITS.TEACHER_UIDS_MAX);
  };

  const studentIdsByClass = new Map<string, string[]>();

  for (const cid of affectedClassIds) {
    const mode: 'add' | 'remove' = addSet.has(cid) ? 'add' : 'remove';

    // 1. Students
    try {
      const stuSnap = await getDocs(query(collection(db, 'students'), where('classId', '==', cid)));
      const sIds: string[] = [];
      const stuPatches = stuSnap.docs.map((d) => {
        sIds.push(d.id);
        return {
          ref: d.ref,
          data: {
            teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
            updatedAt: serverTimestamp(),
          },
        };
      });
      studentIdsByClass.set(cid, sIds);
      await commitDocPatches(stuPatches, `students:${cid}`);
    } catch (err) {
      console.warn(`Sync students teacherUids for ${cid} skipped:`, err);
    }

    // 2. LMS Exams
    try {
      const examSnap = await getDocs(query(collection(db, 'lmsExams'), where('classId', '==', cid)));
      const examPatches = examSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(examPatches, `lmsExams:${cid}`);
    } catch (err) {
      console.warn(`Sync lmsExams teacherUids for ${cid} skipped:`, err);
    }

    // 3. LMS Submissions (by classId + legacy backfill by studentId)
    try {
      const subDocsMap = new Map<string, { ref: ReturnType<typeof doc>; data: Record<string, unknown> }>();
      const byClassSnap = await getDocs(query(collection(db, 'lmsSubmissions'), where('classId', '==', cid)));
      byClassSnap.docs.forEach((d) => subDocsMap.set(d.id, { ref: d.ref, data: d.data() }));

      const classStuIds = studentIdsByClass.get(cid) || [];
      for (let i = 0; i < classStuIds.length; i += 10) {
        const stuChunk = classStuIds.slice(i, i + 10);
        if (stuChunk.length === 0) continue;
        const byStuSnap = await getDocs(
          query(collection(db, 'lmsSubmissions'), where('studentId', 'in', stuChunk))
        );
        byStuSnap.docs.forEach((d) => subDocsMap.set(d.id, { ref: d.ref, data: d.data() }));
      }

      const subPatches = Array.from(subDocsMap.values()).map(({ ref, data }) => ({
        ref,
        data: {
          classId: clampString(String(data.classId || cid), 128),
          teacherUids: nextTeacherUidsFor(data.teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(subPatches, `lmsSubmissions:${cid}`);
    } catch (err) {
      console.warn(`Sync lmsSubmissions teacherUids for ${cid} skipped:`, err);
    }

    // 4. Grades
    try {
      const grdSnap = await getDocs(query(collection(db, 'grades'), where('classId', '==', cid)));
      const grdPatches = grdSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(grdPatches, `grades:${cid}`);
    } catch (err) {
      console.warn(`Sync grades teacherUids for ${cid} skipped:`, err);
    }

    // 5. Attendance
    try {
      const attSnap = await getDocs(query(collection(db, 'attendance'), where('classId', '==', cid)));
      const attPatches = attSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(attPatches, `attendance:${cid}`);
    } catch (err) {
      console.warn(`Sync attendance teacherUids for ${cid} skipped:`, err);
    }

    // 6. Student Violations
    try {
      const vioSnap = await getDocs(query(collection(db, 'studentViolations'), where('classId', '==', cid)));
      const vioPatches = vioSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(vioPatches, `studentViolations:${cid}`);
    } catch (err) {
      console.warn(`Sync studentViolations teacherUids for ${cid} skipped:`, err);
    }

    // 6b. Teaching Journals
    try {
      const jrnSnap = await getDocs(query(collection(db, 'teachingJournals'), where('classId', '==', cid)));
      const jrnPatches = jrnSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(jrnPatches, `teachingJournals:${cid}`);
    } catch (err) {
      console.warn(`Sync teachingJournals teacherUids for ${cid} skipped:`, err);
    }

    // 6c. Class Schedules
    try {
      const schSnap = await getDocs(query(collection(db, 'classSchedules'), where('classId', '==', cid)));
      const schPatches = schSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(schPatches, `classSchedules:${cid}`);
    } catch (err) {
      console.warn(`Sync classSchedules teacherUids for ${cid} skipped:`, err);
    }

    // 6d. Student Savings Transactions
    try {
      const savSnap = await getDocs(
        query(collection(db, 'studentSavingsTransactions'), where('classId', '==', cid))
      );
      const savPatches = savSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(savPatches, `studentSavingsTransactions:${cid}`);
    } catch (err) {
      console.warn(`Sync studentSavingsTransactions teacherUids for ${cid} skipped:`, err);
    }

    // 6e. Class Cash Transactions
    try {
      const cashSnap = await getDocs(
        query(collection(db, 'classCashTransactions'), where('classId', '==', cid))
      );
      const cashPatches = cashSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: serverTimestamp(),
        },
      }));
      await commitDocPatches(cashPatches, `classCashTransactions:${cid}`);
    } catch (err) {
      console.warn(`Sync classCashTransactions teacherUids for ${cid} skipped:`, err);
    }
  }

  // 7. Monthly Attendance Report Links
  try {
    const linkSnap = await getDocs(collection(db, 'attendanceReportLinks'));
    const linkPatches: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
    for (const d of linkSnap.docs) {
      const link = d.data() as AttendanceReportLink;
      let matchedAdd = false;
      let matchedRemove = false;
      for (const cid of addSet) {
        const cls = classMap.get(cid);
        if (cls && classMatchesAttendanceLink(cls, link)) {
          matchedAdd = true;
          break;
        }
      }
      if (!matchedAdd) {
        for (const cid of removeSet) {
          const cls = classMap.get(cid);
          if (cls && classMatchesAttendanceLink(cls, link)) {
            matchedRemove = true;
            break;
          }
        }
      }
      if (matchedAdd || matchedRemove) {
        linkPatches.push({
          ref: d.ref,
          data: {
            teacherUids: nextTeacherUidsFor(link.teacherUids, matchedAdd ? 'add' : 'remove'),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }
    await commitDocPatches(linkPatches, 'attendanceReportLinks');
  } catch (err) {
    console.warn('Sync attendanceReportLinks teacherUids skipped:', err);
  }
}

export async function saveMadrasahIdentity(input: {
  namaYayasan: string;
  namaMadrasah: string;
  nsm: string;
  npsn: string;
  statusAkreditasi: AccreditationStatus;
  alamat: string;
  tahunBerdiri: string;
  namaKepalaMadrasah: string;
  logoUrl?: string;
  heroPhotoUrl?: string;
  heroBadge?: string;
  heroTitle?: string;
  heroSlogan?: string;
  heroDescription?: string;
  heroPhotoCaption?: string;
  jadwalPelajaranUrl?: string;
  absensiReportUrl?: string;
  galeriDriveUrl?: string;
  agendaContent?: string;
  programContent?: string;
  prestasiContent?: string;
  spmbContent?: string;
  spmbUrl?: string;
  kontakPhone?: string;
  kontakEmail?: string;
  googleMapsUrl?: string;
  youtubeUrl?: string;
  instagramUrl?: string;
  whatsappUrl?: string;
  adminUid: string;
  adminName: string;
}) {
  const path = 'madrasahProfile/main';
  const ref = doc(db, 'madrasahProfile', 'main');
  const safeYear = YEAR_PATTERN.test(input.tahunBerdiri.trim())
    ? input.tahunBerdiri.trim()
    : String(new Date().getFullYear());
  const cleanLogoUrl = clampString(input.logoUrl || '', LIMITS.LOGO_URL_MAX);

  try {
    const existing = await getDoc(ref);
    const existingData = existing.exists() ? existing.data() : {};

    const cleanHeroPhotoUrl =
      input.heroPhotoUrl !== undefined
        ? clampString(input.heroPhotoUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.heroPhotoUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanHeroBadge =
      input.heroBadge !== undefined
        ? clampString(input.heroBadge, 100)
        : clampString(String(existingData.heroBadge || ''), 100);
    const cleanHeroTitle =
      input.heroTitle !== undefined
        ? clampString(input.heroTitle, 140)
        : clampString(String(existingData.heroTitle || ''), 140);
    const cleanHeroSlogan =
      input.heroSlogan !== undefined
        ? clampString(input.heroSlogan, 240)
        : clampString(String(existingData.heroSlogan || ''), 240);
    const cleanHeroDescription =
      input.heroDescription !== undefined
        ? clampString(input.heroDescription, 500)
        : clampString(String(existingData.heroDescription || ''), 500);
    const cleanHeroPhotoCaption =
      input.heroPhotoCaption !== undefined
        ? clampString(input.heroPhotoCaption, 120)
        : clampString(String(existingData.heroPhotoCaption || ''), 120);
    const cleanScheduleUrl =
      input.jadwalPelajaranUrl !== undefined
        ? clampString(input.jadwalPelajaranUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.jadwalPelajaranUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanAbsensiReportUrl =
      input.absensiReportUrl !== undefined
        ? clampString(input.absensiReportUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.absensiReportUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanGaleriUrl =
      input.galeriDriveUrl !== undefined
        ? clampString(input.galeriDriveUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.galeriDriveUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanAgendaContent =
      input.agendaContent !== undefined
        ? clampString(input.agendaContent, LIMITS.CONTENT_TEXT_MAX)
        : clampString(String(existingData.agendaContent || ''), LIMITS.CONTENT_TEXT_MAX);
    const cleanProgramContent =
      input.programContent !== undefined
        ? clampString(input.programContent, LIMITS.CONTENT_TEXT_MAX)
        : clampString(String(existingData.programContent || ''), LIMITS.CONTENT_TEXT_MAX);
    const cleanPrestasiContent =
      input.prestasiContent !== undefined
        ? clampString(input.prestasiContent, LIMITS.CONTENT_TEXT_MAX)
        : clampString(String(existingData.prestasiContent || ''), LIMITS.CONTENT_TEXT_MAX);
    const cleanSpmbContent =
      input.spmbContent !== undefined
        ? clampString(input.spmbContent, LIMITS.CONTENT_TEXT_MAX)
        : clampString(String(existingData.spmbContent || ''), LIMITS.CONTENT_TEXT_MAX);
    const cleanSpmbUrl =
      input.spmbUrl !== undefined
        ? clampString(input.spmbUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.spmbUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanKontakPhone =
      input.kontakPhone !== undefined
        ? clampString(input.kontakPhone, LIMITS.PHONE_MAX)
        : clampString(String(existingData.kontakPhone || ''), LIMITS.PHONE_MAX);
    const cleanKontakEmail =
      input.kontakEmail !== undefined
        ? clampString(input.kontakEmail, LIMITS.EMAIL_MAX)
        : clampString(String(existingData.kontakEmail || ''), LIMITS.EMAIL_MAX);
    const cleanGoogleMapsUrl =
      input.googleMapsUrl !== undefined
        ? clampString(input.googleMapsUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.googleMapsUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanYoutubeUrl =
      input.youtubeUrl !== undefined
        ? clampString(input.youtubeUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.youtubeUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanInstagramUrl =
      input.instagramUrl !== undefined
        ? clampString(input.instagramUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.instagramUrl || ''), LIMITS.DRIVE_URL_MAX);
    const cleanWhatsappUrl =
      input.whatsappUrl !== undefined
        ? clampString(input.whatsappUrl, LIMITS.DRIVE_URL_MAX)
        : clampString(String(existingData.whatsappUrl || ''), LIMITS.DRIVE_URL_MAX);

    const payload = {
      id: 'main',
      namaYayasan: clampString(input.namaYayasan, LIMITS.YAYASAN_MAX),
      namaMadrasah: clampString(input.namaMadrasah, LIMITS.MADRASAH_NAME_MAX),
      nsm: clampString(input.nsm, LIMITS.NSM_MAX),
      npsn: clampString(input.npsn, LIMITS.NPSN_MAX),
      statusAkreditasi: input.statusAkreditasi,
      alamat: clampString(input.alamat, LIMITS.ADDRESS_MAX),
      tahunBerdiri: safeYear,
      namaKepalaMadrasah: clampString(input.namaKepalaMadrasah, LIMITS.HEADMASTER_MAX),
      logoUrl: cleanLogoUrl,
      heroPhotoUrl: cleanHeroPhotoUrl,
      heroBadge: cleanHeroBadge,
      heroTitle: cleanHeroTitle,
      heroSlogan: cleanHeroSlogan,
      heroDescription: cleanHeroDescription,
      heroPhotoCaption: cleanHeroPhotoCaption,
      jadwalPelajaranUrl: cleanScheduleUrl,
      absensiReportUrl: cleanAbsensiReportUrl,
      galeriDriveUrl: cleanGaleriUrl,
      agendaContent: cleanAgendaContent,
      programContent: cleanProgramContent,
      prestasiContent: cleanPrestasiContent,
      spmbContent: cleanSpmbContent,
      spmbUrl: cleanSpmbUrl,
      kontakPhone: cleanKontakPhone,
      kontakEmail: cleanKontakEmail,
      googleMapsUrl: cleanGoogleMapsUrl,
      youtubeUrl: cleanYoutubeUrl,
      instagramUrl: cleanInstagramUrl,
      whatsappUrl: cleanWhatsappUrl,
      isPublic: true,
      updatedBy: input.adminUid,
      updatedByName: clampString(input.adminName || 'Administrator Madrasah', LIMITS.DISPLAY_NAME_MAX),
    };

    if (existing.exists()) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMadrasahScheduleDriveUrl(input: {
  jadwalPelajaranUrl: string;
  adminUid: string;
  adminName: string;
}) {
  const path = 'madrasahProfile/main';
  const ref = doc(db, 'madrasahProfile', 'main');
  const cleanScheduleUrl = clampString(input.jadwalPelajaranUrl, LIMITS.DRIVE_URL_MAX);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      throw new Error('Identitas Madrasah belum diatur.');
    }
    await updateDoc(ref, {
      jadwalPelajaranUrl: cleanScheduleUrl,
      updatedBy: input.adminUid,
      updatedByName: clampString(input.adminName || 'Administrator Madrasah', LIMITS.DISPLAY_NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateMadrasahAbsensiReportUrl(input: {
  absensiReportUrl: string;
  adminUid: string;
  adminName: string;
}) {
  const path = 'madrasahProfile/main';
  const ref = doc(db, 'madrasahProfile', 'main');
  const cleanAbsensiReportUrl = clampString(input.absensiReportUrl, LIMITS.DRIVE_URL_MAX);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      throw new Error('Identitas Madrasah belum diatur.');
    }
    await updateDoc(ref, {
      absensiReportUrl: cleanAbsensiReportUrl,
      updatedBy: input.adminUid,
      updatedByName: clampString(input.adminName || 'Administrator Madrasah', LIMITS.DISPLAY_NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createSchoolClass(input: {
  name: string;
  gradeLevel: GradeLevel;
  academicYear: string;
  subjects: string[];
  teacherUid: string;
  teacherName: string;
  homeroomTeacherUid?: string;
  homeroomTeacherName?: string;
}) {
  const id = makeDocId('cls');
  const path = `classes/${id}`;
  const cleanSubjects = input.subjects
    .map((s) => clampString(s, LIMITS.SUBJECT_MAX))
    .filter(Boolean)
    .slice(0, LIMITS.SUBJECTS_MAX);
  const safeHomeroomUid = sanitizeIdToken(
    input.homeroomTeacherUid || input.teacherUid,
    input.teacherUid
  );
  const safeHomeroomName = clampString(
    input.homeroomTeacherName || input.teacherName,
    LIMITS.DISPLAY_NAME_MAX
  );

  try {
    await setDoc(doc(db, 'classes', id), {
      id,
      name: clampString(input.name, LIMITS.CLASS_NAME_MAX),
      gradeLevel: input.gradeLevel,
      homeroomTeacherUid: safeHomeroomUid,
      homeroomTeacherName: safeHomeroomName,
      academicYear: clampString(input.academicYear, LIMITS.ACADEMIC_YEAR_MAX),
      isActive: true,
      subjects: cleanSubjects.length > 0 ? cleanSubjects : ["Al-Qur'an Hadis", 'Matematika', 'Bahasa Indonesia'],
      createdBy: input.teacherUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function assignHomeroomTeacher(input: {
  schoolClass: SchoolClass;
  homeroomTeacherUid: string;
  homeroomTeacherName: string;
  teacherRecord?: TeacherRecord;
  syncTeacherPosition?: boolean;
  linkedUser?: UserProfile;
  oldHomeroomUser?: UserProfile;
  classStudents?: StudentRecord[];
  allClasses?: SchoolClass[];
}) {
  const path = `classes/${input.schoolClass.id}`;
  const safeUid = sanitizeIdToken(input.homeroomTeacherUid, input.schoolClass.homeroomTeacherUid);
  const safeName = clampString(input.homeroomTeacherName, LIMITS.DISPLAY_NAME_MAX);
  const classList = input.allClasses && input.allClasses.length > 0 ? input.allClasses : [input.schoolClass];
  const classNameMap = new Map(classList.map((c) => [c.id, c.name]));

  const batch = writeBatch(db);
  batch.update(doc(db, 'classes', input.schoolClass.id), {
    homeroomTeacherUid: safeUid,
    homeroomTeacherName: safeName,
    updatedAt: serverTimestamp(),
  });

  if (input.syncTeacherPosition && input.teacherRecord) {
    const teacherPatch: Record<string, unknown> = {
      position: clampString(`Wali Kelas ${input.schoolClass.name}`, LIMITS.TEACHER_POSITION_MAX),
      updatedAt: serverTimestamp(),
    };
    if (input.linkedUser && !input.teacherRecord.teacherUid) {
      teacherPatch.teacherUid = input.linkedUser.uid;
    }
    batch.update(doc(db, 'teachers', input.teacherRecord.id), teacherPatch);
  }

  if (input.oldHomeroomUser && input.oldHomeroomUser.uid !== input.linkedUser?.uid) {
    const remainingOldClassIds = (input.oldHomeroomUser.classIds || []).filter(
      (cid) => cid !== input.schoolClass.id
    );
    batch.update(doc(db, 'users', input.oldHomeroomUser.uid), {
      classIds: remainingOldClassIds,
      updatedAt: serverTimestamp(),
    });
    const oldDept = remainingOldClassIds
      .map((cid) => classNameMap.get(cid) || '')
      .filter(Boolean)
      .join(', ')
      .slice(0, 80);
    batch.set(
      doc(db, 'publicProfiles', input.oldHomeroomUser.uid),
      {
        uid: input.oldHomeroomUser.uid,
        displayName: input.oldHomeroomUser.displayName,
        roleLabel: 'Guru',
        departmentOrClass: oldDept,
        isPublic: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  if (input.linkedUser) {
    const updatedClassIds = Array.from(
      new Set([...(input.linkedUser.classIds || []), input.schoolClass.id])
    ).slice(0, LIMITS.CLASS_IDS_MAX);
    batch.update(doc(db, 'users', input.linkedUser.uid), {
      classIds: updatedClassIds,
      updatedAt: serverTimestamp(),
    });
    const newDept = updatedClassIds
      .map((cid) => classNameMap.get(cid) || '')
      .filter(Boolean)
      .join(', ')
      .slice(0, 80);
    batch.set(
      doc(db, 'publicProfiles', input.linkedUser.uid),
      {
        uid: input.linkedUser.uid,
        displayName: input.linkedUser.displayName,
        roleLabel: 'Guru',
        departmentOrClass: newDept,
        isPublic: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    for (const stu of input.classStudents || []) {
      const updatedTeacherUids = mergeTeacherUids(stu.teacherUids, [input.linkedUser.uid]).filter(
        (tid) => tid !== input.oldHomeroomUser?.uid
      );
      batch.update(doc(db, 'students', stu.id), {
        teacherUids: updatedTeacherUids,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  if (input.oldHomeroomUser && input.oldHomeroomUser.uid !== input.linkedUser?.uid) {
    await syncTeacherUidAcrossClassCollections({
      teacherUid: input.oldHomeroomUser.uid,
      addClassIds: [],
      removeClassIds: [input.schoolClass.id],
      classes: classList,
    });
  }

  if (input.linkedUser) {
    await syncTeacherUidAcrossClassCollections({
      teacherUid: input.linkedUser.uid,
      addClassIds: [input.schoolClass.id],
      removeClassIds: [],
      classes: classList,
    });
  }
}

export async function clearHomeroomTeacher(input: {
  schoolClass: SchoolClass;
  teacherRecord?: TeacherRecord;
  syncTeacherPosition?: boolean;
  linkedUser?: UserProfile;
  classStudents?: StudentRecord[];
  allClasses?: SchoolClass[];
}) {
  const path = `classes/${input.schoolClass.id}`;
  const classList = input.allClasses && input.allClasses.length > 0 ? input.allClasses : [input.schoolClass];
  const classNameMap = new Map(classList.map((c) => [c.id, c.name]));
  const batch = writeBatch(db);

  batch.update(doc(db, 'classes', input.schoolClass.id), {
    homeroomTeacherUid: 'unassigned',
    homeroomTeacherName: 'Belum Ditentukan',
    updatedAt: serverTimestamp(),
  });

  if (
    input.syncTeacherPosition &&
    input.teacherRecord &&
    input.teacherRecord.position.toLowerCase().includes('wali kelas')
  ) {
    batch.update(doc(db, 'teachers', input.teacherRecord.id), {
      position: 'Guru Kelas',
      updatedAt: serverTimestamp(),
    });
  }

  if (input.linkedUser) {
    const remainingClassIds = (input.linkedUser.classIds || []).filter(
      (cid) => cid !== input.schoolClass.id
    );
    batch.update(doc(db, 'users', input.linkedUser.uid), {
      classIds: remainingClassIds,
      updatedAt: serverTimestamp(),
    });
    const newDept = remainingClassIds
      .map((cid) => classNameMap.get(cid) || '')
      .filter(Boolean)
      .join(', ')
      .slice(0, 80);
    batch.set(
      doc(db, 'publicProfiles', input.linkedUser.uid),
      {
        uid: input.linkedUser.uid,
        displayName: input.linkedUser.displayName,
        roleLabel: 'Guru',
        departmentOrClass: newDept,
        isPublic: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    for (const stu of input.classStudents || []) {
      const remainingTeacherUids = (stu.teacherUids || []).filter(
        (tid) => tid !== input.linkedUser!.uid
      );
      batch.update(doc(db, 'students', stu.id), {
        teacherUids: remainingTeacherUids,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  if (input.linkedUser) {
    await syncTeacherUidAcrossClassCollections({
      teacherUid: input.linkedUser.uid,
      addClassIds: [],
      removeClassIds: [input.schoolClass.id],
      classes: classList,
    });
  }
}

export async function deleteSchoolClass(schoolClass: SchoolClass) {
  const path = `classes/${schoolClass.id}`;
  try {
    await deleteDoc(doc(db, 'classes', schoolClass.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createStudentRecord(input: {
  studentIdNumber?: string;
  nisn: string;
  fullName: string;
  nik?: string;
  schoolClass: SchoolClass;
  studentUid?: string;
  parentUids?: string[];
  teacherUid: string;
  teacherUids?: string[];
  status?: StudentStatus;
  gender?: TeacherGender;
  birthPlace?: string;
  birthDate?: string;
  parentName?: string;
  fatherName?: string;
  motherName?: string;
  phone?: string;
  address?: string;
  entryType?: StudentEntryType;
  entryDate?: string;
  previousSchool?: string;
  graduationYear?: string;
  nextSchool?: string;
  certificateNumber?: string;
}) {
  const id = makeDocId('stu');
  const path = `students/${id}`;
  const nisn = sanitizeIdToken(input.nisn, `NISN_${Date.now()}`).slice(0, LIMITS.NISN_MAX);
  const fullName = clampString(input.fullName, LIMITS.DISPLAY_NAME_MAX);
  const parentUids = (input.parentUids || [])
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, LIMITS.PARENT_UIDS_MAX);

  try {
    await setDoc(doc(db, 'students', id), {
      id,
      studentIdNumber: clampString(input.studentIdNumber || '', LIMITS.STUDENT_ID_NUMBER_MAX),
      nisn: nisn.length >= 4 ? nisn : `${nisn}0000`.slice(0, 8),
      fullName,
      nik: clampString(input.nik || '', LIMITS.NIK_MAX),
      classId: input.schoolClass.id,
      className: input.schoolClass.name,
      studentUid: clampString(input.studentUid || '', LIMITS.ID_MAX),
      parentUids,
      teacherUids: mergeTeacherUids([input.teacherUid, input.schoolClass.homeroomTeacherUid], input.teacherUids),
      status: input.status || 'Aktif',
      gender: input.gender || 'Laki-laki',
      birthPlace: clampString(input.birthPlace || '', LIMITS.TEACHER_BIRTH_PLACE_MAX),
      birthDate: clampString(input.birthDate || '', LIMITS.TEACHER_DATE_MAX),
      parentName: clampString(input.parentName || '', LIMITS.PARENT_NAME_MAX),
      fatherName: clampString(input.fatherName || '', LIMITS.PARENT_NAME_MAX),
      motherName: clampString(input.motherName || '', LIMITS.PARENT_NAME_MAX),
      phone: clampString(input.phone || '', LIMITS.TEACHER_PHONE_MAX),
      address: clampString(input.address || '', LIMITS.TEACHER_ADDRESS_MAX),
      entryType: input.entryType || 'Siswa Baru',
      entryDate: clampString(input.entryDate || todayIsoDate(), LIMITS.TEACHER_DATE_MAX),
      previousSchool: clampString(input.previousSchool || '', LIMITS.SCHOOL_NAME_MAX),
      graduationYear: clampString(input.graduationYear || '', LIMITS.GRADUATION_YEAR_MAX),
      nextSchool: clampString(input.nextSchool || '', LIMITS.SCHOOL_NAME_MAX),
      certificateNumber: clampString(input.certificateNumber || '', LIMITS.CERTIFICATE_NUMBER_MAX),
      createdBy: input.teacherUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudentProfile(
  student: StudentRecord,
  input: {
    studentIdNumber?: string;
    nisn: string;
    fullName: string;
    nik?: string;
    schoolClass: SchoolClass;
    status: StudentStatus;
    gender: TeacherGender;
    birthPlace: string;
    birthDate: string;
    parentName: string;
    fatherName?: string;
    motherName?: string;
    phone: string;
    address: string;
    studentUid: string;
    parentUids: string[];
    teacherUids?: string[];
    graduationYear?: string;
    nextSchool?: string;
    certificateNumber?: string;
  }
) {
  const path = `students/${student.id}`;
  const nisn = sanitizeIdToken(input.nisn, student.nisn).slice(0, LIMITS.NISN_MAX);
  try {
    await updateDoc(doc(db, 'students', student.id), {
      studentIdNumber: clampString(
        input.studentIdNumber !== undefined ? input.studentIdNumber : student.studentIdNumber || '',
        LIMITS.STUDENT_ID_NUMBER_MAX
      ),
      nisn: nisn.length >= 4 ? nisn : student.nisn,
      fullName: clampString(input.fullName, LIMITS.DISPLAY_NAME_MAX),
      nik: clampString(input.nik !== undefined ? input.nik : student.nik || '', LIMITS.NIK_MAX),
      classId: input.schoolClass.id,
      className: input.schoolClass.name,
      status: input.status,
      gender: input.gender,
      birthPlace: clampString(input.birthPlace, LIMITS.TEACHER_BIRTH_PLACE_MAX),
      birthDate: clampString(input.birthDate, LIMITS.TEACHER_DATE_MAX),
      parentName: clampString(input.parentName, LIMITS.PARENT_NAME_MAX),
      fatherName: clampString(input.fatherName || student.fatherName || '', LIMITS.PARENT_NAME_MAX),
      motherName: clampString(input.motherName || student.motherName || '', LIMITS.PARENT_NAME_MAX),
      phone: clampString(input.phone, LIMITS.TEACHER_PHONE_MAX),
      address: clampString(input.address, LIMITS.TEACHER_ADDRESS_MAX),
      studentUid: clampString(input.studentUid, LIMITS.ID_MAX),
      parentUids: input.parentUids.map((u) => u.trim()).filter(Boolean).slice(0, LIMITS.PARENT_UIDS_MAX),
      teacherUids: mergeTeacherUids(
        input.teacherUids !== undefined ? input.teacherUids : student.teacherUids,
        [input.schoolClass.homeroomTeacherUid]
      ),
      graduationYear: clampString(input.graduationYear ?? student.graduationYear ?? '', LIMITS.GRADUATION_YEAR_MAX),
      nextSchool: clampString(input.nextSchool ?? student.nextSchool ?? '', LIMITS.SCHOOL_NAME_MAX),
      certificateNumber: clampString(
        input.certificateNumber ?? student.certificateNumber ?? '',
        LIMITS.CERTIFICATE_NUMBER_MAX
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudentRecord(student: StudentRecord) {
  try {
    await deleteDoc(doc(db, 'students', student.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `students/${student.id}`);
  }
}

export async function deleteStudentsBatch(studentIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(studentIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const CHUNK_SIZE = 400;
  let deleted = 0;

  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'students', id));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'students');
    return deleted;
  }
}

export async function recordStudentMutationIn(input: {
  nisn: string;
  fullName: string;
  nik?: string;
  gender: TeacherGender;
  birthPlace: string;
  birthDate: string;
  parentName: string;
  phone: string;
  address: string;
  schoolClass: SchoolClass;
  mutationDate: string;
  previousSchool: string;
  letterNumber: string;
  reason: string;
  actorUid: string;
  teacherUids?: string[];
}) {
  const studentId = makeDocId('stu');
  const mutationId = makeDocId('mut');
  const nisn = sanitizeIdToken(input.nisn, `NISN_${Date.now()}`).slice(0, LIMITS.NISN_MAX);
  const safeNisn = nisn.length >= 4 ? nisn : `${nisn}0000`.slice(0, 8);
  const safeName = clampString(input.fullName, LIMITS.DISPLAY_NAME_MAX);
  const safeDate = DATE_PATTERN.test(input.mutationDate) ? input.mutationDate : todayIsoDate();
  const safeSchool = clampString(input.previousSchool, LIMITS.SCHOOL_NAME_MAX);

  const batch = writeBatch(db);
  batch.set(doc(db, 'students', studentId), {
    id: studentId,
    nisn: safeNisn,
    fullName: safeName,
    nik: clampString(input.nik || '', LIMITS.NIK_MAX),
    classId: input.schoolClass.id,
    className: input.schoolClass.name,
    studentUid: '',
    parentUids: [],
    teacherUids: mergeTeacherUids([input.actorUid, input.schoolClass.homeroomTeacherUid], input.teacherUids),
    status: 'Aktif',
    gender: input.gender,
    birthPlace: clampString(input.birthPlace, LIMITS.TEACHER_BIRTH_PLACE_MAX),
    birthDate: clampString(input.birthDate, LIMITS.TEACHER_DATE_MAX),
    parentName: clampString(input.parentName, LIMITS.PARENT_NAME_MAX),
    phone: clampString(input.phone, LIMITS.TEACHER_PHONE_MAX),
    address: clampString(input.address, LIMITS.TEACHER_ADDRESS_MAX),
    entryType: 'Mutasi Masuk',
    entryDate: safeDate,
    previousSchool: safeSchool,
    graduationYear: '',
    nextSchool: '',
    certificateNumber: '',
    createdBy: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'studentMutations', mutationId), {
    id: mutationId,
    studentId,
    nisn: safeNisn,
    studentName: safeName,
    mutationType: 'Masuk',
    mutationDate: safeDate,
    classId: input.schoolClass.id,
    className: input.schoolClass.name,
    schoolOriginOrDestination: safeSchool,
    reason: clampString(input.reason, LIMITS.MUTATION_REASON_MAX),
    letterNumber: clampString(input.letterNumber, LIMITS.LETTER_NUMBER_MAX),
    createdBy: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return studentId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `studentMutations/${mutationId}`);
  }
}

export async function recordStudentMutationOut(input: {
  student: StudentRecord;
  mutationDate: string;
  destinationSchool: string;
  letterNumber: string;
  reason: string;
  actorUid: string;
}) {
  const mutationId = makeDocId('mut');
  const safeDate = DATE_PATTERN.test(input.mutationDate) ? input.mutationDate : todayIsoDate();
  const safeSchool = clampString(input.destinationSchool, LIMITS.SCHOOL_NAME_MAX);

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', input.student.id), {
    status: 'Mutasi Keluar',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'studentMutations', mutationId), {
    id: mutationId,
    studentId: input.student.id,
    nisn: input.student.nisn,
    studentName: input.student.fullName,
    mutationType: 'Keluar',
    mutationDate: safeDate,
    classId: input.student.classId,
    className: input.student.className,
    schoolOriginOrDestination: safeSchool,
    reason: clampString(input.reason, LIMITS.MUTATION_REASON_MAX),
    letterNumber: clampString(input.letterNumber, LIMITS.LETTER_NUMBER_MAX),
    createdBy: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return mutationId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `studentMutations/${mutationId}`);
  }
}

export async function deleteStudentMutationLog(mutation: StudentMutationRecord) {
  try {
    await deleteDoc(doc(db, 'studentMutations', mutation.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `studentMutations/${mutation.id}`);
  }
}

export async function promoteStudentsBatch(input: {
  students: StudentRecord[];
  mode: 'promote' | 'graduate';
  targetClass?: SchoolClass;
  targetClassTeacherUids?: string[];
  graduationYear?: string;
}) {
  if (input.students.length === 0) return 0;
  const CHUNK_SIZE = 400;
  let updated = 0;

  try {
    for (let i = 0; i < input.students.length; i += CHUNK_SIZE) {
      const chunk = input.students.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const stu of chunk) {
        if (input.mode === 'promote' && input.targetClass) {
          const updatedTeacherUids = mergeTeacherUids(
            input.targetClassTeacherUids ?? [input.targetClass.homeroomTeacherUid],
            [input.targetClass.homeroomTeacherUid]
          );
          batch.update(doc(db, 'students', stu.id), {
            classId: input.targetClass.id,
            className: input.targetClass.name,
            teacherUids: updatedTeacherUids,
            status: 'Aktif',
            updatedAt: serverTimestamp(),
          });
        } else if (input.mode === 'graduate') {
          batch.update(doc(db, 'students', stu.id), {
            status: 'Alumni',
            graduationYear: clampString(
              input.graduationYear || String(new Date().getFullYear()),
              LIMITS.GRADUATION_YEAR_MAX
            ),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      updated += chunk.length;
    }
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'students');
    return updated;
  }
}

export async function linkStudentAccounts(input: {
  student: StudentRecord;
  studentUid: string;
  parentUids: string[];
  teacherUids: string[];
}) {
  const path = `students/${input.student.id}`;
  try {
    await updateDoc(doc(db, 'students', input.student.id), {
      studentUid: clampString(input.studentUid, LIMITS.ID_MAX),
      parentUids: input.parentUids.map((u) => u.trim()).filter(Boolean).slice(0, LIMITS.PARENT_UIDS_MAX),
      teacherUids: input.teacherUids.map((u) => u.trim()).filter(Boolean).slice(0, LIMITS.TEACHER_UIDS_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordAttendanceBatchWithNotifications(input: {
  entries: Array<{
    student: StudentRecord;
    status: AttendanceStatus;
    notes: string;
  }>;
  date: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  existingRecordsById?: Record<string, AttendanceRecord>;
  sendNotifications?: boolean;
}) {
  const safeDate = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
  const teacherName = clampString(input.teacherName || 'Guru Madrasah', LIMITS.DISPLAY_NAME_MAX) || 'Guru Madrasah';
  const sendNotifications = input.sendNotifications !== false;

  const existingMap = new Map<string, Partial<AttendanceRecord>>();
  if (input.existingRecordsById) {
    for (const [k, v] of Object.entries(input.existingRecordsById)) {
      if (v) existingMap.set(k, v);
    }
  }

  // Check Firestore for any entry IDs not already in existingMap so updates never collide with allow create rules
  const missingChecks = input.entries
    .map((entry) => {
      const attId = `att_${safeDate.replace(/-/g, '')}_${entry.student.id.slice(0, 32)}`;
      return { attId, entry };
    })
    .filter(({ attId }) => !existingMap.has(attId));

  if (missingChecks.length > 0) {
    await Promise.all(
      missingChecks.map(async ({ attId }) => {
        try {
          const snap = await getDoc(doc(db, 'attendance', attId));
          if (snap.exists()) {
            existingMap.set(attId, snap.data() as AttendanceRecord);
          }
        } catch {
          // Ignore get errors if record does not exist or belongs to another creator
        }
      })
    );
  }

  // Firestore allows at most 20 get()/exists() security rule evaluations per WriteBatch.
  // Each new attendance doc evaluates exists(/students/$(studentId)), so keep <= 10 students per batch.
  const MAX_STUDENTS_PER_BATCH = 10;
  let batch = writeBatch(db);
  let opsInBatch = 0;
  let studentsInBatch = 0;

  const commitAndResetIfNeeded = async (incomingOps: number) => {
    if (
      (studentsInBatch >= MAX_STUDENTS_PER_BATCH && opsInBatch > 0) ||
      (opsInBatch > 0 && opsInBatch + incomingOps > 400)
    ) {
      await batch.commit();
      batch = writeBatch(db);
      opsInBatch = 0;
      studentsInBatch = 0;
    }
  };

  const pendingPushItems: Array<{
    targetUids: string[];
    title: string;
    message: string;
    kind: string;
    tag: string;
  }> = [];

  try {
    for (const entry of input.entries) {
      const attId = `att_${safeDate.replace(/-/g, '')}_${entry.student.id.slice(0, 32)}`;
      const notes = clampString(entry.notes || '', LIMITS.ATTENDANCE_NOTES_MAX);
      const rawStudentName = clampString(entry.student.fullName || 'Siswa', LIMITS.DISPLAY_NAME_MAX);
      const safeStudentName = rawStudentName.length >= 2 ? rawStudentName : `${rawStudentName || 'Siswa'} MI`.slice(0, LIMITS.DISPLAY_NAME_MAX);
      const safeClassName = clampString(entry.student.className || 'Kelas', LIMITS.CLASS_NAME_MAX) || 'Kelas';
      const safeStudentUid = clampString(entry.student.studentUid || '', LIMITS.ID_MAX);
      const safeParentUids = (Array.isArray(entry.student.parentUids) ? entry.student.parentUids : [])
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, LIMITS.PARENT_UIDS_MAX);

      const existingRec = existingMap.get(attId);
      const mergedTeachers = mergeTeacherUids(
        existingRec?.teacherUids,
        entry.student.teacherUids,
        [input.teacherUid],
        input.teacherUids
      );

      const recipientTargets = sendNotifications
        ? Array.from(
            new Set(
              [safeStudentUid, ...safeParentUids, input.teacherUid]
                .map((u) => String(u || '').trim())
                .filter((u) => u.length > 0 && u.length <= LIMITS.ID_MAX)
            )
          )
        : [];

      const shouldNotify =
        sendNotifications &&
        (!existingRec ||
          existingRec.status !== entry.status ||
          (existingRec.notes || '') !== notes);

      const plannedOps = 1 + (shouldNotify ? recipientTargets.length : 0);
      await commitAndResetIfNeeded(plannedOps);

      const attRef = doc(db, 'attendance', attId);
      if (existingRec) {
        batch.update(attRef, {
          status: entry.status,
          notes,
          date: safeDate,
          studentUid: safeStudentUid,
          parentUids: safeParentUids,
          teacherUids: mergedTeachers,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(attRef, {
          id: attId,
          studentId: entry.student.id,
          studentName: safeStudentName,
          studentUid: safeStudentUid,
          parentUids: safeParentUids,
          classId: entry.student.classId,
          className: safeClassName,
          date: safeDate,
          status: entry.status,
          notes,
          teacherUid: input.teacherUid,
          teacherName,
          teacherUids: mergedTeachers,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      opsInBatch += 1;
      studentsInBatch += 1;

      if (shouldNotify) {
        const pushUids = recipientTargets.filter((u) => u !== input.teacherUid);
        const notifTitle = clampString(`Absensi ${entry.status} · ${safeStudentName}`, LIMITS.NOTIFICATION_TITLE_MAX);
        const notifMessage = clampString(
          `Kehadiran tanggal ${safeDate} (${safeClassName}): ${entry.status}.${notes ? ` Keterangan: ${notes}` : ''}`,
          LIMITS.NOTIFICATION_MESSAGE_MAX
        );
        if (pushUids.length > 0) {
          pendingPushItems.push({
            targetUids: pushUids,
            title: notifTitle,
            message: notifMessage,
            kind:
              entry.status === 'Alpha' || entry.status === 'Sakit' || entry.status === 'Izin'
                ? 'absensi_alert'
                : 'absensi',
            tag: `att_${attId}_${entry.status}`,
          });
        }
        for (const recipientUid of recipientTargets) {
          const notifId = makeDocId('ntf');
          batch.set(doc(db, 'notifications', notifId), {
            id: notifId,
            recipientUid,
            isBroadcast: false,
            type: 'absensi',
            title: notifTitle,
            message: notifMessage,
            studentId: entry.student.id,
            studentName: safeStudentName,
            relatedId: attId,
            isRead: recipientUid === input.teacherUid,
            readByUids: [],
            senderUid: input.teacherUid,
            senderName: teacherName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          opsInBatch += 1;
        }
      }
    }

    if (opsInBatch > 0) {
      await batch.commit();
    }

    if (pendingPushItems.length > 0) {
      for (const item of pendingPushItems.slice(0, 40)) {
        void dispatchBackgroundPush({
          title: item.title,
          message: item.message,
          targetUids: item.targetUids,
          kind: item.kind,
          tag: item.tag,
          url: '/?tab=absensi',
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'attendance');
  }
}


export async function publishAnnouncementWithNotification(input: {
  title: string;
  content: string;
  category: AnnouncementCategory;
  targetAudience: TargetAudience;
  eventDate: string;
  location: string;
  driveUrl?: string;
  isPinned: boolean;
  isPublished?: boolean;
  authorUid: string;
  authorName: string;
}) {
  const annId = makeDocId('ann');
  const notifId = makeDocId('ntf');
  const title = clampString(input.title, LIMITS.ANNOUNCEMENT_TITLE_MAX);
  const content = clampString(input.content, LIMITS.ANNOUNCEMENT_CONTENT_MAX);
  const authorName = clampString(input.authorName, LIMITS.DISPLAY_NAME_MAX);
  const cleanDriveUrl = clampString(input.driveUrl || '', LIMITS.DRIVE_URL_MAX);
  const isPublished = input.isPublished ?? true;

  const batch = writeBatch(db);

  batch.set(doc(db, 'announcements', annId), {
    id: annId,
    title,
    content,
    category: input.category,
    targetAudience: input.targetAudience,
    eventDate: clampString(input.eventDate, LIMITS.EVENT_DATE_MAX),
    location: clampString(input.location, LIMITS.ANNOUNCEMENT_LOCATION_MAX),
    driveUrl: cleanDriveUrl,
    isPinned: input.isPinned,
    isPublished,
    authorUid: input.authorUid,
    authorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (isPublished) {
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid: 'ALL_SCHOOL',
      isBroadcast: true,
      type: 'pengumuman',
      title: `Pengumuman ${input.category}: ${title}`.slice(0, LIMITS.NOTIFICATION_TITLE_MAX),
      message: content.slice(0, LIMITS.NOTIFICATION_MESSAGE_MAX),
      studentId: '',
      studentName: '',
      relatedId: annId,
      isRead: false,
      readByUids: [],
      senderUid: input.authorUid,
      senderName: authorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    if (isPublished) {
      void dispatchBackgroundPush({
        title: `Pengumuman ${input.category}: ${title}`.slice(0, LIMITS.NOTIFICATION_TITLE_MAX),
        message: content.slice(0, LIMITS.NOTIFICATION_MESSAGE_MAX),
        targetRoles: mapAudienceToPushRoles(input.targetAudience),
        includeAdmin: true,
        excludeSelf: true,
        kind: 'pengumuman',
        tag: `ann_${annId}`,
        url: '/?tab=pengumuman',
      });
    }
    return annId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `announcements/${annId}`);
  }
}

export async function updateAnnouncementRecord(
  ann: AnnouncementRecord,
  input: {
    title: string;
    content: string;
    category: AnnouncementCategory;
    targetAudience: TargetAudience;
    eventDate: string;
    location: string;
    driveUrl?: string;
    isPinned: boolean;
    isPublished: boolean;
    updaterUid?: string;
    updaterName?: string;
  }
) {
  const path = `announcements/${ann.id}`;
  const cleanDriveUrl =
    input.driveUrl !== undefined
      ? clampString(input.driveUrl, LIMITS.DRIVE_URL_MAX)
      : clampString(ann.driveUrl || '', LIMITS.DRIVE_URL_MAX);

  const cleanTitle = clampString(input.title, LIMITS.ANNOUNCEMENT_TITLE_MAX);
  const cleanContent = clampString(input.content, LIMITS.ANNOUNCEMENT_CONTENT_MAX);

  try {
    if (input.isPublished && input.updaterUid) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'announcements', ann.id), {
        title: cleanTitle,
        content: cleanContent,
        category: input.category,
        targetAudience: input.targetAudience,
        eventDate: clampString(input.eventDate, LIMITS.EVENT_DATE_MAX),
        location: clampString(input.location, LIMITS.ANNOUNCEMENT_LOCATION_MAX),
        driveUrl: cleanDriveUrl,
        isPinned: input.isPinned,
        isPublished: input.isPublished,
        updatedAt: serverTimestamp(),
      });

      const notifId = makeDocId('ntf');
      const authorName = clampString(input.updaterName || 'Madrasah', LIMITS.DISPLAY_NAME_MAX);
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: 'ALL_SCHOOL',
        isBroadcast: true,
        type: 'pengumuman',
        title: `Pembaruan Info: ${cleanTitle}`.slice(0, LIMITS.NOTIFICATION_TITLE_MAX),
        message: cleanContent.slice(0, LIMITS.NOTIFICATION_MESSAGE_MAX),
        studentId: '',
        studentName: '',
        relatedId: ann.id,
        isRead: false,
        readByUids: [],
        senderUid: input.updaterUid,
        senderName: authorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      void dispatchBackgroundPush({
        title: `Pembaruan Info: ${cleanTitle}`.slice(0, LIMITS.NOTIFICATION_TITLE_MAX),
        message: cleanContent.slice(0, LIMITS.NOTIFICATION_MESSAGE_MAX),
        targetRoles: mapAudienceToPushRoles(input.targetAudience),
        includeAdmin: true,
        excludeSelf: true,
        kind: 'pengumuman',
        tag: `ann_upd_${ann.id}`,
        url: '/?tab=pengumuman',
      });
    } else {
      await updateDoc(doc(db, 'announcements', ann.id), {
        title: cleanTitle,
        content: cleanContent,
        category: input.category,
        targetAudience: input.targetAudience,
        eventDate: clampString(input.eventDate, LIMITS.EVENT_DATE_MAX),
        location: clampString(input.location, LIMITS.ANNOUNCEMENT_LOCATION_MAX),
        driveUrl: cleanDriveUrl,
        isPinned: input.isPinned,
        isPublished: input.isPublished,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markNotificationRead(notif: NotificationRecord, currentUid: string) {
  const path = `notifications/${notif.id}`;
  try {
    if (notif.isBroadcast) {
      if ((notif.readByUids || []).includes(currentUid)) return;
      if ((notif.readByUids || []).length >= LIMITS.READ_BY_MAX) return;
      await updateDoc(doc(db, 'notifications', notif.id), {
        readByUids: arrayUnion(currentUid),
        updatedAt: serverTimestamp(),
      });
    } else if (!notif.isRead) {
      await updateDoc(doc(db, 'notifications', notif.id), {
        isRead: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (notif.isBroadcast) {
      console.warn(`Broadcast notification read sync skipped for ${path}:`, err);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createOrUpdateRoleInvite(input: {
  email: string;
  role: 'admin' | 'guru' | 'siswa' | 'orangtua';
  displayName: string;
  linkedStudentIds: string[];
  classIds: string[];
  assignedSubjects?: string[];
  adminUid: string;
}) {
  const cleanEmail = input.email.trim().toLowerCase().slice(0, LIMITS.EMAIL_MAX);
  const inviteId = normalizeEmailKey(cleanEmail);
  const path = `roleInvites/${inviteId}`;
  const cleanSubjects = (input.assignedSubjects || [])
    .map((s) => clampString(s, LIMITS.SUBJECT_MAX))
    .filter(Boolean)
    .slice(0, LIMITS.SUBJECTS_MAX);

  try {
    await setDoc(doc(db, 'roleInvites', inviteId), {
      email: cleanEmail,
      role: input.role,
      displayName: clampString(input.displayName, LIMITS.DISPLAY_NAME_MAX),
      linkedStudentIds: input.linkedStudentIds.slice(0, LIMITS.LINKED_STUDENTS_MAX),
      classIds: input.classIds.slice(0, LIMITS.CLASS_IDS_MAX),
      assignedSubjects: cleanSubjects,
      createdBy: input.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return inviteId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserRoleByAdmin(input: {
  user: UserProfile;
  role: UserRole;
  linkedStudentIds: string[];
  classIds: string[];
  assignedSubjects?: string[];
  allStudents?: StudentRecord[];
}) {
  const path = `users/${input.user.uid}`;
  const roleLabel =
    input.role === 'admin'
      ? 'Admin'
      : input.role === 'guru'
      ? 'Guru'
      : input.role === 'siswa'
      ? 'Siswa'
      : input.role === 'orangtua'
      ? 'Orang Tua'
      : 'Menunggu Verifikasi';

  const cleanSubjects = (input.assignedSubjects ?? input.user.assignedSubjects ?? [])
    .map((s) => clampString(s, LIMITS.SUBJECT_MAX))
    .filter(Boolean)
    .slice(0, LIMITS.SUBJECTS_MAX);

  const cleanLinkedIds = input.linkedStudentIds.slice(0, LIMITS.LINKED_STUDENTS_MAX);

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', input.user.uid), {
    role: input.role,
    linkedStudentIds: cleanLinkedIds,
    classIds: input.classIds.slice(0, LIMITS.CLASS_IDS_MAX),
    assignedSubjects: cleanSubjects,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'publicProfiles', input.user.uid),
    {
      uid: input.user.uid,
      displayName: input.user.displayName,
      roleLabel,
      departmentOrClass: cleanSubjects.join(', ').slice(0, 80),
      isPublic: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Keep students/{id}.parentUids and studentUid synchronized for Firestore RBAC isolation
  const changedStudentIdsForParentSync: string[] = [];
  if (input.allStudents && input.allStudents.length > 0) {
    const targetSet = new Set(cleanLinkedIds);
    for (const stu of input.allStudents) {
      const hasParentUid = (stu.parentUids || []).includes(input.user.uid);
      const hasStudentUid = stu.studentUid === input.user.uid;
      const shouldBeParent = input.role === 'orangtua' && targetSet.has(stu.id);
      const shouldBeStudent = input.role === 'siswa' && targetSet.has(stu.id);

      if (shouldBeParent && !hasParentUid) {
        batch.update(doc(db, 'students', stu.id), {
          parentUids: arrayUnion(input.user.uid),
          updatedAt: serverTimestamp(),
        });
        changedStudentIdsForParentSync.push(stu.id);
      } else if (!shouldBeParent && hasParentUid) {
        batch.update(doc(db, 'students', stu.id), {
          parentUids: arrayRemove(input.user.uid),
          updatedAt: serverTimestamp(),
        });
        changedStudentIdsForParentSync.push(stu.id);
      }

      if (shouldBeStudent && !hasStudentUid) {
        batch.update(doc(db, 'students', stu.id), {
          studentUid: input.user.uid,
          updatedAt: serverTimestamp(),
        });
        changedStudentIdsForParentSync.push(stu.id);
      } else if (!shouldBeStudent && hasStudentUid) {
        batch.update(doc(db, 'students', stu.id), {
          studentUid: '',
          updatedAt: serverTimestamp(),
        });
        changedStudentIdsForParentSync.push(stu.id);
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  // Also backfill existing attendance records so parents see prior attendance immediately
  if (changedStudentIdsForParentSync.length > 0 && input.allStudents) {
    const targetSet = new Set(cleanLinkedIds);
    const uniqueStudentIds = Array.from(new Set(changedStudentIdsForParentSync));
    for (const sid of uniqueStudentIds) {
      try {
        const attSnap = await getDocs(
          query(collection(db, 'attendance'), where('studentId', '==', sid))
        );
        if (attSnap.empty) continue;
        const attBatch = writeBatch(db);
        const shouldBeParent = input.role === 'orangtua' && targetSet.has(sid);
        const shouldBeStudent = input.role === 'siswa' && targetSet.has(sid);
        for (const attDoc of attSnap.docs) {
          const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
          if (shouldBeParent) {
            patch.parentUids = arrayUnion(input.user.uid);
          } else {
            patch.parentUids = arrayRemove(input.user.uid);
          }
          if (input.role === 'siswa') {
            patch.studentUid = shouldBeStudent ? input.user.uid : '';
          }
          attBatch.update(attDoc.ref, patch);
        }
        await attBatch.commit();
      } catch (err) {
        console.warn('Backfill attendance parent/student UID skipped:', err);
      }
    }
  }
}

export async function deleteRoleInvite(inviteId: string) {
  const safeId = sanitizeIdToken(inviteId, '');
  if (!safeId) {
    throw new Error('ID undangan peran tidak valid.');
  }
  const path = `roleInvites/${safeId}`;
  try {
    await deleteDoc(doc(db, 'roleInvites', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteRegisteredUser(input: {
  user: UserProfile;
  allStudents?: StudentRecord[];
  actorUid?: string;
  actorEmail?: string;
}) {
  const targetEmail = (input.user.email || '').trim().toLowerCase();
  if (targetEmail === 'hagoyalitu@gmail.com') {
    throw new Error('Akun admin utama tidak dapat dihapus.');
  }
  if (input.actorUid && input.user.uid === input.actorUid) {
    throw new Error('Akun yang sedang aktif login tidak dapat dihapus.');
  }

  const path = `users/${input.user.uid}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', input.user.uid));
  batch.delete(doc(db, 'publicProfiles', input.user.uid));

  const changedStudentIds: string[] = [];
  if (input.allStudents && input.allStudents.length > 0) {
    for (const stu of input.allStudents) {
      const hasParentUid = (stu.parentUids || []).includes(input.user.uid);
      const hasStudentUid = stu.studentUid === input.user.uid;
      if (hasParentUid && hasStudentUid) {
        batch.update(doc(db, 'students', stu.id), {
          parentUids: arrayRemove(input.user.uid),
          studentUid: '',
          updatedAt: serverTimestamp(),
        });
        changedStudentIds.push(stu.id);
      } else if (hasParentUid) {
        batch.update(doc(db, 'students', stu.id), {
          parentUids: arrayRemove(input.user.uid),
          updatedAt: serverTimestamp(),
        });
        changedStudentIds.push(stu.id);
      } else if (hasStudentUid) {
        batch.update(doc(db, 'students', stu.id), {
          studentUid: '',
          updatedAt: serverTimestamp(),
        });
        changedStudentIds.push(stu.id);
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }

  const currentActorEmail = (input.actorEmail || auth.currentUser?.email || '').trim().toLowerCase();
  if (currentActorEmail === 'hagoyalitu@gmail.com') {
    try {
      await deleteDoc(doc(db, 'admins', input.user.uid));
    } catch (err) {
      console.warn('Could not clean admins record for deleted user:', err);
    }
  }

  if (changedStudentIds.length > 0) {
    for (const sid of Array.from(new Set(changedStudentIds))) {
      try {
        const attSnap = await getDocs(
          query(collection(db, 'attendance'), where('studentId', '==', sid))
        );
        if (attSnap.empty) continue;
        const attBatch = writeBatch(db);
        for (const attDoc of attSnap.docs) {
          const patch: Record<string, unknown> = {
            parentUids: arrayRemove(input.user.uid),
            updatedAt: serverTimestamp(),
          };
          if (attDoc.data().studentUid === input.user.uid) {
            patch.studentUid = '';
          }
          attBatch.update(attDoc.ref, patch);
        }
        await attBatch.commit();
      } catch (err) {
        console.warn('Cleanup attendance UID for deleted user skipped:', err);
      }
    }
  }
}

export async function deleteAttendanceRecord(recordOrId: string | AttendanceRecord) {
  const attendanceId = typeof recordOrId === 'string' ? recordOrId : recordOrId.id;
  try {
    await deleteDoc(doc(db, 'attendance', attendanceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `attendance/${attendanceId}`);
  }
}

export async function deleteAnnouncementRecord(record: AnnouncementRecord) {
  try {
    await deleteDoc(doc(db, 'announcements', record.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `announcements/${record.id}`);
  }
}

export interface TeacherInputPayload {
  orderNo: number;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  gender: TeacherGender;
  nik?: string;
  nuptkNpkPegId: string;
  tmt: string;
  position: string;
  phone: string;
  address: string;
  teacherUid?: string;
  isActive?: boolean;
}

function buildTeacherDocPayload(input: TeacherInputPayload) {
  const safeOrder = Number.isFinite(input.orderNo)
    ? Math.max(0, Math.min(LIMITS.TEACHER_ORDER_MAX, Math.round(input.orderNo)))
    : 0;
  return {
    orderNo: safeOrder,
    fullName: clampString(input.fullName, LIMITS.DISPLAY_NAME_MAX),
    birthPlace: clampString(input.birthPlace, LIMITS.TEACHER_BIRTH_PLACE_MAX),
    birthDate: clampString(input.birthDate, LIMITS.TEACHER_DATE_MAX),
    gender: input.gender,
    nik: clampString(input.nik || '', LIMITS.NIK_MAX),
    nuptkNpkPegId: clampString(input.nuptkNpkPegId, LIMITS.TEACHER_ID_NUMBER_MAX),
    tmt: clampString(input.tmt, LIMITS.TEACHER_DATE_MAX),
    position: clampString(input.position, LIMITS.TEACHER_POSITION_MAX),
    phone: clampString(input.phone, LIMITS.TEACHER_PHONE_MAX),
    address: clampString(input.address, LIMITS.TEACHER_ADDRESS_MAX),
    ...(input.teacherUid !== undefined ? { teacherUid: clampString(input.teacherUid, LIMITS.ID_MAX) } : {}),
    isActive: input.isActive ?? true,
  };
}

export async function createTeacherRecord(input: TeacherInputPayload & { adminUid: string }) {
  const id = makeDocId('tch');
  const path = `teachers/${id}`;
  try {
    await setDoc(doc(db, 'teachers', id), {
      id,
      ...buildTeacherDocPayload(input),
      createdBy: input.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTeacherRecord(
  teacher: TeacherRecord,
  input: TeacherInputPayload
) {
  const path = `teachers/${teacher.id}`;
  try {
    await updateDoc(doc(db, 'teachers', teacher.id), {
      ...buildTeacherDocPayload(input),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTeacherRecord(teacher: TeacherRecord) {
  try {
    await deleteDoc(doc(db, 'teachers', teacher.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `teachers/${teacher.id}`);
  }
}

export async function importTeachersBatch(
  entries: TeacherInputPayload[],
  adminUid: string
): Promise<number> {
  if (entries.length === 0) return 0;
  const CHUNK_SIZE = 400;
  let imported = 0;

  try {
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const entry of chunk) {
        const id = makeDocId('tch');
        batch.set(doc(db, 'teachers', id), {
          id,
          ...buildTeacherDocPayload(entry),
          createdBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      imported += chunk.length;
    }
    return imported;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'teachers');
    return imported;
  }
}

export async function seedSampleSchoolData(adminUid: string, adminName: string) {
  const safeTeacherName =
    clampString(adminName, LIMITS.DISPLAY_NAME_MAX) || 'Ustadzah Ratna Sari, S.Pd.I.';
  const today = todayIsoDate();

  // Step 1: Create MI Classes first (if not already present) so students exist check passes cleanly
  const classBatch = writeBatch(db);
  let classOps = 0;
  const classes: Array<Omit<SchoolClass, 'createdAt' | 'updatedAt'>> = [
    {
      id: 'cls_mi_4a',
      name: 'IV A',
      gradeLevel: 'IV',
      homeroomTeacherUid: adminUid,
      homeroomTeacherName: safeTeacherName,
      academicYear: '2026/2027',
      isActive: true,
      subjects: ["Al-Qur'an Hadis", 'Akidah Akhlak', 'Fikih', 'Bahasa Arab', 'Matematika', 'IPAS', 'Bahasa Indonesia'],
      createdBy: adminUid,
    },
    {
      id: 'cls_mi_5b',
      name: 'V B',
      gradeLevel: 'V',
      homeroomTeacherUid: adminUid,
      homeroomTeacherName: safeTeacherName,
      academicYear: '2026/2027',
      isActive: true,
      subjects: ["Al-Qur'an Hadis", 'Fikih', 'SKI', 'Bahasa Arab', 'Matematika', 'Bahasa Indonesia', 'Pendidikan Pancasila'],
      createdBy: adminUid,
    },
  ];

  try {
    const classSnaps = await Promise.all(classes.map((cls) => getDoc(doc(db, 'classes', cls.id))));
    classes.forEach((cls, idx) => {
      if (!classSnaps[idx].exists()) {
        classBatch.set(doc(db, 'classes', cls.id), {
          ...cls,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        classOps++;
      }
    });
    if (classOps > 0) {
      await classBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'classes');
  }

  // Step 2: Create MI Students (classes now exist in Firestore)
  const studentBatch = writeBatch(db);
  let studentOps = 0;
  const sampleStudents = [
    { id: 'stu_mi_01', nisn: '3154129001', fullName: 'Aisyah Zahra Putri', classId: 'cls_mi_4a', className: 'IV A' },
    { id: 'stu_mi_02', nisn: '3154129002', fullName: 'Muhammad Fatih Al-Ghifari', classId: 'cls_mi_4a', className: 'IV A' },
    { id: 'stu_mi_03', nisn: '3154129003', fullName: 'Hafizah Nurul Hidayah', classId: 'cls_mi_4a', className: 'IV A' },
    { id: 'stu_mi_04', nisn: '3144129004', fullName: 'Ahmad Rayyan Pratama', classId: 'cls_mi_5b', className: 'V B' },
    { id: 'stu_mi_05', nisn: '3144129005', fullName: 'Khadijah Az-Zahra', classId: 'cls_mi_5b', className: 'V B' },
  ];

  try {
    const studentSnaps = await Promise.all(
      sampleStudents.map((stu) => getDoc(doc(db, 'students', stu.id)))
    );
    sampleStudents.forEach((stu, idx) => {
      if (!studentSnaps[idx].exists()) {
        studentBatch.set(doc(db, 'students', stu.id), {
          ...stu,
          studentUid: '',
          parentUids: [],
          teacherUids: [adminUid],
          createdBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        studentOps++;
      }
    });
    if (studentOps > 0) {
      await studentBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'students');
  }

  // Step 3: Create MI Attendance, Announcements & Broadcast Notifications
  const dataBatch = writeBatch(db);
  let dataOps = 0;

  const sampleAtt: Array<{
    id: string;
    studentId: string;
    studentName: string;
    classId: string;
    className: string;
    status: AttendanceStatus;
    notes: string;
  }> = [
    {
      id: `att_${today.replace(/-/g, '')}_stu_mi_01`,
      studentId: 'stu_mi_01',
      studentName: 'Aisyah Zahra Putri',
      classId: 'cls_mi_4a',
      className: 'IV A',
      status: 'Hadir',
      notes: 'Hadir tepat waktu mengikuti tadarus pagi pukul 06.55 WIB',
    },
    {
      id: `att_${today.replace(/-/g, '')}_stu_mi_02`,
      studentId: 'stu_mi_02',
      studentName: 'Muhammad Fatih Al-Ghifari',
      classId: 'cls_mi_4a',
      className: 'IV A',
      status: 'Hadir',
      notes: '',
    },
    {
      id: `att_${today.replace(/-/g, '')}_stu_mi_03`,
      studentId: 'stu_mi_03',
      studentName: 'Hafizah Nurul Hidayah',
      classId: 'cls_mi_4a',
      className: 'IV A',
      status: 'Izin',
      notes: 'Mengikuti lomba Musabaqah Tilawatil Qur’an tingkat kecamatan',
    },
    {
      id: `att_${today.replace(/-/g, '')}_stu_mi_04`,
      studentId: 'stu_mi_04',
      studentName: 'Ahmad Rayyan Pratama',
      classId: 'cls_mi_5b',
      className: 'V B',
      status: 'Hadir',
      notes: '',
    },
    {
      id: `att_${today.replace(/-/g, '')}_stu_mi_05`,
      studentId: 'stu_mi_05',
      studentName: 'Khadijah Az-Zahra',
      classId: 'cls_mi_5b',
      className: 'V B',
      status: 'Sakit',
      notes: 'Surat izin orang tua telah diterima wali kelas MI',
    },
  ];

  const sampleAnnouncements = [
    {
      id: 'ann_mi_1',
      title: 'Gebyar Kaligrafi & Pameran Sains Cilik MI 2026',
      content:
        'Seluruh siswa kelas I hingga VI diundang berpartisipasi dalam pameran proyek sains cilik dan karya kaligrafi pada Festival Madrasah tahunan. Orang tua/wali murid dipersilakan hadir mulai pukul 08.00 WIB.',
      category: 'Kegiatan' as AnnouncementCategory,
      targetAudience: 'Semua' as TargetAudience,
      eventDate: '2026-12-05',
      location: 'Aula Utama Madrasah',
      isPinned: false,
    },
    {
      id: 'ann_mi_2',
      title: 'Jadwal Pengambilan Rapor Tengah Semester Ganjil MI',
      content:
        'Wali kelas MI akan membagikan laporan hasil belajar tengah semester dan capaian tahfidz serta sesi konsultasi perkembangan akhlak dan akademik siswa bersama orang tua/wali murid.',
      category: 'Akademik' as AnnouncementCategory,
      targetAudience: 'Orang Tua' as TargetAudience,
      eventDate: '2026-12-12',
      location: 'Ruang Kelas I–VI Madrasah',
      isPinned: false,
    },
  ];

  try {
    const [attSnaps, pubAnnSnap, ownAnnSnap, notifSnap, existingProfile] = await Promise.all([
      Promise.all(sampleAtt.map((a) => getDoc(doc(db, 'attendance', a.id)))),
      getDocs(query(collection(db, 'announcements'), where('isPublished', '==', true))),
      getDocs(query(collection(db, 'announcements'), where('authorUid', '==', adminUid))),
      getDoc(doc(db, 'notifications', 'ntf_mi_welcome')),
      getDoc(doc(db, 'madrasahProfile', 'main')),
    ]);

    sampleAtt.forEach((a, idx) => {
      if (!attSnaps[idx].exists()) {
        dataBatch.set(doc(db, 'attendance', a.id), {
          ...a,
          studentUid: '',
          parentUids: [],
          date: today,
          teacherUid: adminUid,
          teacherName: safeTeacherName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        dataOps++;
      }
    });

    const existingAnnIds = new Set<string>();
    pubAnnSnap.forEach((d) => existingAnnIds.add(d.id));
    ownAnnSnap.forEach((d) => existingAnnIds.add(d.id));

    for (const ann of sampleAnnouncements) {
      if (!existingAnnIds.has(ann.id)) {
        dataBatch.set(doc(db, 'announcements', ann.id), {
          ...ann,
          isPublished: true,
          authorUid: adminUid,
          authorName: safeTeacherName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        dataOps++;
      }
    }

    if (!notifSnap.exists()) {
      dataBatch.set(doc(db, 'notifications', 'ntf_mi_welcome'), {
        id: 'ntf_mi_welcome',
        recipientUid: 'ALL_SCHOOL',
        isBroadcast: true,
        type: 'pengumuman',
        title: 'Pengumuman Madrasah: Gebyar Kaligrafi & Sains Cilik MI 2026',
        message: 'Festival Madrasah tahunan akan diselenggarakan pada 5 Desember 2026 di Aula Utama Madrasah. Orang tua murid diundang hadir.',
        studentId: '',
        studentName: '',
        relatedId: 'ann_mi_1',
        isRead: false,
        readByUids: [],
        senderUid: adminUid,
        senderName: safeTeacherName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      dataOps++;
    }

    if (!existingProfile.exists()) {
      dataBatch.set(doc(db, 'madrasahProfile', 'main'), {
        id: 'main',
        namaYayasan: 'Yayasan Pendidikan Islam Al-Hidayah',
        namaMadrasah: 'MI Al-Hidayah Nusantara',
        nsm: '111232750012',
        npsn: '60708912',
        statusAkreditasi: 'A',
        alamat: 'Jl. KH. Ahmad Dahlan No. 24, Kec. Bekasi Timur, Kota Bekasi, Jawa Barat 17113',
        tahunBerdiri: '1998',
        namaKepalaMadrasah: 'H. Ahmad Fauzi, S.Pd.I., M.Pd.',
        logoUrl: '',
        jadwalPelajaranUrl: '',
        isPublic: true,
        updatedBy: adminUid,
        updatedByName: safeTeacherName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      dataOps++;
    }

    if (dataOps > 0) {
      await dataBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedSampleSchoolData');
  }
}

export async function importStudentsBatch(
  entries: ParsedStudentInput[],
  adminUid: string,
  classes: SchoolClass[],
  adminName?: string,
  options?: {
    allowAutoCreateClasses?: boolean;
    classTeacherUidsMap?: Record<string, string[]>;
  }
): Promise<number> {
  if (entries.length === 0) return 0;
  const CHUNK_SIZE = 400;
  let imported = 0;
  const allowAutoCreate = options?.allowAutoCreateClasses !== false;

  try {
    // 1. Ensure any Excel classes not yet registered in Firestore exist before inserting students
    const availableClasses: SchoolClass[] = [...classes];
    const missingClassDrafts: Array<{
      id: string;
      name: string;
      gradeLevel: SchoolClass['gradeLevel'];
    }> = [];
    const seenMissingKeys = new Set<string>();
    const forbiddenClassNames = new Set<string>();

    for (const entry of entries) {
      const rawName = (entry.className || '').trim();
      if (!rawName) continue;
      const existing =
        (entry.classId ? availableClasses.find((c) => c.id === entry.classId) : undefined) ||
        findMatchingSchoolClass(rawName, availableClasses);
      if (!existing) {
        if (!allowAutoCreate) {
          forbiddenClassNames.add(rawName);
          continue;
        }
        const key = normalizeClassKey(rawName) || rawName.toLowerCase();
        if (!seenMissingKeys.has(key)) {
          seenMissingKeys.add(key);
          const cleanName = formatAutoClassName(rawName);
          const newId = makeDocId('cls');
          const gradeLevel = inferGradeLevelFromClassName(cleanName);
          missingClassDrafts.push({
            id: newId,
            name: cleanName,
            gradeLevel,
          });
          availableClasses.push({
            id: newId,
            name: cleanName,
            gradeLevel,
            homeroomTeacherUid: adminUid,
            homeroomTeacherName: clampString(adminName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX),
            academicYear: '2026/2027',
            isActive: true,
            subjects: ["Al-Qur'an Hadis", 'Fikih', 'Matematika', 'Bahasa Indonesia'],
            createdBy: adminUid,
          } as SchoolClass);
        }
      }
    }

    if (!allowAutoCreate && forbiddenClassNames.size > 0) {
      throw new Error(
        `Anda hanya dapat mengimpor siswa ke kelas yang Anda ampu (${availableClasses
          .map((c) => c.name)
          .join(', ') || 'belum ada'}). Kelas tidak sesuai: ${Array.from(forbiddenClassNames).join(', ')}.`
      );
    }

    if (availableClasses.length === 0) {
      throw new Error('Belum ada kelas terdaftar untuk menampung data siswa.');
    }

    if (missingClassDrafts.length > 0) {
      const safeHomeroomName = clampString(adminName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX);
      for (let i = 0; i < missingClassDrafts.length; i += CHUNK_SIZE) {
        const clsChunk = missingClassDrafts.slice(i, i + CHUNK_SIZE);
        const clsBatch = writeBatch(db);
        for (const cls of clsChunk) {
          clsBatch.set(doc(db, 'classes', cls.id), {
            id: cls.id,
            name: cls.name,
            gradeLevel: cls.gradeLevel,
            homeroomTeacherUid: adminUid,
            homeroomTeacherName: safeHomeroomName,
            academicYear: '2026/2027',
            isActive: true,
            subjects: ["Al-Qur'an Hadis", 'Fikih', 'Matematika', 'Bahasa Indonesia'],
            createdBy: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await clsBatch.commit();
      }
    }

    // 2. Import students linked to their exact matched or newly created class
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const entry of chunk) {
        const id = makeDocId('stu');
        const targetClass =
          (entry.classId ? availableClasses.find((c) => c.id === entry.classId) : undefined) ||
          findMatchingSchoolClass(entry.className || '', availableClasses) ||
          availableClasses[0];

        const safeNisn = entry.nisn && entry.nisn.length >= 4 ? entry.nisn : `3150${Date.now()}`.slice(0, 10);
        const className = targetClass ? targetClass.name : entry.className || 'Kelas I A';
        const classId = targetClass ? targetClass.id : '';
        const homeroomUid = targetClass?.homeroomTeacherUid;
        const extraTeacherUids = classId ? options?.classTeacherUidsMap?.[classId] : undefined;

        batch.set(doc(db, 'students', id), {
          id,
          studentIdNumber: clampString(entry.studentIdNumber || '', LIMITS.STUDENT_ID_NUMBER_MAX),
          nisn: safeNisn,
          fullName: clampString(entry.fullName, LIMITS.DISPLAY_NAME_MAX),
          nik: clampString(entry.nik || '', LIMITS.NIK_MAX),
          classId,
          className,
          studentUid: '',
          parentUids: [],
          teacherUids: mergeTeacherUids([adminUid, homeroomUid], extraTeacherUids),
          status: 'Aktif',
          gender: entry.gender || 'Laki-laki',
          birthPlace: clampString(entry.birthPlace || '', LIMITS.TEACHER_BIRTH_PLACE_MAX),
          birthDate: clampString(entry.birthDate || '', LIMITS.TEACHER_DATE_MAX),
          parentName: clampString(entry.fatherName || entry.motherName || '', LIMITS.PARENT_NAME_MAX),
          fatherName: clampString(entry.fatherName || '', LIMITS.PARENT_NAME_MAX),
          motherName: clampString(entry.motherName || '', LIMITS.PARENT_NAME_MAX),
          phone: '',
          address: clampString(entry.address || '', LIMITS.TEACHER_ADDRESS_MAX),
          entryType: 'Siswa Baru',
          entryDate: todayIsoDate(),
          previousSchool: '',
          graduationYear: '',
          nextSchool: '',
          certificateNumber: '',
          createdBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      imported += chunk.length;
    }
    return imported;
  } catch (err) {
    if (err instanceof Error && !allowAutoCreate && err.message.startsWith('Anda hanya dapat')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'students');
    return imported;
  }
}

export interface FinanceTransactionInput {
  category: FinanceCategory;
  classLevel: FinanceClassLevel;
  transactionType: FinanceTransactionType;
  amount: number;
  transactionDate: string;
  realizationDate?: string;
  realizationTime?: string;
  accountCode?: string;
  receiptNumber?: string;
  erkamPlanId?: string;
  studentId?: string;
  studentName?: string;
  title: string;
  paymentStatus?: FinancePaymentStatus;
  notes?: string;
}

function sanitizeFinanceAmount(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(LIMITS.FINANCE_AMOUNT_MAX, Math.round(raw)));
}

export async function createFinanceTransaction(
  input: FinanceTransactionInput & { actorUid: string; actorName: string }
) {
  const id = makeDocId('fin');
  const path = `financeTransactions/${id}`;
  const safeAmount = sanitizeFinanceAmount(input.amount);
  const safeDate = DATE_PATTERN.test(input.transactionDate) ? input.transactionDate : todayIsoDate();
  const safeRealizationDate =
    input.realizationDate && DATE_PATTERN.test(input.realizationDate) ? input.realizationDate : '';
  const safeRealizationTime =
    input.realizationTime && TIME_PATTERN.test(input.realizationTime) ? input.realizationTime : '';

  try {
    await setDoc(doc(db, 'financeTransactions', id), {
      id,
      category: input.category,
      classLevel: input.classLevel,
      transactionType: input.transactionType,
      amount: safeAmount,
      transactionDate: safeDate,
      realizationDate: safeRealizationDate,
      realizationTime: safeRealizationTime,
      accountCode: clampString(input.accountCode || '', LIMITS.FINANCE_CODE_MAX),
      receiptNumber: clampString(input.receiptNumber || '', LIMITS.FINANCE_RECEIPT_MAX),
      erkamPlanId: clampString(input.erkamPlanId || '', LIMITS.ID_MAX),
      studentId: clampString(input.studentId || '', LIMITS.ID_MAX),
      studentName: clampString(input.studentName || '', LIMITS.DISPLAY_NAME_MAX),
      title: clampString(input.title, LIMITS.FINANCE_TITLE_MAX),
      paymentStatus: input.paymentStatus || '',
      notes: clampString(input.notes || '', LIMITS.FINANCE_NOTES_MAX),
      createdBy: input.actorUid,
      createdByName: clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateFinanceTransaction(
  record: FinanceTransactionRecord,
  input: Omit<FinanceTransactionInput, 'category'>
) {
  const path = `financeTransactions/${record.id}`;
  const safeAmount = sanitizeFinanceAmount(input.amount);
  const safeDate = DATE_PATTERN.test(input.transactionDate) ? input.transactionDate : todayIsoDate();
  const safeRealizationDate =
    input.realizationDate && DATE_PATTERN.test(input.realizationDate) ? input.realizationDate : '';
  const safeRealizationTime =
    input.realizationTime && TIME_PATTERN.test(input.realizationTime) ? input.realizationTime : '';

  try {
    await updateDoc(doc(db, 'financeTransactions', record.id), {
      classLevel: input.classLevel,
      transactionType: input.transactionType,
      amount: safeAmount,
      transactionDate: safeDate,
      realizationDate: safeRealizationDate,
      realizationTime: safeRealizationTime,
      accountCode: clampString(input.accountCode || '', LIMITS.FINANCE_CODE_MAX),
      receiptNumber: clampString(input.receiptNumber || '', LIMITS.FINANCE_RECEIPT_MAX),
      erkamPlanId: clampString(input.erkamPlanId || '', LIMITS.ID_MAX),
      studentId: clampString(input.studentId || '', LIMITS.ID_MAX),
      studentName: clampString(input.studentName || '', LIMITS.DISPLAY_NAME_MAX),
      title: clampString(input.title, LIMITS.FINANCE_TITLE_MAX),
      paymentStatus: input.paymentStatus || '',
      notes: clampString(input.notes || '', LIMITS.FINANCE_NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFinanceTransaction(record: FinanceTransactionRecord) {
  try {
    await deleteDoc(doc(db, 'financeTransactions', record.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `financeTransactions/${record.id}`);
  }
}

export interface ErkamPlanInput {
  year: number;
  month: number;
  activityName: string;
  componentCode?: string;
  plannedAmount?: number;
  notes?: string;
}

function sanitizeErkamYear(raw: number): number {
  if (!Number.isFinite(raw)) return new Date().getFullYear();
  return Math.max(2020, Math.min(2100, Math.round(raw)));
}

function sanitizeErkamMonth(raw: number): number {
  if (!Number.isFinite(raw)) return 1;
  return Math.max(1, Math.min(12, Math.round(raw)));
}

export async function createErkamPlan(
  input: ErkamPlanInput & { actorUid: string; actorName: string }
) {
  const id = makeDocId('erk');
  const path = `erkamPlans/${id}`;
  const safeYear = sanitizeErkamYear(input.year);
  const safeMonth = sanitizeErkamMonth(input.month);
  const safeAmount = Math.max(0, sanitizeFinanceAmount(input.plannedAmount ?? 0));

  try {
    await setDoc(doc(db, 'erkamPlans', id), {
      id,
      year: safeYear,
      month: safeMonth,
      activityName: clampString(input.activityName, LIMITS.ERKAM_ACTIVITY_MAX),
      componentCode: clampString(input.componentCode || '', LIMITS.ERKAM_COMPONENT_MAX),
      plannedAmount: safeAmount,
      notes: clampString(input.notes || '', LIMITS.ERKAM_NOTES_MAX),
      createdBy: input.actorUid,
      createdByName: clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createErkamPlansForMonths(
  input: Omit<ErkamPlanInput, 'month'> & {
    months: number[];
    actorUid: string;
    actorName: string;
  }
) {
  const uniqueMonths = Array.from(
    new Set(input.months.map((m) => sanitizeErkamMonth(m)))
  ).sort((a, b) => a - b);
  if (uniqueMonths.length === 0) return [];

  const safeYear = sanitizeErkamYear(input.year);
  const safeAmount = Math.max(0, sanitizeFinanceAmount(input.plannedAmount ?? 0));
  const safeActivity = clampString(input.activityName, LIMITS.ERKAM_ACTIVITY_MAX);
  const safeComponent = clampString(input.componentCode || '', LIMITS.ERKAM_COMPONENT_MAX);
  const safeNotes = clampString(input.notes || '', LIMITS.ERKAM_NOTES_MAX);
  const safeActorName = clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX);

  const batch = writeBatch(db);
  const createdIds: string[] = [];

  for (const month of uniqueMonths) {
    const id = makeDocId(`erk_${month}`);
    createdIds.push(id);
    batch.set(doc(db, 'erkamPlans', id), {
      id,
      year: safeYear,
      month,
      activityName: safeActivity,
      componentCode: safeComponent,
      plannedAmount: safeAmount,
      notes: safeNotes,
      createdBy: input.actorUid,
      createdByName: safeActorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return createdIds;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'erkamPlans/batch');
  }
}

export async function updateErkamPlan(
  record: ErkamPlanRecord,
  input: ErkamPlanInput
) {
  const path = `erkamPlans/${record.id}`;
  const safeYear = sanitizeErkamYear(input.year);
  const safeMonth = sanitizeErkamMonth(input.month);
  const safeAmount = Math.max(0, sanitizeFinanceAmount(input.plannedAmount ?? 0));

  try {
    await updateDoc(doc(db, 'erkamPlans', record.id), {
      year: safeYear,
      month: safeMonth,
      activityName: clampString(input.activityName, LIMITS.ERKAM_ACTIVITY_MAX),
      componentCode: clampString(input.componentCode || '', LIMITS.ERKAM_COMPONENT_MAX),
      plannedAmount: safeAmount,
      notes: clampString(input.notes || '', LIMITS.ERKAM_NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteErkamPlan(record: ErkamPlanRecord) {
  try {
    await deleteDoc(doc(db, 'erkamPlans', record.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `erkamPlans/${record.id}`);
  }
}

export interface PhysicalProofInput {
  proofType: PhysicalProofType;
  proofTypeLabel?: string;
  title: string;
  periodLabel: string;
  proofDate: string;
  budgetYear: number;
  budgetMonth: number;
  sourceOfFunds: string;
  accountCode?: string;
  receiptNumber?: string;
  bosTransactionId?: string;
  activityName?: string;
  recipients: PhysicalProofRecipientItem[];
  headmasterName?: string;
  treasurerName?: string;
  signaturePlace?: string;
  notes?: string;
}

function sanitizePhysicalProofRecipients(
  rawList: PhysicalProofRecipientItem[]
): PhysicalProofRecipientItem[] {
  const cleaned = rawList
    .slice(0, LIMITS.PROOF_RECIPIENTS_MAX)
    .map((item) => {
      const recipientName = clampString(item.recipientName || '', LIMITS.DISPLAY_NAME_MAX);
      const roleTitle = clampString(item.roleTitle || '', LIMITS.TEACHER_POSITION_MAX);
      const volumeRaw = Number(item.volume);
      const volume = Number.isFinite(volumeRaw)
        ? Math.max(0, Math.min(10000, Math.round(volumeRaw * 100) / 100))
        : 1;
      const unitLabel = clampString(item.unitLabel || 'Bulan', LIMITS.PROOF_UNIT_MAX) || 'Bulan';
      const unitRate = sanitizeFinanceAmount(Number(item.unitRate));
      const grossRaw = Math.round(volume * unitRate);
      const grossAmount = sanitizeFinanceAmount(
        Number.isFinite(item.grossAmount) && item.grossAmount > 0 ? item.grossAmount : grossRaw
      );
      const taxAmount = Math.min(grossAmount, sanitizeFinanceAmount(Number(item.taxAmount || 0)));
      const netAmount = Math.max(0, grossAmount - taxAmount);
      const notes = clampString(item.notes || '', LIMITS.PROOF_ITEM_NOTES_MAX);
      return {
        recipientName,
        roleTitle,
        volume,
        unitLabel,
        unitRate,
        grossAmount,
        taxAmount,
        netAmount,
        notes,
      };
    })
    .filter((item) => item.recipientName.length >= 1);

  if (cleaned.length === 0) {
    return [
      {
        recipientName: 'Penerima',
        roleTitle: '-',
        volume: 1,
        unitLabel: 'Bulan',
        unitRate: 0,
        grossAmount: 0,
        taxAmount: 0,
        netAmount: 0,
        notes: '',
      },
    ];
  }
  return cleaned;
}

export async function createPhysicalProof(
  input: PhysicalProofInput & { actorUid: string; actorName: string }
) {
  const id = makeDocId('pf');
  const path = `physicalProofs/${id}`;
  const safeDate = DATE_PATTERN.test(input.proofDate) ? input.proofDate : todayIsoDate();
  const safeYear = sanitizeErkamYear(input.budgetYear);
  const safeMonth = sanitizeErkamMonth(input.budgetMonth);
  const recipients = sanitizePhysicalProofRecipients(input.recipients);
  const totalGross = sanitizeFinanceAmount(
    recipients.reduce((acc, item) => acc + item.grossAmount, 0)
  );
  const totalTax = sanitizeFinanceAmount(
    recipients.reduce((acc, item) => acc + item.taxAmount, 0)
  );
  const totalNet = sanitizeFinanceAmount(
    recipients.reduce((acc, item) => acc + item.netAmount, 0)
  );

  const safeProofType = sanitizeIdToken(input.proofType, 'bukti_lainnya').slice(
    0,
    LIMITS.PROOF_TYPE_ID_MAX
  );

  try {
    await setDoc(doc(db, 'physicalProofs', id), {
      id,
      proofType: safeProofType,
      proofTypeLabel: clampString(input.proofTypeLabel || '', LIMITS.PROOF_TYPE_LABEL_MAX),
      title: clampString(input.title, LIMITS.PROOF_TITLE_MAX),
      periodLabel: clampString(input.periodLabel || '', LIMITS.PROOF_PERIOD_MAX),
      proofDate: safeDate,
      budgetYear: safeYear,
      budgetMonth: safeMonth,
      sourceOfFunds: clampString(input.sourceOfFunds || '', LIMITS.PROOF_SOURCE_MAX),
      accountCode: clampString(input.accountCode || '', LIMITS.FINANCE_CODE_MAX),
      receiptNumber: clampString(input.receiptNumber || '', LIMITS.FINANCE_RECEIPT_MAX),
      bosTransactionId: clampString(input.bosTransactionId || '', LIMITS.ID_MAX),
      activityName: clampString(input.activityName || '', LIMITS.PROOF_ACTIVITY_MAX),
      recipientCount: recipients.length,
      totalGross,
      totalTax,
      totalNet,
      recipients,
      headmasterName: clampString(input.headmasterName || '', LIMITS.HEADMASTER_MAX),
      treasurerName: clampString(input.treasurerName || '', LIMITS.HEADMASTER_MAX),
      signaturePlace: clampString(input.signaturePlace || '', LIMITS.PROOF_PLACE_MAX),
      notes: clampString(input.notes || '', LIMITS.PROOF_NOTES_MAX),
      createdBy: input.actorUid,
      createdByName: clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePhysicalProof(
  record: PhysicalProofRecord,
  input: PhysicalProofInput
) {
  const path = `physicalProofs/${record.id}`;
  const safeDate = DATE_PATTERN.test(input.proofDate) ? input.proofDate : todayIsoDate();
  const safeYear = sanitizeErkamYear(input.budgetYear);
  const safeMonth = sanitizeErkamMonth(input.budgetMonth);
  const recipients = sanitizePhysicalProofRecipients(input.recipients);
  const totalGross = sanitizeFinanceAmount(
    recipients.reduce((acc, item) => acc + item.grossAmount, 0)
  );
  const totalTax = sanitizeFinanceAmount(
    recipients.reduce((acc, item) => acc + item.taxAmount, 0)
  );
  const totalNet = sanitizeFinanceAmount(
    recipients.reduce((acc, item) => acc + item.netAmount, 0)
  );

  const safeProofType = sanitizeIdToken(input.proofType, 'bukti_lainnya').slice(
    0,
    LIMITS.PROOF_TYPE_ID_MAX
  );

  try {
    await updateDoc(doc(db, 'physicalProofs', record.id), {
      proofType: safeProofType,
      proofTypeLabel: clampString(input.proofTypeLabel || '', LIMITS.PROOF_TYPE_LABEL_MAX),
      title: clampString(input.title, LIMITS.PROOF_TITLE_MAX),
      periodLabel: clampString(input.periodLabel || '', LIMITS.PROOF_PERIOD_MAX),
      proofDate: safeDate,
      budgetYear: safeYear,
      budgetMonth: safeMonth,
      sourceOfFunds: clampString(input.sourceOfFunds || '', LIMITS.PROOF_SOURCE_MAX),
      accountCode: clampString(input.accountCode || '', LIMITS.FINANCE_CODE_MAX),
      receiptNumber: clampString(input.receiptNumber || '', LIMITS.FINANCE_RECEIPT_MAX),
      bosTransactionId: clampString(input.bosTransactionId || '', LIMITS.ID_MAX),
      activityName: clampString(input.activityName || '', LIMITS.PROOF_ACTIVITY_MAX),
      recipientCount: recipients.length,
      totalGross,
      totalTax,
      totalNet,
      recipients,
      headmasterName: clampString(input.headmasterName || '', LIMITS.HEADMASTER_MAX),
      treasurerName: clampString(input.treasurerName || '', LIMITS.HEADMASTER_MAX),
      signaturePlace: clampString(input.signaturePlace || '', LIMITS.PROOF_PLACE_MAX),
      notes: clampString(input.notes || '', LIMITS.PROOF_NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePhysicalProof(record: PhysicalProofRecord) {
  try {
    await deleteDoc(doc(db, 'physicalProofs', record.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `physicalProofs/${record.id}`);
  }
}

export interface PhysicalProofTypeConfigInput {
  id?: string;
  label: string;
  shortLabel: string;
  defaultTitle: string;
  defaultRole: string;
  defaultActivity: string;
  defaultUnit: string;
  colorKey: PhysicalProofTypeColorKey;
  isCustom: boolean;
  isHidden?: boolean;
  orderNo: number;
}

export async function savePhysicalProofTypeConfig(
  input: PhysicalProofTypeConfigInput & { actorUid: string; actorName: string }
): Promise<string> {
  const id = input.id
    ? sanitizeIdToken(input.id, makeDocId('pt')).slice(0, LIMITS.PROOF_TYPE_ID_MAX)
    : makeDocId('pt').slice(0, LIMITS.PROOF_TYPE_ID_MAX);
  const path = `physicalProofTypes/${id}`;
  const docRef = doc(db, 'physicalProofTypes', id);

  const safeLabel = clampString(input.label, LIMITS.PROOF_TYPE_LABEL_MAX) || 'Jenis Bukti Fisik';
  const safeShort = clampString(input.shortLabel || safeLabel, LIMITS.PROOF_TYPE_SHORT_LABEL_MAX) || safeLabel.slice(0, LIMITS.PROOF_TYPE_SHORT_LABEL_MAX);
  const safeDefaultTitle =
    clampString(input.defaultTitle || `Daftar ${safeLabel}`, LIMITS.PROOF_TYPE_DEFAULT_TITLE_MAX) ||
    `Daftar ${safeLabel}`;
  const safeOrder = Number.isFinite(input.orderNo)
    ? Math.max(0, Math.min(9999, Math.round(input.orderNo)))
    : 200;

  try {
    const existingSnap = await getDoc(docRef);
    const basePayload = {
      label: safeLabel,
      shortLabel: safeShort,
      defaultTitle: safeDefaultTitle,
      defaultRole: clampString(input.defaultRole || '', LIMITS.TEACHER_POSITION_MAX),
      defaultActivity: clampString(input.defaultActivity || '', LIMITS.PROOF_ACTIVITY_MAX),
      defaultUnit: clampString(input.defaultUnit || 'Kegiatan', LIMITS.PROOF_UNIT_MAX) || 'Kegiatan',
      colorKey: input.colorKey,
      isCustom: Boolean(input.isCustom),
      isHidden: Boolean(input.isHidden),
      isShared: true,
      orderNo: safeOrder,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, basePayload);
    } else {
      await setDoc(docRef, {
        id,
        ...basePayload,
        createdBy: input.actorUid,
        createdByName: clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX),
        createdAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return id;
  }
}

export async function deletePhysicalProofTypeConfig(typeId: string) {
  const safeId = sanitizeIdToken(typeId, '').slice(0, LIMITS.PROOF_TYPE_ID_MAX);
  if (!safeId) return;
  try {
    await deleteDoc(doc(db, 'physicalProofTypes', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `physicalProofTypes/${safeId}`);
  }
}

export async function resetPhysicalProofTypeConfigs(records: PhysicalProofTypeRecord[]) {
  if (records.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const rec of records.slice(0, 400)) {
      batch.delete(doc(db, 'physicalProofTypes', rec.id));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'physicalProofTypes');
  }
}

export async function saveAttendanceReportLink(input: {
  existingId?: string;
  classLevel: AttendanceClassLevel;
  rombel: string;
  reportUrl: string;
  actorUid: string;
  actorName: string;
  teacherUids?: string[];
}) {
  const cleanRombel = clampString(input.rombel, 40);
  const cleanUrl = clampString(input.reportUrl, LIMITS.DRIVE_URL_MAX);
  const actorName = clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX);
  const scopedTeacherUids = mergeTeacherUids([input.actorUid], input.teacherUids);

  if (input.existingId) {
    const path = `attendanceReportLinks/${input.existingId}`;
    try {
      await updateDoc(doc(db, 'attendanceReportLinks', input.existingId), {
        classLevel: input.classLevel,
        rombel: cleanRombel,
        reportUrl: cleanUrl,
        isPublic: true,
        teacherUids: scopedTeacherUids,
        updatedBy: input.actorUid,
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      });
      return input.existingId;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  const id = makeDocId('attlink');
  const path = `attendanceReportLinks/${id}`;
  try {
    await setDoc(doc(db, 'attendanceReportLinks', id), {
      id,
      classLevel: input.classLevel,
      rombel: cleanRombel,
      reportUrl: cleanUrl,
      isPublic: true,
      teacherUids: scopedTeacherUids,
      createdBy: input.actorUid,
      updatedBy: input.actorUid,
      updatedByName: actorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteAttendanceReportLink(record: AttendanceReportLink) {
  try {
    await deleteDoc(doc(db, 'attendanceReportLinks', record.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `attendanceReportLinks/${record.id}`);
  }
}

export interface OutgoingMailInput {
  category: OutgoingMailCategory;
  letterNumber: string;
  letterDate: string;
  subject: string;
  recipient: string;
  priority: OutgoingMailPriority;
  attachmentCount?: string;
  studentId?: string;
  studentName?: string;
  content: string;
  signerName: string;
  signerTitle?: string;
  status: OutgoingMailStatus;
  driveUrl?: string;
}

function sanitizeSafeHttpsUrl(raw?: string): string {
  const cleaned = clampString(raw || '', LIMITS.DRIVE_URL_MAX);
  if (!cleaned) return '';
  return /^https:\/\/.+/i.test(cleaned) ? cleaned : '';
}

export async function createOutgoingMail(
  input: OutgoingMailInput & { actorUid: string; actorName: string }
) {
  const id = makeDocId('mail');
  const path = `outgoingMails/${id}`;
  const safeDate = DATE_PATTERN.test(input.letterDate) ? input.letterDate : todayIsoDate();
  const safeDriveUrl = sanitizeSafeHttpsUrl(input.driveUrl);

  try {
    await setDoc(doc(db, 'outgoingMails', id), {
      id,
      category: input.category,
      letterNumber: clampString(input.letterNumber, LIMITS.MAIL_NUMBER_MAX),
      letterDate: safeDate,
      subject: clampString(input.subject, LIMITS.MAIL_SUBJECT_MAX),
      recipient: clampString(input.recipient, LIMITS.MAIL_RECIPIENT_MAX),
      priority: input.priority,
      attachmentCount: clampString(input.attachmentCount || '-', LIMITS.MAIL_ATTACHMENT_MAX),
      studentId: clampString(input.studentId || '', LIMITS.ID_MAX),
      studentName: clampString(input.studentName || '', LIMITS.DISPLAY_NAME_MAX),
      content: clampString(input.content, LIMITS.MAIL_CONTENT_MAX),
      signerName: clampString(input.signerName, LIMITS.MAIL_SIGNER_NAME_MAX),
      signerTitle: clampString(input.signerTitle || 'Kepala Madrasah', LIMITS.MAIL_SIGNER_TITLE_MAX),
      status: input.status,
      driveUrl: safeDriveUrl,
      createdBy: input.actorUid,
      createdByName: clampString(input.actorName || 'Pengelola Madrasah', LIMITS.DISPLAY_NAME_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOutgoingMail(
  record: OutgoingMailRecord,
  input: OutgoingMailInput
) {
  const path = `outgoingMails/${record.id}`;
  const safeDate = DATE_PATTERN.test(input.letterDate) ? input.letterDate : todayIsoDate();
  const safeDriveUrl =
    input.driveUrl !== undefined
      ? sanitizeSafeHttpsUrl(input.driveUrl)
      : sanitizeSafeHttpsUrl(record.driveUrl);

  try {
    await updateDoc(doc(db, 'outgoingMails', record.id), {
      category: input.category,
      letterNumber: clampString(input.letterNumber, LIMITS.MAIL_NUMBER_MAX),
      letterDate: safeDate,
      subject: clampString(input.subject, LIMITS.MAIL_SUBJECT_MAX),
      recipient: clampString(input.recipient, LIMITS.MAIL_RECIPIENT_MAX),
      priority: input.priority,
      attachmentCount: clampString(input.attachmentCount || '-', LIMITS.MAIL_ATTACHMENT_MAX),
      studentId: clampString(input.studentId || '', LIMITS.ID_MAX),
      studentName: clampString(input.studentName || '', LIMITS.DISPLAY_NAME_MAX),
      content: clampString(input.content, LIMITS.MAIL_CONTENT_MAX),
      signerName: clampString(input.signerName, LIMITS.MAIL_SIGNER_NAME_MAX),
      signerTitle: clampString(input.signerTitle || 'Kepala Madrasah', LIMITS.MAIL_SIGNER_TITLE_MAX),
      status: input.status,
      driveUrl: safeDriveUrl,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteOutgoingMail(record: OutgoingMailRecord) {
  try {
    await deleteDoc(doc(db, 'outgoingMails', record.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `outgoingMails/${record.id}`);
  }
}

export interface LmsExamInput {
  title: string;
  subject: string;
  examType?: LmsExamType;
  classId: string;
  className: string;
  durationMinutes: number;
  startTime: string;
  endTime: string;
  passingScore: number;
  questions: LmsQuestion[];
  randomizeQuestions?: boolean;
  randomizeOptions?: boolean;
  isPublished: boolean;
  teacherUids?: string[];
  actorUid: string;
  actorName: string;
}

function sanitizeLmsQuestionForWrite(q: LmsQuestion, idx: number) {
  const nq = normalizeLmsQuestion(q);
  const id = sanitizeIdToken(q.id || `q_${idx + 1}`, `q_${idx + 1}`);
  const questionType: LmsQuestionType = nq.questionType;
  const questionText = clampString(nq.questionText, 1000);
  const points = Math.max(1, Math.min(100, Math.round(nq.points || 10)));
  const cleanImage = nq.imageUrl ? clampString(nq.imageUrl, 500) : '';
  const imageField = cleanImage ? { imageUrl: cleanImage } : {};

  if (questionType === 'salah_benar') {
    return {
      id,
      questionType,
      questionText,
      ...imageField,
      options: ['Benar', 'Salah'],
      correctAnswer: nq.correctAnswer === 1 ? 1 : 0,
      points,
    };
  }

  if (questionType === 'pg_kompleks') {
    const cleanOpts = nq.options
      .slice(0, 6)
      .map((opt) => clampString(opt, 200))
      .filter(Boolean);
    const safeOpts = cleanOpts.length >= 2 ? cleanOpts : ['Opsi A', 'Opsi B'];
    const cleanCorrect = Array.from(
      new Set(nq.correctAnswers.filter((n) => n >= 0 && n < safeOpts.length))
    ).slice(0, 6);
    const safeCorrect = cleanCorrect.length > 0 ? cleanCorrect : [0];
    return {
      id,
      questionType,
      questionText,
      ...imageField,
      options: safeOpts,
      correctAnswer: safeCorrect[0],
      correctAnswers: safeCorrect,
      points,
    };
  }

  if (questionType === 'menjodohkan') {
    const pairs = nq.matchingPairs
      .slice(0, 8)
      .map((p) => ({
        left: clampString(p.left, 200),
        right: clampString(p.right, 200),
      }))
      .filter((p) => p.left && p.right);
    return {
      id,
      questionType,
      questionText,
      ...imageField,
      options: [] as string[],
      correctAnswer: 0,
      matchingPairs: pairs,
      points,
    };
  }

  if (questionType === 'isian_singkat') {
    const accepted = Array.from(
      new Set(nq.acceptedAnswers.map((a) => clampString(a.trim(), 160)).filter(Boolean))
    ).slice(0, 10);
    return {
      id,
      questionType,
      questionText,
      ...imageField,
      options: [] as string[],
      correctAnswer: 0,
      acceptedAnswers: accepted,
      points,
    };
  }

  // Default: PG
  const cleanOpts = nq.options
    .slice(0, 6)
    .map((opt) => clampString(opt, 200))
    .filter(Boolean);
  const safeOpts = cleanOpts.length >= 2 ? cleanOpts : ['Opsi A', 'Opsi B'];
  const safeCorrect = Math.max(0, Math.min(safeOpts.length - 1, nq.correctAnswer || 0));
  return {
    id,
    questionType: 'pg' as LmsQuestionType,
    questionText,
    ...imageField,
    options: safeOpts,
    correctAnswer: safeCorrect,
    points,
  };
}

async function computeDeterministicMediaId(dataUrl: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataUrl));
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `lmsimg_${hex.slice(0, 24)}`;
  }
  return makeDocId('lmsimg');
}

export async function saveLmsMediaDataUrl(dataUrl: string, actorUid: string): Promise<string> {
  const trimmed = String(dataUrl || '').trim();
  const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,[A-Za-z0-9+/=]+$/);
  if (!match || trimmed.length > 140000) {
    throw new Error('Gambar soal yang disisipkan melebihi batas ukuran aman (maks. ~100 KB setelah kompresi).');
  }
  const normalizedMime = (match[1] === 'image/jpg' ? 'image/jpeg' : match[1]) as
    | 'image/png'
    | 'image/jpeg'
    | 'image/webp'
    | 'image/gif';
  const id = await computeDeterministicMediaId(trimmed);
  const path = `lmsMedia/${id}`;
  try {
    const existingSnap = await getDoc(doc(db, 'lmsMedia', id)).catch(() => null);
    if (existingSnap && existingSnap.exists()) {
      return `lmsmedia:${id}`;
    }
    await setDoc(doc(db, 'lmsMedia', id), {
      id,
      dataUrl: trimmed,
      mimeType: normalizedMime,
      isPublicExamAsset: true,
      createdBy: sanitizeIdToken(actorUid, ''),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return `lmsmedia:${id}`;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getLmsMediaDataUrl(mediaIdOrRef: string): Promise<string | null> {
  const rawId = String(mediaIdOrRef || '').replace(/^lmsmedia:/i, '').trim();
  const id = sanitizeIdToken(rawId, '');
  if (!id) return null;
  const path = `lmsMedia/${id}`;
  try {
    const snap = await getDoc(doc(db, 'lmsMedia', id));
    if (!snap.exists()) return null;
    const data = snap.data() as { dataUrl?: unknown };
    return typeof data.dataUrl === 'string' ? data.dataUrl : null;
  } catch (err) {
    console.warn(`Gagal memuat media soal ${path}:`, err);
    return null;
  }
}

export async function persistEmbeddedQuestionImages(
  questions: LmsQuestion[],
  actorUid: string
): Promise<LmsQuestion[]> {
  const cache = new Map<string, string>();
  const resolved: LmsQuestion[] = [];
  for (const q of questions) {
    const rawImg = typeof q.imageUrl === 'string' ? q.imageUrl.trim() : '';
    if (rawImg.startsWith('data:image/')) {
      let ref = cache.get(rawImg);
      if (!ref) {
        ref = await saveLmsMediaDataUrl(rawImg, actorUid);
        cache.set(rawImg, ref);
      }
      resolved.push({ ...q, imageUrl: ref });
    } else {
      resolved.push(q);
    }
  }
  return resolved;
}

export async function createLmsExam(input: LmsExamInput) {
  const id = makeDocId('exam');
  const path = `lmsExams/${id}`;
  try {
    const preparedQuestions = await persistEmbeddedQuestionImages(
      (input.questions || []).slice(0, MAX_LMS_QUESTIONS),
      input.actorUid
    );
    await setDoc(doc(db, 'lmsExams', id), {
      id,
      title: clampString(input.title, 140),
      subject: clampString(input.subject, 60),
      examType: input.examType || 'Sumatif Harian',
      classId: clampString(input.classId, 128),
      className: clampString(input.className, 60),
      durationMinutes: Math.max(5, Math.min(300, input.durationMinutes || 60)),
      startTime: clampString(input.startTime, 30),
      endTime: clampString(input.endTime, 30),
      passingScore: Math.max(0, Math.min(100, input.passingScore || 75)),
      questions: preparedQuestions.map((q, idx) => sanitizeLmsQuestionForWrite(q, idx)),
      randomizeQuestions: !!input.randomizeQuestions,
      randomizeOptions: !!input.randomizeOptions,
      isPublished: !!input.isPublished,
      teacherUids: mergeTeacherUids([input.actorUid], input.teacherUids),
      createdBy: sanitizeIdToken(input.actorUid, ''),
      createdByName: clampString(input.actorName, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateLmsExam(examId: string, input: Partial<LmsExamInput>) {
  const path = `lmsExams/${examId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.title !== undefined) patch.title = clampString(input.title, 140);
    if (input.subject !== undefined) patch.subject = clampString(input.subject, 60);
    if (input.examType !== undefined) patch.examType = input.examType;
    if (input.classId !== undefined) patch.classId = clampString(input.classId, 128);
    if (input.className !== undefined) patch.className = clampString(input.className, 60);
    if (input.durationMinutes !== undefined) {
      patch.durationMinutes = Math.max(5, Math.min(300, input.durationMinutes));
    }
    if (input.startTime !== undefined) patch.startTime = clampString(input.startTime, 30);
    if (input.endTime !== undefined) patch.endTime = clampString(input.endTime, 30);
    if (input.passingScore !== undefined) {
      patch.passingScore = Math.max(0, Math.min(100, input.passingScore));
    }
    if (input.questions !== undefined) {
      const preparedQuestions = await persistEmbeddedQuestionImages(
        input.questions.slice(0, MAX_LMS_QUESTIONS),
        input.actorUid || auth.currentUser?.uid || ''
      );
      patch.questions = preparedQuestions.map((q, idx) => sanitizeLmsQuestionForWrite(q, idx));
    }
    if (input.randomizeQuestions !== undefined) {
      patch.randomizeQuestions = !!input.randomizeQuestions;
    }
    if (input.randomizeOptions !== undefined) {
      patch.randomizeOptions = !!input.randomizeOptions;
    }
    if (input.isPublished !== undefined) patch.isPublished = !!input.isPublished;
    if (input.teacherUids !== undefined) {
      patch.teacherUids = mergeTeacherUids([input.actorUid], input.teacherUids);
    }

    await updateDoc(doc(db, 'lmsExams', examId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteLmsExam(examId: string) {
  const path = `lmsExams/${examId}`;
  try {
    await deleteDoc(doc(db, 'lmsExams', examId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function submitLmsExam(input: {
  exam: LmsExamRecord;
  student: StudentRecord;
  studentUid: string;
  answers: Record<string, LmsAnswerValue>;
  tabSwitches?: number;
}) {
  const subId = `sub_${input.exam.id}_${input.student.id}`;
  const path = `lmsSubmissions/${subId}`;

  let totalScoreEarned = 0;
  let totalMaxScore = 0;
  const sanitizedAnswers: Record<string, LmsAnswerValue> = {};

  for (const q of input.exam.questions.slice(0, MAX_LMS_QUESTIONS)) {
    const nq = normalizeLmsQuestion(q);
    const rawAns = input.answers[q.id];
    const graded = gradeLmsQuestion(nq, rawAns);
    totalScoreEarned += graded.earnedPoints;
    totalMaxScore += graded.maxPoints;

    if (rawAns === undefined || rawAns === null) continue;

    if (nq.questionType === 'pg' || nq.questionType === 'salah_benar') {
      if (typeof rawAns === 'number' && Number.isFinite(rawAns) && rawAns >= 0 && rawAns <= 5) {
        sanitizedAnswers[q.id] = Math.trunc(rawAns);
      }
    } else if (nq.questionType === 'pg_kompleks') {
      if (Array.isArray(rawAns)) {
        const cleanNums = Array.from(
          new Set(
            rawAns
              .map((v) => Math.trunc(Number(v)))
              .filter((n) => Number.isFinite(n) && n >= 0 && n <= 5)
          )
        )
          .sort((a, b) => a - b)
          .slice(0, 6);
        if (cleanNums.length > 0) sanitizedAnswers[q.id] = cleanNums;
      }
    } else if (nq.questionType === 'menjodohkan') {
      if (Array.isArray(rawAns)) {
        const cleanStrings = rawAns
          .slice(0, 8)
          .map((v) => clampString(String(v ?? ''), 200));
        if (cleanStrings.some((s) => s.length > 0)) {
          sanitizedAnswers[q.id] = cleanStrings;
        }
      }
    } else if (nq.questionType === 'isian_singkat') {
      if (typeof rawAns === 'string' && rawAns.trim().length > 0) {
        sanitizedAnswers[q.id] = clampString(rawAns.trim(), 200);
      }
    }
  }

  const finalScore =
    totalMaxScore > 0 ? Math.min(100, Math.round((totalScoreEarned / totalMaxScore) * 100)) : 0;

  const batch = writeBatch(db);
  batch.set(doc(db, 'lmsSubmissions', subId), {
    id: subId,
    examId: sanitizeIdToken(input.exam.id, ''),
    examTitle: clampString(input.exam.title, 140),
    examCreatedBy: sanitizeIdToken(input.exam.createdBy, ''),
    classId: clampString(input.student.classId || input.exam.classId || '', 128),
    teacherUids: mergeTeacherUids(input.student.teacherUids, input.exam.teacherUids, [input.exam.createdBy]),
    studentId: sanitizeIdToken(input.student.id, ''),
    studentName: clampString(input.student.fullName, 100),
    studentUid: sanitizeIdToken(input.studentUid, ''),
    answers: sanitizedAnswers,
    score: finalScore,
    maxScore: 100,
    status: 'Selesai',
    tabSwitches: Math.max(0, Math.min(100, Math.trunc(Number(input.tabSwitches) || 0))),
    submittedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return finalScore;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncExamSubmissionsToGrades(input: {
  exam: LmsExamRecord;
  submissions: LmsExamSubmissionRecord[];
  allStudents?: StudentRecord[];
  actorUid: string;
  actorName: string;
}) {
  const { exam, submissions, allStudents = [], actorUid, actorName } = input;
  if (!submissions.length) {
    throw new Error('Tidak ada data nilai ujian yang dapat disinkronkan.');
  }

  const studentMap = new Map(allStudents.map((s) => [s.id, s]));
  const batch = writeBatch(db);
  const recipientUidSet = new Set<string>();
  let syncCount = 0;

  for (const sub of submissions) {
    const safeStudentId = sanitizeIdToken(sub.studentId, '');
    if (!safeStudentId) continue;
    const gradeId = sanitizeIdToken(`grd_${exam.id}_${safeStudentId}`, makeDocId('grd'));
    const studentRecord = studentMap.get(safeStudentId);
    const parentUids = Array.isArray(studentRecord?.parentUids)
      ? studentRecord.parentUids.slice(0, 4).map((u) => clampString(u, 128))
      : [];
    const safeStudentUid = clampString(sub.studentUid || '', 128);
    if (safeStudentUid) recipientUidSet.add(safeStudentUid);
    for (const pUid of parentUids) {
      if (pUid) recipientUidSet.add(pUid);
    }

    batch.set(doc(db, 'grades', gradeId), {
      id: gradeId,
      studentId: safeStudentId,
      studentName: clampString(sub.studentName, 100),
      studentUid: safeStudentUid,
      parentUids,
      classId: sanitizeIdToken(studentRecord?.classId || exam.classId, 'class_all'),
      className: clampString(studentRecord?.className || exam.className, 60),
      subject: clampString(exam.subject, 60),
      assessmentType:
        exam.examType === 'TKA' || exam.examType === 'Try Out TKA'
          ? 'TKA'
          : exam.examType === 'STS'
          ? 'STS'
          : exam.examType === 'SAS' || exam.examType === 'SAT'
          ? 'SAS'
          : 'UH',
      title: clampString(`Ujian CBT: ${exam.title}`, 120),
      score: Math.max(0, Math.min(100, Math.round(sub.score))),
      maxScore: 100,
      notes: clampString(
        `Nilai otomatis dari Ujian CBT (${exam.title}). Pelanggaran tab: ${sub.tabSwitches || 0}x`,
        400
      ),
      semester: 'Genap 2026/2027',
      teacherUid: sanitizeIdToken(actorUid, ''),
      teacherName: clampString(actorName, 100),
      teacherUids: mergeTeacherUids(
        [actorUid, exam.createdBy],
        studentRecord?.teacherUids,
        exam.teacherUids,
        sub.teacherUids
      ),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    syncCount += 1;
  }

  try {
    await batch.commit();
    const targetUids = Array.from(recipientUidSet).filter(Boolean);
    for (let i = 0; i < targetUids.length; i += 80) {
      void dispatchBackgroundPush({
        title: `Nilai Ujian CBT Dirilis · ${exam.subject}`,
        message: `Hasil Ujian CBT "${exam.title}" telah masuk ke Buku Nilai Akademik.`,
        targetUids: targetUids.slice(i, i + 80),
        kind: 'nilai',
        tag: `cbt_sync_${exam.id}`,
        url: '/?tab=nilai',
      });
    }
    return syncCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'grades/batch_sync');
  }
}

export async function deleteLmsSubmission(submissionId: string) {
  const path = `lmsSubmissions/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'lmsSubmissions', submissionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface MadrasahRegistrationInput {
  npsn: string;
  nsm: string;
  namaMadrasah: string;
  namaYayasan: string;
  alamat: string;
  namaKepalaMadrasah: string;
  adminEmail: string;
  adminName: string;
  adminUid: string;
}

export async function submitMadrasahRegistration(input: MadrasahRegistrationInput) {
  const id = makeDocId('madreg');
  const path = `madrasahRegistrations/${id}`;
  try {
    await setDoc(doc(db, 'madrasahRegistrations', id), {
      id,
      npsn: clampString(input.npsn, LIMITS.NPSN_MAX),
      nsm: clampString(input.nsm, LIMITS.NSM_MAX),
      namaMadrasah: clampString(input.namaMadrasah, LIMITS.MADRASAH_NAME_MAX),
      namaYayasan: clampString(input.namaYayasan, LIMITS.YAYASAN_MAX),
      alamat: clampString(input.alamat, LIMITS.ADDRESS_MAX),
      namaKepalaMadrasah: clampString(input.namaKepalaMadrasah, LIMITS.HEADMASTER_MAX),
      adminEmail: clampString(input.adminEmail, LIMITS.EMAIL_MAX).toLowerCase(),
      adminName: clampString(input.adminName, LIMITS.DISPLAY_NAME_MAX),
      status: 'pending',
      adminUid: sanitizeIdToken(input.adminUid, ''),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function approveMadrasahRegistration(
  reg: MadrasahRegistrationRecord,
  actorUid?: string,
  actorName?: string
) {
  const path = `madrasahRegistrations/${reg.id}`;
  const currentUid = actorUid || auth.currentUser?.uid || '';

  try {
    // 1. Update registration status in madrasahRegistrations
    await updateDoc(doc(db, 'madrasahRegistrations', reg.id), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });

    // 2. Automatically create/update a role invite for the admin Google email
    if (reg.adminEmail && currentUid) {
      try {
        await createOrUpdateRoleInvite({
          email: reg.adminEmail,
          role: 'admin',
          displayName: reg.adminName || reg.namaMadrasah,
          linkedStudentIds: [],
          classIds: [],
          assignedSubjects: [],
          adminUid: currentUid,
        });
      } catch (inviteErr) {
        console.warn('Could not auto-create role invite for approved madrasah admin:', inviteErr);
      }
    }

    // 3. If adminUid is already known (already logged in), update user directly
    if (reg.adminUid) {
      try {
        await updateDoc(doc(db, 'users', reg.adminUid), {
          role: 'admin',
          updatedAt: serverTimestamp(),
        });
        await setDoc(
          doc(db, 'publicProfiles', reg.adminUid),
          {
            uid: reg.adminUid,
            displayName: reg.adminName || reg.namaMadrasah,
            roleLabel: 'Admin',
            departmentOrClass: reg.namaMadrasah,
            isPublic: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch (userErr) {
        console.warn('Could not update user record directly:', userErr);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function rejectMadrasahRegistration(regId: string) {
  const path = `madrasahRegistrations/${regId}`;
  try {
    await updateDoc(doc(db, 'madrasahRegistrations', regId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

class PasswordApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

class FirebaseRateLimitError extends Error {
  constructor() {
    super(
      'Terlalu banyak permintaan pembuatan/reset akun ke Firebase Auth dari perangkat ini dalam waktu singkat (auth/too-many-requests). Silakan tunggu sekitar 15–30 menit sebelum mencoba lagi, atau jalankan reset lewat server AI Studio.'
    );
  }
}

function getAuthErrorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: string }).code)
    : '';
}

function isFirebaseRateLimitError(err: unknown): boolean {
  if (err instanceof FirebaseRateLimitError) return true;
  const code = getAuthErrorCode(err);
  if (code === 'auth/too-many-requests') return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return msg.includes('auth/too-many-requests');
}

function shouldFallbackToClientProvisioning(err: unknown): boolean {
  if (err instanceof PasswordApiError) {
    return err.status === 403 || err.status === 404 || err.status === 405 || err.status >= 500 || err.status === 0;
  }
  return true;
}

const SECONDARY_PROVISION_APP_NAME = 'portal-account-provisioner';

function getSecondaryPortalAuth() {
  const secondaryApp = getApps().some((a) => a.name === SECONDARY_PROVISION_APP_NAME)
    ? getApp(SECONDARY_PROVISION_APP_NAME)
    : initializeApp(firebaseConfig, SECONDARY_PROVISION_APP_NAME);
  return getAuth(secondaryApp);
}

async function provisionOrRotateAuthUser(input: {
  candidateEmails: string[];
  password: string;
  displayName: string;
  expectedExistingUid?: string;
}): Promise<{ uid: string; email: string }> {
  const secondaryAuth = getSecondaryPortalAuth();
  const cleanPassword = input.password.trim();
  const safeDisplayName = clampString(
    input.displayName || 'Pengguna Madrasah',
    LIMITS.DISPLAY_NAME_MAX
  );
  let lastErr: unknown = null;

  for (const candidateEmail of input.candidateEmails) {
    try {
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        candidateEmail,
        cleanPassword
      );
      await updateProfile(cred.user, { displayName: safeDisplayName }).catch(() => undefined);
      const uid = cred.user.uid;
      await firebaseSignOut(secondaryAuth).catch(() => undefined);
      return { uid, email: candidateEmail };
    } catch (createErr: unknown) {
      lastErr = createErr;
      const code = getAuthErrorCode(createErr);
      if (isFirebaseRateLimitError(createErr)) {
        await firebaseSignOut(secondaryAuth).catch(() => undefined);
        throw new FirebaseRateLimitError();
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Penyedia login Email/Password belum diaktifkan di Firebase Console → Authentication → Sign-in method.'
        );
      }
      if (code === 'auth/email-already-in-use') {
        try {
          const cred = await signInWithEmailAndPassword(
            secondaryAuth,
            candidateEmail,
            cleanPassword
          );
          const uid = cred.user.uid;
          let occupiedByOther = false;
          try {
            const existingProfileSnap = await getDoc(doc(db, 'users', uid));
            if (existingProfileSnap.exists()) {
              if (!input.expectedExistingUid || uid !== input.expectedExistingUid) {
                occupiedByOther = true;
              }
            }
          } catch {
            // Ignore check errors
          }
          if (!occupiedByOther) {
            await updateProfile(cred.user, { displayName: safeDisplayName }).catch(() => undefined);
            await firebaseSignOut(secondaryAuth).catch(() => undefined);
            return { uid, email: candidateEmail };
          }
          await firebaseSignOut(secondaryAuth).catch(() => undefined);
          continue;
        } catch (signInErr: unknown) {
          lastErr = signInErr;
          await firebaseSignOut(secondaryAuth).catch(() => undefined);
          if (isFirebaseRateLimitError(signInErr)) {
            throw new FirebaseRateLimitError();
          }
          continue;
        }
      }
      throw createErr;
    }
  }

  const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr || '');
  throw new Error(
    `Semua slot login untuk akun ini sudah terpakai dengan password berbeda (${errMsg || 'batas revisi tercapai'}).`
  );
}

async function clientResetOrProvisionStudent(input: {
  student: StudentRecord;
  password: string;
}): Promise<ProvisionedStudentCredential> {
  const cleanNisn = normalizeNisnUsername(input.student.nisn);
  if (!isValidNisnUsername(cleanNisn)) {
    throw new Error(
      `NISN siswa "${input.student.fullName}" tidak valid (minimal 4 karakter alfanumerik).`
    );
  }
  const cleanPassword = input.password.trim();
  if (cleanPassword.length < 6) {
    throw new Error('Password awal siswa minimal 6 karakter.');
  }

  // Reload latest student document when available
  let stu = input.student;
  try {
    const stuSnap = await getDoc(doc(db, 'students', input.student.id));
    if (stuSnap.exists()) {
      stu = { ...(stuSnap.data() as StudentRecord), id: stuSnap.id };
    }
  } catch {
    // Use provided student object
  }

  const oldUid = (stu.studentUid || '').trim();
  const safeName = clampString(stu.fullName || 'Siswa', LIMITS.DISPLAY_NAME_MAX);
  const { uid: newUid, email } = await provisionOrRotateAuthUser({
    candidateEmails: getCandidateNisnAuthEmails(cleanNisn),
    password: cleanPassword,
    displayName: safeName,
    expectedExistingUid: oldUid || undefined,
  });

  if (oldUid && oldUid !== newUid) {
    await deleteDoc(doc(db, 'users', oldUid)).catch(() => undefined);
    await deleteDoc(doc(db, 'publicProfiles', oldUid)).catch(() => undefined);
  }

  const [newUserSnap, newPubSnap] = await Promise.all([
    getDoc(doc(db, 'users', newUid)).catch(() => null),
    getDoc(doc(db, 'publicProfiles', newUid)).catch(() => null),
  ]);

  const batch = writeBatch(db);
  if (newUserSnap && newUserSnap.exists()) {
    batch.update(doc(db, 'users', newUid), {
      displayName: safeName,
      role: 'siswa',
      linkedStudentIds: [stu.id],
      classIds: stu.classId ? [stu.classId] : [],
      assignedSubjects: [],
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'users', newUid), {
      uid: newUid,
      email,
      displayName: safeName,
      role: 'siswa',
      linkedStudentIds: [stu.id],
      classIds: stu.classId ? [stu.classId] : [],
      assignedSubjects: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const deptClass = clampString(stu.className || '', 80);
  if (newPubSnap && newPubSnap.exists()) {
    batch.update(doc(db, 'publicProfiles', newUid), {
      displayName: safeName,
      departmentOrClass: deptClass,
      isPublic: true,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'publicProfiles', newUid), {
      uid: newUid,
      displayName: safeName,
      roleLabel: 'Siswa',
      departmentOrClass: deptClass,
      isPublic: true,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'students', stu.id), {
    studentUid: newUid,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  await backfillStudentRecordsWithUid(stu.id, newUid);

  return {
    studentId: stu.id,
    studentUid: newUid,
    nisn: cleanNisn,
    fullName: safeName,
    className: stu.className || '',
    password: cleanPassword,
  };
}

async function clientClearStudentPasswordAccount(student: StudentRecord): Promise<boolean> {
  let targetUid = (student.studentUid || '').trim();
  try {
    const stuSnap = await getDoc(doc(db, 'students', student.id));
    if (stuSnap.exists()) {
      const fresh = stuSnap.data() as StudentRecord;
      if (fresh.studentUid) targetUid = fresh.studentUid.trim();
    }
  } catch {
    // Fallback to passed uid
  }

  if (targetUid) {
    await deleteDoc(doc(db, 'users', targetUid)).catch(() => undefined);
    await deleteDoc(doc(db, 'publicProfiles', targetUid)).catch(() => undefined);
  }

  await updateDoc(doc(db, 'students', student.id), {
    studentUid: '',
    updatedAt: serverTimestamp(),
  });
  return true;
}

async function clientProvisionOrResetTeacher(input: {
  teacher?: TeacherRecord;
  teacherId?: string;
  fullName?: string;
  nik?: string;
  position?: string;
  gender?: TeacherGender;
  phone?: string;
  nextOrderNo?: number;
  password: string;
  classIds?: string[];
  classes?: SchoolClass[];
  setAsHomeroom?: boolean;
  actorUid?: string;
}): Promise<ProvisionedTeacherCredential> {
  const actorUid = input.actorUid || auth.currentUser?.uid || '';
  if (!actorUid) {
    throw new Error('Sesi Admin tidak ditemukan. Silakan masuk ulang.');
  }

  let teacherDoc: TeacherRecord | undefined = input.teacher;
  const requestedTeacherId = (input.teacherId || input.teacher?.id || '').trim();
  if (!teacherDoc && requestedTeacherId) {
    const tSnap = await getDoc(doc(db, 'teachers', requestedTeacherId));
    if (!tSnap.exists()) {
      throw new Error('Data guru tidak ditemukan di database.');
    }
    teacherDoc = { ...(tSnap.data() as TeacherRecord), id: tSnap.id };
  }

  const rawNik = input.nik || teacherDoc?.nik || teacherDoc?.nuptkNpkPegId || '';
  const cleanNik = normalizeNikUsername(rawNik);
  if (!isValidNikUsername(cleanNik)) {
    throw new Error(
      `NIK guru "${input.fullName || teacherDoc?.fullName || ''}" tidak valid (minimal 4 karakter huruf/angka, maksimal 30 karakter).`
    );
  }

  const cleanPassword = input.password.trim();
  if (cleanPassword.length < 6) {
    throw new Error('Password awal guru minimal 6 karakter.');
  }

  const safeName = clampString(
    (input.fullName || teacherDoc?.fullName || '').trim(),
    LIMITS.DISPLAY_NAME_MAX
  );
  if (safeName.length < 2) {
    throw new Error('Nama lengkap guru minimal 2 karakter.');
  }

  let classList = input.classes || [];
  if (classList.length === 0) {
    const clsSnap = await getDocs(collection(db, 'classes'));
    classList = clsSnap.docs.map((d) => ({ ...(d.data() as SchoolClass), id: d.id }));
  }
  const classMap = new Map(classList.map((c) => [c.id, c]));

  let oldUid = (teacherDoc?.teacherUid || '').trim();
  let preservedClassIds: string[] = [];
  let preservedAssignedSubjects: string[] = [];

  if (!oldUid) {
    try {
      const guruUsersSnap = await getDocs(
        query(collection(db, 'users'), where('role', '==', 'guru'))
      );
      const matched = guruUsersSnap.docs.find(
        (d) => extractNikFromAuthEmail(String(d.data().email || '')) === cleanNik
      );
      if (matched) {
        oldUid = matched.id;
      }
    } catch {
      // Ignore user lookup failure
    }
  }

  if (oldUid) {
    try {
      const oldUserSnap = await getDoc(doc(db, 'users', oldUid));
      if (oldUserSnap.exists()) {
        const oldData = oldUserSnap.data() as UserProfile;
        if (Array.isArray(oldData.classIds)) {
          preservedClassIds = oldData.classIds.filter((cid) => classMap.has(cid));
        }
        if (Array.isArray(oldData.assignedSubjects)) {
          preservedAssignedSubjects = oldData.assignedSubjects;
        }
      }
    } catch {
      // Ignore read failure
    }
  }

  const homeroomClassIds = oldUid
    ? classList.filter((c) => c.homeroomTeacherUid === oldUid).map((c) => c.id)
    : [];

  const cleanClassIds =
    input.classIds && input.classIds.length > 0
      ? Array.from(new Set(input.classIds))
          .filter((cid) => classMap.has(cid))
          .slice(0, LIMITS.CLASS_IDS_MAX)
      : Array.from(new Set([...preservedClassIds, ...homeroomClassIds])).slice(
          0,
          LIMITS.CLASS_IDS_MAX
        );

  const classNames = cleanClassIds.map((cid) => classMap.get(cid)?.name || '').filter(Boolean);
  const deptLabel = classNames.join(', ').slice(0, 80);

  const { uid: newUid, email } = await provisionOrRotateAuthUser({
    candidateEmails: getCandidateNikAuthEmails(cleanNik),
    password: cleanPassword,
    displayName: safeName,
    expectedExistingUid: oldUid || undefined,
  });

  if (oldUid && oldUid !== newUid) {
    await deleteDoc(doc(db, 'users', oldUid)).catch(() => undefined);
    await deleteDoc(doc(db, 'publicProfiles', oldUid)).catch(() => undefined);
  }

  const [newUserSnap, newPubSnap] = await Promise.all([
    getDoc(doc(db, 'users', newUid)).catch(() => null),
    getDoc(doc(db, 'publicProfiles', newUid)).catch(() => null),
  ]);

  const targetTeacherId = teacherDoc?.id || makeDocId('tch');
  const isHomeroom = Boolean(input.setAsHomeroom) || homeroomClassIds.length > 0;
  const resolvedPosition = clampString(
    input.position ||
      teacherDoc?.position ||
      (input.setAsHomeroom && classNames[0] ? `Wali Kelas ${classNames[0]}` : 'Guru Kelas'),
    LIMITS.TEACHER_POSITION_MAX
  );

  const batch = writeBatch(db);
  if (newUserSnap && newUserSnap.exists()) {
    batch.update(doc(db, 'users', newUid), {
      displayName: safeName,
      role: 'guru',
      linkedStudentIds: [],
      classIds: cleanClassIds,
      assignedSubjects: preservedAssignedSubjects,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'users', newUid), {
      uid: newUid,
      email,
      displayName: safeName,
      role: 'guru',
      linkedStudentIds: [],
      classIds: cleanClassIds,
      assignedSubjects: preservedAssignedSubjects,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (newPubSnap && newPubSnap.exists()) {
    batch.update(doc(db, 'publicProfiles', newUid), {
      displayName: safeName,
      departmentOrClass: deptLabel,
      isPublic: true,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'publicProfiles', newUid), {
      uid: newUid,
      displayName: safeName,
      roleLabel: 'Guru',
      departmentOrClass: deptLabel,
      isPublic: true,
      updatedAt: serverTimestamp(),
    });
  }

  if (teacherDoc) {
    batch.update(doc(db, 'teachers', teacherDoc.id), {
      nik: cleanNik,
      teacherUid: newUid,
      position: resolvedPosition,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'teachers', targetTeacherId), {
      id: targetTeacherId,
      orderNo: Math.max(0, Math.min(LIMITS.TEACHER_ORDER_MAX, Math.trunc(input.nextOrderNo || 1))),
      fullName: safeName,
      birthPlace: '',
      birthDate: '',
      gender: input.gender || 'Laki-laki',
      nik: cleanNik,
      nuptkNpkPegId: '',
      tmt: '',
      position: resolvedPosition,
      phone: clampString(input.phone || '', LIMITS.TEACHER_PHONE_MAX),
      address: '',
      teacherUid: newUid,
      isActive: true,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (oldUid && oldUid !== newUid) {
    for (const cid of homeroomClassIds) {
      batch.update(doc(db, 'classes', cid), {
        homeroomTeacherUid: newUid,
        homeroomTeacherName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  }
  if (input.setAsHomeroom && cleanClassIds.length > 0) {
    for (const cid of cleanClassIds) {
      batch.update(doc(db, 'classes', cid), {
        homeroomTeacherUid: newUid,
        homeroomTeacherName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();

  if (cleanClassIds.length > 0) {
    await syncTeacherUidAcrossClassCollections({
      teacherUid: newUid,
      addClassIds: cleanClassIds,
      removeClassIds: [],
      classes: classList,
    });
    if (oldUid && oldUid !== newUid) {
      await syncTeacherUidAcrossClassCollections({
        teacherUid: oldUid,
        addClassIds: [],
        removeClassIds: cleanClassIds,
        classes: classList,
      });
    }
  }

  return {
    teacherId: targetTeacherId,
    teacherUid: newUid,
    nik: cleanNik,
    fullName: safeName,
    classIds: cleanClassIds,
    classNames,
    isHomeroom,
    password: cleanPassword,
  };
}

async function postPasswordApi<T>(endpoint: string, payload: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new PasswordApiError('Sesi autentikasi tidak ditemukan. Silakan masuk ulang.', 401);
  }
  const token = await user.getIdToken();
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (networkErr) {
    throw new PasswordApiError(
      networkErr instanceof Error ? networkErr.message : 'Gagal menghubungi server API.',
      0
    );
  }

  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const serverMessage =
      parsed && typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : `Permintaan ke server gagal (${response.status}).`;
    throw new PasswordApiError(serverMessage, response.status);
  }

  return (parsed || {}) as T;
}

export interface ProvisionedStudentCredential {
  studentId: string;
  studentUid: string;
  nisn: string;
  fullName: string;
  className: string;
  password: string;
}

export interface ProvisionStudentBatchFailure {
  studentId: string;
  nisn: string;
  fullName: string;
  reason: string;
}

export async function provisionStudentNisnAccount(input: {
  student: StudentRecord;
  password: string;
}): Promise<ProvisionedStudentCredential> {
  const cleanNisn = normalizeNisnUsername(input.student.nisn);
  if (!cleanNisn || cleanNisn.length < 4) {
    throw new Error(`NISN siswa "${input.student.fullName}" tidak valid (minimal 4 karakter alfanumerik).`);
  }
  const cleanPassword = input.password.trim();
  if (cleanPassword.length < 6) {
    throw new Error('Password awal siswa minimal 6 karakter.');
  }

  try {
    return await postPasswordApi<ProvisionedStudentCredential>('/api/passwords/provision-student', {
      studentId: input.student.id,
      password: cleanPassword,
    });
  } catch (err) {
    if (!shouldFallbackToClientProvisioning(err)) throw err;
    return clientResetOrProvisionStudent({
      student: input.student,
      password: cleanPassword,
    });
  }
}

export async function provisionStudentNisnAccountsBatch(input: {
  students: StudentRecord[];
  passwordMode: 'random' | 'uniform';
  uniformPassword?: string;
}): Promise<{
  created: ProvisionedStudentCredential[];
  failed: ProvisionStudentBatchFailure[];
}> {
  const items = input.students.map((stu) => ({
    student: stu,
    studentId: stu.id,
    nisn: stu.nisn,
    fullName: stu.fullName,
    password:
      input.passwordMode === 'uniform'
        ? (input.uniformPassword || '').trim()
        : generateStudentInitialPassword(),
  }));

  const created: ProvisionedStudentCredential[] = [];
  const failed: ProvisionStudentBatchFailure[] = [];

  for (let i = 0; i < items.length; i += 250) {
    const chunk = items.slice(i, i + 250);
    try {
      const res = await postPasswordApi<{
        results: Array<{
          newPassword: string;
          identifier: string;
          fullName: string;
          studentId: string;
          studentUid: string;
          className: string;
        }>;
        failures: ProvisionStudentBatchFailure[];
      }>('/api/passwords/batch-students', {
        items: chunk.map(({ student: _s, ...rest }) => rest),
      });

      for (const item of res.results || []) {
        created.push({
          studentId: item.studentId,
          studentUid: item.studentUid,
          nisn: item.identifier,
          fullName: item.fullName,
          className: item.className,
          password: item.newPassword,
        });
      }
      for (const fail of res.failures || []) {
        failed.push(fail);
      }
    } catch (err) {
      if (!shouldFallbackToClientProvisioning(err)) throw err;
      let rateLimited = false;
      for (const entry of chunk) {
        if (rateLimited) {
          failed.push({
            studentId: entry.studentId,
            nisn: entry.nisn,
            fullName: entry.fullName,
            reason: new FirebaseRateLimitError().message,
          });
          continue;
        }
        try {
          const cred = await clientResetOrProvisionStudent({
            student: entry.student,
            password: entry.password,
          });
          created.push(cred);
          await new Promise((r) => setTimeout(r, 150));
        } catch (itemErr) {
          if (isFirebaseRateLimitError(itemErr)) rateLimited = true;
          failed.push({
            studentId: entry.studentId,
            nisn: entry.nisn,
            fullName: entry.fullName,
            reason: itemErr instanceof Error ? itemErr.message : 'Gagal membuat akun siswa.',
          });
        }
      }
    }
  }

  return { created, failed };
}

// =============================================================================
// Teacher NIK Accounts Provisioning & Class Assignment Service
// =============================================================================

export interface ProvisionedTeacherCredential {
  teacherId: string;
  teacherUid: string;
  nik: string;
  fullName: string;
  classIds: string[];
  classNames: string[];
  isHomeroom: boolean;
  password: string;
}

export interface ProvisionTeacherBatchFailure {
  teacherId: string;
  nik: string;
  fullName: string;
  reason: string;
}

export async function provisionTeacherNikAccount(input: {
  teacher?: TeacherRecord;
  fullName: string;
  nik: string;
  position?: string;
  gender?: TeacherGender;
  phone?: string;
  nextOrderNo?: number;
  password: string;
  classIds: string[];
  classes: SchoolClass[];
  setAsHomeroom?: boolean;
  actorUid?: string;
}): Promise<ProvisionedTeacherCredential> {
  const cleanNik = normalizeNikUsername(input.nik);
  if (!cleanNik || cleanNik.length < 4) {
    throw new Error(
      `NIK guru "${input.fullName}" tidak valid (minimal 4 karakter huruf/angka, maksimal 30 karakter).`
    );
  }
  const cleanPassword = input.password.trim();
  if (cleanPassword.length < 6) {
    throw new Error('Password awal guru minimal 6 karakter.');
  }
  const safeName = clampString(input.fullName.trim(), LIMITS.DISPLAY_NAME_MAX);
  if (safeName.length < 2) {
    throw new Error('Nama lengkap guru minimal 2 karakter.');
  }
  if (input.classIds.length === 0) {
    throw new Error('Pilih minimal 1 kelas yang diampu guru agar akses kelas aktif.');
  }

  try {
    return await postPasswordApi<ProvisionedTeacherCredential>('/api/passwords/provision-teacher', {
      teacherId: input.teacher?.id,
      fullName: safeName,
      nik: cleanNik,
      position: input.position,
      gender: input.gender,
      phone: input.phone,
      nextOrderNo: input.nextOrderNo,
      password: cleanPassword,
      classIds: input.classIds,
      setAsHomeroom: Boolean(input.setAsHomeroom),
    });
  } catch (err) {
    if (!shouldFallbackToClientProvisioning(err)) throw err;
    return clientProvisionOrResetTeacher({
      ...input,
      fullName: safeName,
      nik: cleanNik,
      password: cleanPassword,
    });
  }
}

export async function provisionTeacherNikAccountsBatch(input: {
  entries: Array<{
    teacher: TeacherRecord;
    classIds: string[];
    setAsHomeroom?: boolean;
  }>;
  classes: SchoolClass[];
  passwordMode: 'random' | 'uniform';
  uniformPassword?: string;
  actorUid?: string;
}): Promise<{
  created: ProvisionedTeacherCredential[];
  failed: ProvisionTeacherBatchFailure[];
}> {
  const entriesPayload = input.entries.map((item) => ({
    teacher: item.teacher,
    teacherId: item.teacher.id,
    fullName: item.teacher.fullName,
    nik: item.teacher.nik || '',
    password:
      input.passwordMode === 'uniform'
        ? (input.uniformPassword || '').trim()
        : generateTeacherInitialPassword(),
    classIds: item.classIds,
    setAsHomeroom: Boolean(item.setAsHomeroom),
  }));

  const created: ProvisionedTeacherCredential[] = [];
  const failed: ProvisionTeacherBatchFailure[] = [];

  for (let i = 0; i < entriesPayload.length; i += 250) {
    const chunk = entriesPayload.slice(i, i + 250);
    try {
      const res = await postPasswordApi<{
        created: ProvisionedTeacherCredential[];
        failed: ProvisionTeacherBatchFailure[];
      }>('/api/passwords/provision-teacher-batch', {
        entries: chunk.map(({ teacher: _t, ...rest }) => rest),
      });

      for (const c of res.created || []) created.push(c);
      for (const f of res.failed || []) failed.push(f);
    } catch (err) {
      if (!shouldFallbackToClientProvisioning(err)) throw err;
      let rateLimited = false;
      for (const item of chunk) {
        if (rateLimited) {
          failed.push({
            teacherId: item.teacherId,
            nik: item.nik,
            fullName: item.fullName,
            reason: new FirebaseRateLimitError().message,
          });
          continue;
        }
        try {
          const cred = await clientProvisionOrResetTeacher({
            teacher: item.teacher,
            teacherId: item.teacherId,
            fullName: item.fullName,
            nik: item.nik,
            password: item.password,
            classIds: item.classIds,
            classes: input.classes,
            setAsHomeroom: item.setAsHomeroom,
            actorUid: input.actorUid,
          });
          created.push(cred);
          await new Promise((r) => setTimeout(r, 150));
        } catch (itemErr) {
          if (isFirebaseRateLimitError(itemErr)) rateLimited = true;
          failed.push({
            teacherId: item.teacherId,
            nik: item.nik,
            fullName: item.fullName,
            reason: itemErr instanceof Error ? itemErr.message : 'Gagal membuat akun guru.',
          });
        }
      }
    }
  }

  return { created, failed };
}

export async function updateTeacherAssignedClasses(input: {
  user: UserProfile;
  classes: SchoolClass[];
  newClassIds: string[];
  teacherRecord?: TeacherRecord;
  setAsHomeroom?: boolean;
}) {
  const path = `users/${input.user.uid}`;
  const classMap = new Map(input.classes.map((c) => [c.id, c]));
  const cleanNewIds = Array.from(new Set(input.newClassIds))
    .filter((cid) => classMap.has(cid))
    .slice(0, LIMITS.CLASS_IDS_MAX);
  const oldIds = input.user.classIds || [];
  const addedClassIds = cleanNewIds.filter((cid) => !oldIds.includes(cid));
  const removedClassIds = oldIds.filter((cid) => !cleanNewIds.includes(cid));
  const newClassNames = cleanNewIds
    .map((cid) => classMap.get(cid)?.name || '')
    .filter(Boolean);
  const deptLabel = newClassNames.join(', ').slice(0, 80);

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', input.user.uid), {
    classIds: cleanNewIds,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'publicProfiles', input.user.uid),
    {
      uid: input.user.uid,
      displayName: input.user.displayName,
      roleLabel: 'Guru',
      departmentOrClass: deptLabel,
      isPublic: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (input.setAsHomeroom && cleanNewIds.length > 0) {
    for (const cid of cleanNewIds) {
      batch.update(doc(db, 'classes', cid), {
        homeroomTeacherUid: input.user.uid,
        homeroomTeacherName: clampString(input.user.displayName, LIMITS.DISPLAY_NAME_MAX),
        updatedAt: serverTimestamp(),
      });
    }
    if (input.teacherRecord) {
      batch.update(doc(db, 'teachers', input.teacherRecord.id), {
        position: clampString(`Wali Kelas ${newClassNames[0] || ''}`.trim(), LIMITS.TEACHER_POSITION_MAX),
        updatedAt: serverTimestamp(),
      });
    }
  }

  for (const cid of removedClassIds) {
    const cls = classMap.get(cid);
    if (cls && cls.homeroomTeacherUid === input.user.uid) {
      batch.update(doc(db, 'classes', cid), {
        homeroomTeacherUid: 'unassigned',
        homeroomTeacherName: 'Belum Ditentukan',
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  await syncTeacherUidAcrossClassCollections({
    teacherUid: input.user.uid,
    addClassIds: addedClassIds,
    removeClassIds: removedClassIds,
    classes: input.classes,
  });
}

// =============================================================================
// Grades (Buku Nilai Akademik Siswa) Service
// =============================================================================

export async function createGradeRecord(input: {
  student: StudentRecord;
  classId: string;
  className: string;
  subject: string;
  assessmentType: AssessmentType;
  title: string;
  score: number;
  maxScore?: number;
  notes?: string;
  semester: SemesterType;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
}) {
  const id = makeDocId('grd');
  const path = `grades/${id}`;

  const parentUids = Array.isArray(input.student.parentUids)
    ? input.student.parentUids.slice(0, 4).map((u) => clampString(u, 128))
    : [];

  try {
    const safeScore = Math.max(0, Math.min(100, Math.round(Number(input.score) || 0)));
    const safeStudentUid = clampString(input.student.studentUid || '', 128);
    await setDoc(doc(db, 'grades', id), {
      id,
      studentId: sanitizeIdToken(input.student.id, ''),
      studentName: clampString(input.student.fullName, 100),
      studentUid: safeStudentUid,
      parentUids,
      classId: sanitizeIdToken(input.classId, 'class_all'),
      className: clampString(input.className, 60),
      subject: clampString(input.subject, 60),
      assessmentType: input.assessmentType,
      title: clampString(input.title, 120),
      score: safeScore,
      maxScore: 100,
      notes: clampString(input.notes || '', 400),
      semester: input.semester,
      teacherUid: sanitizeIdToken(input.teacherUid, ''),
      teacherName: clampString(input.teacherName, 100),
      teacherUids: mergeTeacherUids([input.teacherUid], input.student.teacherUids, input.teacherUids),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const pushTargets = Array.from(new Set([safeStudentUid, ...parentUids].filter(Boolean)));
    if (pushTargets.length > 0) {
      void dispatchBackgroundPush({
        title: `Nilai Baru · ${clampString(input.subject, 40)} (${input.assessmentType})`,
        message: `${clampString(input.student.fullName, 60)}: ${clampString(input.title, 80)} — Skor ${safeScore}/100.`,
        targetUids: pushTargets,
        kind: 'nilai',
        tag: `grade_${id}`,
        url: '/?tab=nilai',
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGradeRecord(
  gradeId: string,
  input: {
    subject?: string;
    assessmentType?: AssessmentType;
    title?: string;
    score?: number;
    notes?: string;
    semester?: SemesterType;
    studentUid?: string;
    parentUids?: string[];
  }
) {
  const path = `grades/${gradeId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.subject !== undefined) patch.subject = clampString(input.subject, 60);
    if (input.assessmentType !== undefined) patch.assessmentType = input.assessmentType;
    if (input.title !== undefined) patch.title = clampString(input.title, 120);
    if (input.score !== undefined) {
      patch.score = Math.max(0, Math.min(100, Math.round(Number(input.score) || 0)));
    }
    if (input.notes !== undefined) patch.notes = clampString(input.notes, 400);
    if (input.semester !== undefined) patch.semester = input.semester;
    if (input.studentUid !== undefined) patch.studentUid = clampString(input.studentUid, 128);
    if (input.parentUids !== undefined) {
      patch.parentUids = input.parentUids.slice(0, 4).map((u) => clampString(u, 128));
    }

    await updateDoc(doc(db, 'grades', gradeId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGradeRecord(gradeId: string) {
  const path = `grades/${gradeId}`;
  try {
    await deleteDoc(doc(db, 'grades', gradeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =============================================================================
// Student Disciplinary Violations (Buku Kedisiplinan / BK) Service
// =============================================================================

export async function createStudentViolation(input: {
  student: StudentRecord;
  date: string;
  academicYear: string;
  category: string;
  description: string;
  points: number;
  sanction?: string;
  status?: ViolationStatus;
  reportedByUid: string;
  reportedByName: string;
  teacherUids?: string[];
}) {
  const id = makeDocId('vio');
  const path = `studentViolations/${id}`;

  const parentUids = Array.isArray(input.student.parentUids)
    ? input.student.parentUids.slice(0, 4).map((u) => clampString(u, 128))
    : [];

  try {
    await setDoc(doc(db, 'studentViolations', id), {
      id,
      studentId: sanitizeIdToken(input.student.id, ''),
      studentName: clampString(input.student.fullName, 100),
      studentUid: clampString(input.student.studentUid || '', 128),
      parentUids,
      classId: sanitizeIdToken(input.student.classId, 'class_all'),
      className: clampString(input.student.className, 60),
      date: input.date,
      academicYear: clampString(input.academicYear || '2026/2027', 20),
      category: clampString(input.category, 80),
      description: clampString(input.description, 500),
      points: Math.max(1, Math.min(100, Math.trunc(Number(input.points) || 5))),
      sanction: clampString(input.sanction || '', 300),
      status: input.status || 'Dalam Pembinaan',
      reportedByUid: sanitizeIdToken(input.reportedByUid, ''),
      reportedByName: clampString(input.reportedByName, 100),
      teacherUids: mergeTeacherUids([input.reportedByUid], input.student.teacherUids, input.teacherUids),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudentViolation(
  violationId: string,
  input: {
    date?: string;
    academicYear?: string;
    category?: string;
    description?: string;
    points?: number;
    sanction?: string;
    status?: ViolationStatus;
    studentUid?: string;
    parentUids?: string[];
  }
) {
  const path = `studentViolations/${violationId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.date !== undefined) patch.date = input.date;
    if (input.academicYear !== undefined) patch.academicYear = clampString(input.academicYear, 20);
    if (input.category !== undefined) patch.category = clampString(input.category, 80);
    if (input.description !== undefined) patch.description = clampString(input.description, 500);
    if (input.points !== undefined) {
      patch.points = Math.max(1, Math.min(100, Math.trunc(Number(input.points) || 5)));
    }
    if (input.sanction !== undefined) patch.sanction = clampString(input.sanction, 300);
    if (input.status !== undefined) patch.status = input.status;
    if (input.studentUid !== undefined) patch.studentUid = clampString(input.studentUid, 128);
    if (input.parentUids !== undefined) {
      patch.parentUids = input.parentUids.slice(0, 4).map((u) => clampString(u, 128));
    }

    await updateDoc(doc(db, 'studentViolations', violationId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudentViolation(violationId: string) {
  const path = `studentViolations/${violationId}`;
  try {
    await deleteDoc(doc(db, 'studentViolations', violationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createTeachingJournal(input: {
  date: string;
  semester: SemesterType;
  schoolClass: SchoolClass;
  subject: string;
  lessonHours: string;
  topic: string;
  activities: string;
  method: string;
  presentCount: number;
  absentCount: number;
  absentNotes: string;
  reflection: string;
  status: TeachingJournalStatus;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  scheduleId?: string;
}) {
  const id = makeDocId('jrn');
  const path = `teachingJournals/${id}`;
  const safeDate = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
  const safePresent = Math.max(0, Math.min(100, Math.trunc(Number(input.presentCount) || 0)));
  const safeAbsent = Math.max(0, Math.min(100, Math.trunc(Number(input.absentCount) || 0)));
  const cleanScheduleId = input.scheduleId ? sanitizeIdToken(input.scheduleId, '') : '';

  try {
    await setDoc(doc(db, 'teachingJournals', id), {
      id,
      date: safeDate,
      semester: input.semester,
      classId: input.schoolClass.id,
      className: clampString(input.schoolClass.name, 60),
      subject: clampString(input.subject, 80),
      lessonHours: clampString(input.lessonHours, 30),
      topic: clampString(input.topic, 200),
      activities: clampString(input.activities, 1200),
      method: clampString(input.method || '', 160),
      presentCount: safePresent,
      absentCount: safeAbsent,
      absentNotes: clampString(input.absentNotes || '', 300),
      reflection: clampString(input.reflection || '', 600),
      status: input.status,
      teacherUid: sanitizeIdToken(input.teacherUid, ''),
      teacherName: clampString(input.teacherName, 100),
      teacherUids: mergeTeacherUids(
        [input.teacherUid, input.schoolClass.homeroomTeacherUid],
        input.teacherUids
      ),
      ...(cleanScheduleId ? { scheduleId: cleanScheduleId } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTeachingJournal(
  journalId: string,
  input: {
    date?: string;
    semester?: SemesterType;
    schoolClass?: SchoolClass;
    subject?: string;
    lessonHours?: string;
    topic?: string;
    activities?: string;
    method?: string;
    presentCount?: number;
    absentCount?: number;
    absentNotes?: string;
    reflection?: string;
    status?: TeachingJournalStatus;
    teacherUids?: string[];
    scheduleId?: string;
  }
) {
  const path = `teachingJournals/${journalId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.date !== undefined) {
      patch.date = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
    }
    if (input.semester !== undefined) patch.semester = input.semester;
    if (input.schoolClass !== undefined) {
      patch.classId = input.schoolClass.id;
      patch.className = clampString(input.schoolClass.name, 60);
    }
    if (input.subject !== undefined) patch.subject = clampString(input.subject, 80);
    if (input.lessonHours !== undefined) patch.lessonHours = clampString(input.lessonHours, 30);
    if (input.topic !== undefined) patch.topic = clampString(input.topic, 200);
    if (input.activities !== undefined) patch.activities = clampString(input.activities, 1200);
    if (input.method !== undefined) patch.method = clampString(input.method, 160);
    if (input.presentCount !== undefined) {
      patch.presentCount = Math.max(0, Math.min(100, Math.trunc(Number(input.presentCount) || 0)));
    }
    if (input.absentCount !== undefined) {
      patch.absentCount = Math.max(0, Math.min(100, Math.trunc(Number(input.absentCount) || 0)));
    }
    if (input.absentNotes !== undefined) patch.absentNotes = clampString(input.absentNotes, 300);
    if (input.reflection !== undefined) patch.reflection = clampString(input.reflection, 600);
    if (input.status !== undefined) patch.status = input.status;
    if (input.teacherUids !== undefined) {
      patch.teacherUids = mergeTeacherUids([], input.teacherUids);
    }
    if (input.scheduleId !== undefined) {
      patch.scheduleId = input.scheduleId ? sanitizeIdToken(input.scheduleId, '') : '';
    }

    await updateDoc(doc(db, 'teachingJournals', journalId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTeachingJournal(journalId: string) {
  const path = `teachingJournals/${journalId}`;
  try {
    await deleteDoc(doc(db, 'teachingJournals', journalId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =============================================================================
// Class Schedule Services (Jadwal Pelajaran Terstruktur)
// =============================================================================

export async function createClassSchedule(input: {
  schoolClass: SchoolClass;
  dayOfWeek: ScheduleDay;
  lessonHours: string;
  startTime: string;
  endTime: string;
  subject: string;
  teacherUid?: string;
  teacherName: string;
  teacherUids?: string[];
  room?: string;
  academicYear?: string;
  semester: SemesterType;
  isActive?: boolean;
  createdBy: string;
}) {
  const id = makeDocId('sch');
  const path = `classSchedules/${id}`;
  const safeStart = TIME_PATTERN.test(input.startTime) ? input.startTime : '07:00';
  const safeEnd = TIME_PATTERN.test(input.endTime) ? input.endTime : '08:10';
  const safeTeacherUid = sanitizeIdToken(
    input.teacherUid || input.schoolClass.homeroomTeacherUid || input.createdBy,
    'unassigned'
  );

  try {
    await setDoc(doc(db, 'classSchedules', id), {
      id,
      classId: input.schoolClass.id,
      className: clampString(input.schoolClass.name, 60),
      dayOfWeek: input.dayOfWeek,
      lessonHours: clampString(input.lessonHours || '1-2', 30),
      startTime: safeStart,
      endTime: safeEnd,
      subject: clampString(input.subject, 80),
      teacherUid: safeTeacherUid,
      teacherName: clampString(input.teacherName || input.schoolClass.homeroomTeacherName, 100),
      teacherUids: mergeTeacherUids(
        [input.createdBy, safeTeacherUid, input.schoolClass.homeroomTeacherUid],
        input.teacherUids
      ),
      room: clampString(input.room || input.schoolClass.name, 60),
      academicYear: clampString(input.academicYear || input.schoolClass.academicYear || '2026/2027', 20),
      semester: input.semester,
      isActive: input.isActive !== false,
      createdBy: sanitizeIdToken(input.createdBy, 'admin'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateClassSchedule(
  scheduleId: string,
  input: {
    schoolClass?: SchoolClass;
    dayOfWeek?: ScheduleDay;
    lessonHours?: string;
    startTime?: string;
    endTime?: string;
    subject?: string;
    teacherUid?: string;
    teacherName?: string;
    teacherUids?: string[];
    room?: string;
    academicYear?: string;
    semester?: SemesterType;
    isActive?: boolean;
  }
) {
  const path = `classSchedules/${scheduleId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.schoolClass !== undefined) {
      patch.classId = input.schoolClass.id;
      patch.className = clampString(input.schoolClass.name, 60);
    }
    if (input.dayOfWeek !== undefined) patch.dayOfWeek = input.dayOfWeek;
    if (input.lessonHours !== undefined) patch.lessonHours = clampString(input.lessonHours, 30);
    if (input.startTime !== undefined) {
      patch.startTime = TIME_PATTERN.test(input.startTime) ? input.startTime : '07:00';
    }
    if (input.endTime !== undefined) {
      patch.endTime = TIME_PATTERN.test(input.endTime) ? input.endTime : '08:10';
    }
    if (input.subject !== undefined) patch.subject = clampString(input.subject, 80);
    if (input.teacherUid !== undefined) {
      patch.teacherUid = sanitizeIdToken(input.teacherUid, 'unassigned');
    }
    if (input.teacherName !== undefined) patch.teacherName = clampString(input.teacherName, 100);
    if (input.teacherUids !== undefined) {
      patch.teacherUids = mergeTeacherUids(
        input.teacherUid ? [input.teacherUid] : [],
        input.teacherUids
      );
    }
    if (input.room !== undefined) patch.room = clampString(input.room, 60);
    if (input.academicYear !== undefined) patch.academicYear = clampString(input.academicYear, 20);
    if (input.semester !== undefined) patch.semester = input.semester;
    if (input.isActive !== undefined) patch.isActive = input.isActive;

    await updateDoc(doc(db, 'classSchedules', scheduleId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteClassSchedule(scheduleId: string) {
  const path = `classSchedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'classSchedules', scheduleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchCreateClassSchedules(
  entries: Array<{
    schoolClass: SchoolClass;
    dayOfWeek: ScheduleDay;
    lessonHours: string;
    startTime: string;
    endTime: string;
    subject: string;
    teacherUid?: string;
    teacherName: string;
    teacherUids?: string[];
    room?: string;
    academicYear?: string;
    semester: SemesterType;
    createdBy: string;
  }>
): Promise<number> {
  if (entries.length === 0) return 0;
  const CHUNK_SIZE = 350;
  let inserted = 0;

  try {
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const id = makeDocId('sch');
        const safeTeacherUid = sanitizeIdToken(
          item.teacherUid || item.schoolClass.homeroomTeacherUid || item.createdBy,
          'unassigned'
        );
        batch.set(doc(db, 'classSchedules', id), {
          id,
          classId: item.schoolClass.id,
          className: clampString(item.schoolClass.name, 60),
          dayOfWeek: item.dayOfWeek,
          lessonHours: clampString(item.lessonHours || '1-2', 30),
          startTime: TIME_PATTERN.test(item.startTime) ? item.startTime : '07:00',
          endTime: TIME_PATTERN.test(item.endTime) ? item.endTime : '08:10',
          subject: clampString(item.subject, 80),
          teacherUid: safeTeacherUid,
          teacherName: clampString(item.teacherName || item.schoolClass.homeroomTeacherName, 100),
          teacherUids: mergeTeacherUids(
            [item.createdBy, safeTeacherUid, item.schoolClass.homeroomTeacherUid],
            item.teacherUids
          ),
          room: clampString(item.room || item.schoolClass.name, 60),
          academicYear: clampString(item.academicYear || item.schoolClass.academicYear || '2026/2027', 20),
          semester: item.semester,
          isActive: true,
          createdBy: sanitizeIdToken(item.createdBy, 'admin'),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      inserted += chunk.length;
    }
    return inserted;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'classSchedules');
    return inserted;
  }
}

// =============================================================================
// Managed Password Reset Services (Guru NIK & Siswa NISN)
// =============================================================================

export interface ResetManagedPasswordResult {
  success: boolean;
  message: string;
  newPassword: string;
  authUpdated: boolean;
  identifier: string;
  fullName: string;
  role: 'guru' | 'siswa';
}

export async function backfillStudentRecordsWithUid(
  studentId: string,
  studentUid: string
): Promise<void> {
  try {
    const attSnap = await getDocs(
      query(collection(db, 'attendance'), where('studentId', '==', studentId))
    );
    if (!attSnap.empty) {
      const attBatch = writeBatch(db);
      for (const attDoc of attSnap.docs) {
        attBatch.update(attDoc.ref, { studentUid, updatedAt: serverTimestamp() });
      }
      await attBatch.commit();
    }
  } catch (err) {
    console.warn('Backfill attendance studentUid skipped:', err);
  }

  try {
    const grdSnap = await getDocs(
      query(collection(db, 'grades'), where('studentId', '==', studentId))
    );
    if (!grdSnap.empty) {
      const grdBatch = writeBatch(db);
      for (const gDoc of grdSnap.docs) {
        grdBatch.update(gDoc.ref, { studentUid, updatedAt: serverTimestamp() });
      }
      await grdBatch.commit();
    }
  } catch (err) {
    console.warn('Backfill grades studentUid skipped:', err);
  }

  try {
    const vioSnap = await getDocs(
      query(collection(db, 'studentViolations'), where('studentId', '==', studentId))
    );
    if (!vioSnap.empty) {
      const vioBatch = writeBatch(db);
      for (const vDoc of vioSnap.docs) {
        vioBatch.update(vDoc.ref, { studentUid, updatedAt: serverTimestamp() });
      }
      await vioBatch.commit();
    }
  } catch (err) {
    console.warn('Backfill violations studentUid skipped:', err);
  }

  try {
    const subSnap = await getDocs(
      query(collection(db, 'lmsSubmissions'), where('studentId', '==', studentId))
    );
    if (!subSnap.empty) {
      const subBatch = writeBatch(db);
      for (const sDoc of subSnap.docs) {
        subBatch.update(sDoc.ref, { studentUid, updatedAt: serverTimestamp() });
      }
      await subBatch.commit();
    }
  } catch (err) {
    console.warn('Backfill lmsSubmissions studentUid skipped:', err);
  }
}

export async function resetManagedAccountPassword(input: {
  role: 'guru' | 'siswa';
  studentId?: string;
  teacherId?: string;
  newPassword: string;
}): Promise<ResetManagedPasswordResult> {
  const cleanNewPassword = input.newPassword.trim();
  if (cleanNewPassword.length < 6) {
    throw new Error('Password baru minimal 6 karakter.');
  }

  try {
    return await postPasswordApi<ResetManagedPasswordResult>('/api/passwords/reset', {
      role: input.role,
      studentId: input.studentId,
      teacherId: input.teacherId,
      newPassword: cleanNewPassword,
    });
  } catch (err) {
    if (!shouldFallbackToClientProvisioning(err)) throw err;

    if (input.role === 'guru') {
      if (!input.teacherId) {
        throw new Error('ID guru wajib dipilih untuk reset password.');
      }
      const cred = await clientProvisionOrResetTeacher({
        teacherId: input.teacherId,
        password: cleanNewPassword,
      });
      return {
        success: true,
        message: `Password baru untuk ${cred.fullName} (NIK ${cred.nik}) berhasil disimpan.`,
        newPassword: cred.password,
        authUpdated: true,
        identifier: cred.nik,
        fullName: cred.fullName,
        role: 'guru',
      };
    }

    if (!input.studentId) {
      throw new Error('ID siswa wajib dipilih untuk reset password.');
    }
    const stuSnap = await getDoc(doc(db, 'students', input.studentId));
    if (!stuSnap.exists()) {
      throw new Error('Data siswa tidak ditemukan di database.');
    }
    const stu = { ...(stuSnap.data() as StudentRecord), id: stuSnap.id };
    const cred = await clientResetOrProvisionStudent({
      student: stu,
      password: cleanNewPassword,
    });
    return {
      success: true,
      message: `Password baru untuk ${cred.fullName} (NISN ${cred.nisn}) berhasil disimpan.`,
      newPassword: cred.password,
      authUpdated: true,
      identifier: cred.nisn,
      fullName: cred.fullName,
      role: 'siswa',
    };
  }
}

export async function batchResetStudentPasswords(input: {
  students: StudentRecord[];
  passwordMode: 'random' | 'uniform';
  uniformPassword?: string;
}): Promise<{
  results: ResetManagedPasswordResult[];
  failures: Array<{ studentId: string; fullName: string; reason: string }>;
}> {
  const items = input.students
    .filter((stu) => Boolean(normalizeNisnUsername(stu.nisn)))
    .map((stu) => ({
      student: stu,
      studentId: stu.id,
      nisn: normalizeNisnUsername(stu.nisn),
      fullName: stu.fullName,
      password:
        input.passwordMode === 'uniform'
          ? (input.uniformPassword || '').trim()
          : generateStudentInitialPassword(),
    }));

  const results: ResetManagedPasswordResult[] = [];
  const failures: Array<{ studentId: string; fullName: string; reason: string }> = [];

  for (let i = 0; i < items.length; i += 250) {
    const chunk = items.slice(i, i + 250);
    try {
      const res = await postPasswordApi<{
        results: ResetManagedPasswordResult[];
        failures: Array<{ studentId: string; fullName: string; reason: string }>;
      }>('/api/passwords/batch-students', {
        items: chunk.map(({ student: _s, ...rest }) => rest),
      });

      for (const r of res.results || []) results.push(r);
      for (const f of res.failures || []) failures.push(f);
    } catch (err) {
      if (!shouldFallbackToClientProvisioning(err)) throw err;
      let rateLimited = false;
      for (const entry of chunk) {
        if (rateLimited) {
          failures.push({
            studentId: entry.studentId,
            fullName: entry.fullName,
            reason: new FirebaseRateLimitError().message,
          });
          continue;
        }
        try {
          const cred = await clientResetOrProvisionStudent({
            student: entry.student,
            password: entry.password,
          });
          results.push({
            success: true,
            message: `Password siswa ${cred.fullName} berhasil diperbarui.`,
            newPassword: cred.password,
            authUpdated: true,
            identifier: cred.nisn,
            fullName: cred.fullName,
            role: 'siswa',
          });
          await new Promise((r) => setTimeout(r, 150));
        } catch (itemErr) {
          if (isFirebaseRateLimitError(itemErr)) rateLimited = true;
          failures.push({
            studentId: entry.studentId,
            fullName: entry.fullName,
            reason: itemErr instanceof Error ? itemErr.message : 'Gagal reset password siswa.',
          });
        }
      }
    }
  }

  return { results, failures };
}

export async function clearStudentPassword(input: {
  student: StudentRecord;
}): Promise<boolean> {
  try {
    const res = await postPasswordApi<{ cleared: boolean }>('/api/passwords/clear-student', {
      studentId: input.student.id,
    });
    return Boolean(res.cleared);
  } catch (err) {
    if (!shouldFallbackToClientProvisioning(err)) throw err;
    return clientClearStudentPasswordAccount(input.student);
  }
}

export async function clearStudentPasswordsBatch(input: {
  students: StudentRecord[];
}): Promise<{ clearedCount: number; failedCount: number }> {
  const studentIds = input.students.map((s) => s.id).filter(Boolean);
  let clearedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < studentIds.length; i += 250) {
    const chunk = input.students.slice(i, i + 250);
    const chunkIds = chunk.map((s) => s.id).filter(Boolean);
    try {
      const res = await postPasswordApi<{ clearedCount: number; failedCount: number }>(
        '/api/passwords/clear-student-batch',
        { studentIds: chunkIds }
      );
      clearedCount += Number(res.clearedCount) || 0;
      failedCount += Number(res.failedCount) || 0;
    } catch (err) {
      if (!shouldFallbackToClientProvisioning(err)) throw err;
      for (const stu of chunk) {
        try {
          await clientClearStudentPasswordAccount(stu);
          clearedCount += 1;
        } catch {
          failedCount += 1;
        }
      }
    }
  }

  return { clearedCount, failedCount };
}

export async function clearLegacyStudentPasswordsOnce(): Promise<{
  ran: boolean;
  clearedCount: number;
  scrubbedCreds?: number;
}> {
  try {
    return await postPasswordApi<{
      ran: boolean;
      clearedCount: number;
      scrubbedCreds?: number;
    }>('/api/passwords/clear-legacy-students', {});
  } catch (err) {
    console.warn('clearLegacyStudentPasswordsOnce skipped:', err);
    return { ran: false, clearedCount: 0 };
  }
}

export async function saveSpmbRegistrant(input: {
  existing?: SpmbRegistrantRecord;
  orderNo: number;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  nik: string;
  nisn: string;
  fatherName: string;
  motherName: string;
  address: string;
  previousSchool?: string;
  academicYear?: string;
  registrationDate?: string;
  status?: SpmbRegistrationStatus;
  notes?: string;
  isPublic?: boolean;
  adminUid: string;
  adminName: string;
}) {
  const id = input.existing?.id || makeDocId('spmb');
  const path = `spmbRegistrants/${id}`;
  const cleanName = clampString(input.fullName, LIMITS.DISPLAY_NAME_MAX);
  if (cleanName.length < 2) {
    throw new Error('Nama calon siswa minimal 2 karakter.');
  }

  const cleanOrderNo = Number.isFinite(input.orderNo)
    ? Math.max(0, Math.min(LIMITS.TEACHER_ORDER_MAX, Math.round(input.orderNo)))
    : 1;
  const cleanBirthPlace = clampString(input.birthPlace || '', LIMITS.TEACHER_BIRTH_PLACE_MAX);
  const cleanBirthDate = clampString(input.birthDate || '', LIMITS.TEACHER_DATE_MAX);
  const cleanNik = clampString(input.nik || '', LIMITS.NIK_MAX);
  const cleanNisn = clampString(input.nisn || '', LIMITS.NISN_MAX);
  const cleanFather = clampString(input.fatherName || '', LIMITS.PARENT_NAME_MAX);
  const cleanMother = clampString(input.motherName || '', LIMITS.PARENT_NAME_MAX);
  const cleanAddress = clampString(input.address || '', LIMITS.ADDRESS_MAX);
  const cleanPreviousSchool = clampString(input.previousSchool || '', LIMITS.SCHOOL_NAME_MAX);
  const cleanYear = clampString(input.academicYear || '2026/2027', LIMITS.ACADEMIC_YEAR_MAX) || '2026/2027';
  const rawRegDate = (input.registrationDate || '').trim();
  const cleanRegDate = DATE_PATTERN.test(rawRegDate) ? rawRegDate : todayIsoDate();
  const cleanStatus: SpmbRegistrationStatus = input.status || 'Terdaftar';
  const cleanNotes = clampString(input.notes || '', LIMITS.ATTENDANCE_NOTES_MAX);
  const cleanIsPublic = input.isPublic !== undefined ? Boolean(input.isPublic) : true;

  const maskedBirthDate = maskKeepFirstThreeDigits(cleanBirthDate, true);
  const maskedNik = maskKeepFirstThreeDigits(cleanNik);
  const maskedNisn = maskKeepFirstThreeDigits(cleanNisn);

  const batch = writeBatch(db);
  const privRef = doc(db, 'spmbRegistrants', id);
  const pubRef = doc(db, 'publicSpmbRegistrants', id);

  if (input.existing) {
    batch.update(privRef, {
      orderNo: cleanOrderNo,
      fullName: cleanName,
      birthPlace: cleanBirthPlace,
      birthDate: cleanBirthDate,
      nik: cleanNik,
      nisn: cleanNisn,
      fatherName: cleanFather,
      motherName: cleanMother,
      address: cleanAddress,
      previousSchool: cleanPreviousSchool,
      academicYear: cleanYear,
      registrationDate: cleanRegDate,
      status: cleanStatus,
      notes: cleanNotes,
      isPublic: cleanIsPublic,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      pubRef,
      {
        id,
        orderNo: cleanOrderNo,
        fullName: cleanName,
        birthPlace: cleanBirthPlace,
        maskedBirthDate,
        maskedNik,
        maskedNisn,
        fatherName: cleanFather,
        motherName: cleanMother,
        address: cleanAddress,
        previousSchool: cleanPreviousSchool,
        academicYear: cleanYear,
        registrationDate: cleanRegDate,
        status: cleanStatus,
        isPublic: cleanIsPublic,
        createdAt: input.existing.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
    );
  } else {
    batch.set(privRef, {
      id,
      orderNo: cleanOrderNo,
      fullName: cleanName,
      birthPlace: cleanBirthPlace,
      birthDate: cleanBirthDate,
      nik: cleanNik,
      nisn: cleanNisn,
      fatherName: cleanFather,
      motherName: cleanMother,
      address: cleanAddress,
      previousSchool: cleanPreviousSchool,
      academicYear: cleanYear,
      registrationDate: cleanRegDate,
      status: cleanStatus,
      notes: cleanNotes,
      isPublic: cleanIsPublic,
      createdBy: input.adminUid,
      createdByName: clampString(input.adminName, LIMITS.DISPLAY_NAME_MAX) || 'Admin',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(pubRef, {
      id,
      orderNo: cleanOrderNo,
      fullName: cleanName,
      birthPlace: cleanBirthPlace,
      maskedBirthDate,
      maskedNik,
      maskedNisn,
      fatherName: cleanFather,
      motherName: cleanMother,
      address: cleanAddress,
      previousSchool: cleanPreviousSchool,
      academicYear: cleanYear,
      registrationDate: cleanRegDate,
      status: cleanStatus,
      isPublic: cleanIsPublic,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, input.existing ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function importSpmbRegistrantsBatch(input: {
  rows: Array<{
    orderNo: number;
    fullName: string;
    birthPlace: string;
    birthDate: string;
    nik: string;
    nisn: string;
    fatherName: string;
    motherName: string;
    address: string;
    previousSchool?: string;
  }>;
  academicYear: string;
  adminUid: string;
  adminName: string;
}): Promise<number> {
  let saved = 0;
  const cleanYear = clampString(input.academicYear || '2026/2027', LIMITS.ACADEMIC_YEAR_MAX) || '2026/2027';
  const cleanAdminName = clampString(input.adminName, LIMITS.DISPLAY_NAME_MAX) || 'Admin';
  const regDate = todayIsoDate();

  // Process in chunks of 100 items (= 200 Firestore writes per batch, safe under 500 limit)
  for (let i = 0; i < input.rows.length; i += 100) {
    const chunk = input.rows.slice(i, i + 100);
    const batch = writeBatch(db);
    for (const row of chunk) {
      const cleanName = clampString(row.fullName, LIMITS.DISPLAY_NAME_MAX);
      if (cleanName.length < 2) continue;

      const id = makeDocId('spmb');
      const cleanOrderNo = Number.isFinite(row.orderNo)
        ? Math.max(0, Math.min(LIMITS.TEACHER_ORDER_MAX, Math.round(row.orderNo)))
        : saved + 1;
      const cleanBirthPlace = clampString(row.birthPlace || '', LIMITS.TEACHER_BIRTH_PLACE_MAX);
      const cleanBirthDate = clampString(row.birthDate || '', LIMITS.TEACHER_DATE_MAX);
      const cleanNik = clampString(row.nik || '', LIMITS.NIK_MAX);
      const cleanNisn = clampString(row.nisn || '', LIMITS.NISN_MAX);
      const cleanFather = clampString(row.fatherName || '', LIMITS.PARENT_NAME_MAX);
      const cleanMother = clampString(row.motherName || '', LIMITS.PARENT_NAME_MAX);
      const cleanAddress = clampString(row.address || '', LIMITS.ADDRESS_MAX);
      const cleanPreviousSchool = clampString(row.previousSchool || '', LIMITS.SCHOOL_NAME_MAX);

      batch.set(doc(db, 'spmbRegistrants', id), {
        id,
        orderNo: cleanOrderNo,
        fullName: cleanName,
        birthPlace: cleanBirthPlace,
        birthDate: cleanBirthDate,
        nik: cleanNik,
        nisn: cleanNisn,
        fatherName: cleanFather,
        motherName: cleanMother,
        address: cleanAddress,
        previousSchool: cleanPreviousSchool,
        academicYear: cleanYear,
        registrationDate: regDate,
        status: 'Terdaftar',
        notes: '',
        isPublic: true,
        createdBy: input.adminUid,
        createdByName: cleanAdminName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'publicSpmbRegistrants', id), {
        id,
        orderNo: cleanOrderNo,
        fullName: cleanName,
        birthPlace: cleanBirthPlace,
        maskedBirthDate: maskKeepFirstThreeDigits(cleanBirthDate, true),
        maskedNik: maskKeepFirstThreeDigits(cleanNik),
        maskedNisn: maskKeepFirstThreeDigits(cleanNisn),
        fatherName: cleanFather,
        motherName: cleanMother,
        address: cleanAddress,
        previousSchool: cleanPreviousSchool,
        academicYear: cleanYear,
        registrationDate: regDate,
        status: 'Terdaftar',
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      saved += 1;
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'spmbRegistrants');
    }
  }

  return saved;
}

export async function deleteSpmbRegistrant(regId: string) {
  const safeId = sanitizeIdToken(regId, '');
  if (!safeId) throw new Error('ID pendaftar SPMB tidak valid.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'spmbRegistrants', safeId));
  batch.delete(doc(db, 'publicSpmbRegistrants', safeId));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `spmbRegistrants/${safeId}`);
  }
}

// =============================================================================
// Ruang Guru: Student Savings & Class Cash (Tabungan Siswa & KAS Kelas)
// =============================================================================

export async function createStudentSavingsTransaction(input: {
  student: StudentRecord;
  date: string;
  transactionType: StudentSavingsTransactionType;
  amount: number;
  notes: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
}) {
  const id = makeDocId('sav');
  const path = `studentSavingsTransactions/${id}`;
  const cleanAmount = Math.round(Number(input.amount));
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > LIMITS.SAVINGS_AMOUNT_MAX) {
    throw new Error('Nominal tabungan harus bernilai positif dan valid.');
  }
  const safeDate = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
  const safeTeacherUid = sanitizeIdToken(input.teacherUid, '');
  if (!safeTeacherUid) {
    throw new Error('Identitas guru pencatat tidak valid.');
  }

  try {
    await setDoc(doc(db, 'studentSavingsTransactions', id), {
      id,
      studentId: input.student.id,
      studentName: clampString(input.student.fullName, LIMITS.DISPLAY_NAME_MAX),
      studentUid: clampString(input.student.studentUid || '', LIMITS.ID_MAX),
      parentUids: (input.student.parentUids || [])
        .map((u) => clampString(u, LIMITS.ID_MAX))
        .filter(Boolean)
        .slice(0, LIMITS.PARENT_UIDS_MAX),
      classId: input.student.classId,
      className: clampString(input.student.className, LIMITS.CLASS_NAME_MAX),
      date: safeDate,
      transactionType: input.transactionType,
      amount: cleanAmount,
      notes: clampString(input.notes || '', LIMITS.SAVINGS_NOTES_MAX),
      teacherUid: safeTeacherUid,
      teacherName: clampString(input.teacherName || 'Guru', LIMITS.DISPLAY_NAME_MAX) || 'Guru',
      teacherUids: mergeTeacherUids([safeTeacherUid], input.student.teacherUids, input.teacherUids),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudentSavingsTransaction(
  txId: string,
  input: {
    date?: string;
    transactionType?: StudentSavingsTransactionType;
    amount?: number;
    notes?: string;
    studentUid?: string;
    parentUids?: string[];
    teacherUids?: string[];
  }
) {
  const safeId = sanitizeIdToken(txId, '');
  if (!safeId) throw new Error('ID transaksi tabungan tidak valid.');
  const path = `studentSavingsTransactions/${safeId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.date !== undefined) {
      patch.date = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
    }
    if (input.transactionType !== undefined) {
      patch.transactionType = input.transactionType;
    }
    if (input.amount !== undefined) {
      const cleanAmount = Math.round(Number(input.amount));
      if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > LIMITS.SAVINGS_AMOUNT_MAX) {
        throw new Error('Nominal tabungan harus bernilai positif dan valid.');
      }
      patch.amount = cleanAmount;
    }
    if (input.notes !== undefined) {
      patch.notes = clampString(input.notes, LIMITS.SAVINGS_NOTES_MAX);
    }
    if (input.studentUid !== undefined) {
      patch.studentUid = clampString(input.studentUid, LIMITS.ID_MAX);
    }
    if (input.parentUids !== undefined) {
      patch.parentUids = input.parentUids
        .map((u) => clampString(u, LIMITS.ID_MAX))
        .filter(Boolean)
        .slice(0, LIMITS.PARENT_UIDS_MAX);
    }
    if (input.teacherUids !== undefined) {
      patch.teacherUids = mergeTeacherUids([], input.teacherUids);
    }
    await updateDoc(doc(db, 'studentSavingsTransactions', safeId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudentSavingsTransaction(txId: string) {
  const safeId = sanitizeIdToken(txId, '');
  if (!safeId) throw new Error('ID transaksi tabungan tidak valid.');
  const path = `studentSavingsTransactions/${safeId}`;
  try {
    await deleteDoc(doc(db, 'studentSavingsTransactions', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createClassCashTransaction(input: {
  schoolClass: SchoolClass;
  date: string;
  transactionType: ClassCashTransactionType;
  category: ClassCashCategory;
  title: string;
  amount: number;
  studentId?: string;
  studentName?: string;
  notes: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
}) {
  const id = makeDocId('kas');
  const path = `classCashTransactions/${id}`;
  const cleanTitle = clampString(input.title, LIMITS.CASH_TITLE_MAX);
  if (cleanTitle.length < 2) {
    throw new Error('Uraian / judul transaksi KAS minimal 2 karakter.');
  }
  const cleanAmount = Math.round(Number(input.amount));
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > LIMITS.CASH_AMOUNT_MAX) {
    throw new Error('Nominal KAS harus bernilai positif dan valid.');
  }
  const safeDate = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
  const safeTeacherUid = sanitizeIdToken(input.teacherUid, '');
  if (!safeTeacherUid) {
    throw new Error('Identitas guru pencatat tidak valid.');
  }

  try {
    await setDoc(doc(db, 'classCashTransactions', id), {
      id,
      classId: input.schoolClass.id,
      className: clampString(input.schoolClass.name, LIMITS.CLASS_NAME_MAX),
      date: safeDate,
      transactionType: input.transactionType,
      category: input.category,
      title: cleanTitle,
      amount: cleanAmount,
      studentId: clampString(input.studentId || '', LIMITS.ID_MAX),
      studentName: clampString(input.studentName || '', LIMITS.DISPLAY_NAME_MAX),
      notes: clampString(input.notes || '', LIMITS.CASH_NOTES_MAX),
      teacherUid: safeTeacherUid,
      teacherName: clampString(input.teacherName || 'Guru', LIMITS.DISPLAY_NAME_MAX) || 'Guru',
      teacherUids: mergeTeacherUids(
        [safeTeacherUid, input.schoolClass.homeroomTeacherUid],
        input.teacherUids
      ),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateClassCashTransaction(
  cashId: string,
  input: {
    date?: string;
    transactionType?: ClassCashTransactionType;
    category?: ClassCashCategory;
    title?: string;
    amount?: number;
    studentId?: string;
    studentName?: string;
    notes?: string;
    teacherUids?: string[];
  }
) {
  const safeId = sanitizeIdToken(cashId, '');
  if (!safeId) throw new Error('ID transaksi KAS tidak valid.');
  const path = `classCashTransactions/${safeId}`;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (input.date !== undefined) {
      patch.date = DATE_PATTERN.test(input.date) ? input.date : todayIsoDate();
    }
    if (input.transactionType !== undefined) {
      patch.transactionType = input.transactionType;
    }
    if (input.category !== undefined) {
      patch.category = input.category;
    }
    if (input.title !== undefined) {
      const cleanTitle = clampString(input.title, LIMITS.CASH_TITLE_MAX);
      if (cleanTitle.length < 2) {
        throw new Error('Uraian / judul transaksi KAS minimal 2 karakter.');
      }
      patch.title = cleanTitle;
    }
    if (input.amount !== undefined) {
      const cleanAmount = Math.round(Number(input.amount));
      if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > LIMITS.CASH_AMOUNT_MAX) {
        throw new Error('Nominal KAS harus bernilai positif dan valid.');
      }
      patch.amount = cleanAmount;
    }
    if (input.studentId !== undefined) {
      patch.studentId = clampString(input.studentId, LIMITS.ID_MAX);
    }
    if (input.studentName !== undefined) {
      patch.studentName = clampString(input.studentName, LIMITS.DISPLAY_NAME_MAX);
    }
    if (input.notes !== undefined) {
      patch.notes = clampString(input.notes, LIMITS.CASH_NOTES_MAX);
    }
    if (input.teacherUids !== undefined) {
      patch.teacherUids = mergeTeacherUids([], input.teacherUids);
    }
    await updateDoc(doc(db, 'classCashTransactions', safeId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteClassCashTransaction(cashId: string) {
  const safeId = sanitizeIdToken(cashId, '');
  if (!safeId) throw new Error('ID transaksi KAS tidak valid.');
  const path = `classCashTransactions/${safeId}`;
  try {
    await deleteDoc(doc(db, 'classCashTransactions', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
