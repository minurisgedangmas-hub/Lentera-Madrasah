import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  type DocumentData,
  onSnapshot,
  type Query,
  query,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  isExternalNotifEnabled,
  showExternalSystemNotification,
  syncAppBadge,
} from '../utils/externalNotifications';
import {
  AnnouncementRecord,
  AttendanceRecord,
  AttendanceReportLink,
  ErkamPlanRecord,
  FinanceTransactionRecord,
  GradeRecord,
  LmsExamRecord,
  LmsExamSubmissionRecord,
  MadrasahIdentity,
  NotificationRecord,
  OutgoingMailRecord,
  PhysicalProofRecord,
  PhysicalProofTypeRecord,
  PublicProfile,
  RoleInvite,
  SchoolClass,
  StudentMutationRecord,
  StudentRecord,
  StudentViolationRecord,
  TeacherRecord,
  TeachingJournalRecord,
  ClassScheduleRecord,
  UserProfile,
  MadrasahRegistrationRecord,
} from '../types/school';

function sortByCreatedDesc<T extends { createdAt?: { toMillis?: () => number } }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
    const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
    return tb - ta;
  });
}

function attachMergedSnapshots<T extends { id: string }>(
  queries: Array<Query<DocumentData>>,
  onMerged: (items: T[]) => void,
  opTarget: string,
  sortFn?: (items: T[]) => T[],
  unsubs?: Array<() => void>
) {
  const buckets = queries.map(() => new Map<string, T>());
  const emit = () => {
    const merged = new Map<string, T>();
    for (const bucket of buckets) {
      bucket.forEach((val, key) => merged.set(key, val));
    }
    const list = Array.from(merged.values());
    onMerged(sortFn ? sortFn(list) : list);
  };
  queries.forEach((q, idx) => {
    const unsub = onSnapshot(
      q,
      (snap) => {
        const nextBucket = new Map<string, T>();
        snap.docs.forEach((d) => {
          const data = d.data() as T;
          nextBucket.set(data.id || d.id, data);
        });
        buckets[idx] = nextBucket;
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, opTarget)
    );
    if (unsubs) unsubs.push(unsub);
  });
}

export function useMadrasahIdentity() {
  const [madrasahIdentity, setMadrasahIdentity] = useState<MadrasahIdentity | null>(null);
  const [identityLoading, setIdentityLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'madrasahProfile', 'main'),
      (snap) => {
        setMadrasahIdentity(snap.exists() ? (snap.data() as MadrasahIdentity) : null);
        setIdentityLoading(false);
      },
      (err) => {
        console.warn('Madrasah identity listener error:', err);
        setIdentityLoading(false);
      }
    );
    return () => unsub();
  }, []);

  return { madrasahIdentity, identityLoading };
}

export function usePublicAnnouncements() {
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);

  useEffect(() => {
    const q = query(collection(db, 'announcements'), where('isPublished', '==', true));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .filter((d) => d.id !== 'ann_mi_sat_2026')
          .map((d) => d.data() as AnnouncementRecord);
        const sorted = sortByCreatedDesc(rows);
        sorted.sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
        setAnnouncements(sorted);
        setAnnouncementsLoading(false);
      },
      (err) => {
        console.warn('Public announcements listener error:', err);
        setAnnouncementsLoading(false);
      }
    );
    return () => unsub();
  }, []);

  return { announcements, announcementsLoading };
}

function sortAttendanceLinks(items: AttendanceReportLink[]): AttendanceReportLink[] {
  return [...items].sort((a, b) => {
    const levelDiff = a.classLevel.localeCompare(b.classLevel, 'id-ID');
    if (levelDiff !== 0) return levelDiff;
    return a.rombel.localeCompare(b.rombel, 'id-ID');
  });
}

export function usePublicAttendanceReportLinks() {
  const [attendanceReportLinks, setAttendanceReportLinks] = useState<AttendanceReportLink[]>([]);
  const [attendanceLinksLoading, setAttendanceLinksLoading] = useState(true);

  useEffect(() => {
    const q = query(collection(db, 'attendanceReportLinks'), where('isPublic', '==', true));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as AttendanceReportLink);
        setAttendanceReportLinks(sortAttendanceLinks(rows));
        setAttendanceLinksLoading(false);
      },
      (err) => {
        console.warn('Public attendance report links listener error:', err);
        setAttendanceLinksLoading(false);
      }
    );
    return () => unsub();
  }, []);

  return { attendanceReportLinks, attendanceLinksLoading };
}

export function useSchoolData() {
  const { firebaseUser, profile, authReady } = useAuth();
  const { madrasahIdentity } = useMadrasahIdentity();
  const { attendanceReportLinks } = usePublicAttendanceReportLinks();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [personalNotifs, setPersonalNotifs] = useState<NotificationRecord[]>([]);
  const [broadcastNotifs, setBroadcastNotifs] = useState<NotificationRecord[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<PublicProfile[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [roleInvites, setRoleInvites] = useState<RoleInvite[]>([]);
  const [teachers, setTeachers] = useState<TeacherRecord[]>([]);
  const [studentMutations, setStudentMutations] = useState<StudentMutationRecord[]>([]);
  const [financeTransactions, setFinanceTransactions] = useState<FinanceTransactionRecord[]>([]);
  const [erkamPlans, setErkamPlans] = useState<ErkamPlanRecord[]>([]);
  const [physicalProofs, setPhysicalProofs] = useState<PhysicalProofRecord[]>([]);
  const [physicalProofTypes, setPhysicalProofTypes] = useState<PhysicalProofTypeRecord[]>([]);
  const [outgoingMails, setOutgoingMails] = useState<OutgoingMailRecord[]>([]);
  const [madrasahRegistrations, setMadrasahRegistrations] = useState<MadrasahRegistrationRecord[]>([]);
  const [lmsExams, setLmsExams] = useState<LmsExamRecord[]>([]);
  const [lmsSubmissions, setLmsSubmissions] = useState<LmsExamSubmissionRecord[]>([]);
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [studentViolations, setStudentViolations] = useState<StudentViolationRecord[]>([]);
  const [teachingJournals, setTeachingJournals] = useState<TeachingJournalRecord[]>([]);
  const [classSchedules, setClassSchedules] = useState<ClassScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [latestToast, setLatestToast] = useState<NotificationRecord | null>(null);

  const knownNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifLoadedRef = useRef(false);
  const cleanedLegacyScheduleRef = useRef(false);

  useEffect(() => {
    if (!authReady || !firebaseUser || !profile || profile.role === 'pending') {
      setClasses([]);
      setStudents([]);
      setAttendance([]);
      setAnnouncements([]);
      setPersonalNotifs([]);
      setBroadcastNotifs([]);
      setPublicProfiles([]);
      setAllUsers([]);
      setRoleInvites([]);
      setTeachers([]);
      setStudentMutations([]);
      setFinanceTransactions([]);
      setErkamPlans([]);
      setPhysicalProofs([]);
      setPhysicalProofTypes([]);
      setOutgoingMails([]);
      setMadrasahRegistrations([]);
      setLmsExams([]);
      setLmsSubmissions([]);
      setGrades([]);
      setStudentViolations([]);
      setTeachingJournals([]);
      setClassSchedules([]);
      setLoading(false);
      initialNotifLoadedRef.current = false;
      knownNotifIdsRef.current.clear();
      return;
    }

    setLoading(true);
    const uid = firebaseUser.uid;
    const role = profile.role;
    const unsubs: Array<() => void> = [];

    // 1. Classes
    const classesQuery =
      role === 'admin'
        ? collection(db, 'classes')
        : query(collection(db, 'classes'), where('isActive', '==', true));

    unsubs.push(
      onSnapshot(
        classesQuery,
        (snap) => {
          setClasses(snap.docs.map((d) => d.data() as SchoolClass));
          setLoading(false);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'classes')
      )
    );

    // 2. Public Profiles
    unsubs.push(
      onSnapshot(
        query(collection(db, 'publicProfiles'), where('isPublic', '==', true)),
        (snap) => {
          setPublicProfiles(snap.docs.map((d) => d.data() as PublicProfile));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
      )
    );

    // 3. Students (role-scoped query matching firestore.rules allow list)
    const studentQuery =
      role === 'admin'
        ? collection(db, 'students')
        : role === 'guru'
        ? query(collection(db, 'students'), where('teacherUids', 'array-contains', uid))
        : role === 'siswa'
        ? query(collection(db, 'students'), where('studentUid', '==', uid))
        : query(collection(db, 'students'), where('parentUids', 'array-contains', uid));

    unsubs.push(
      onSnapshot(
        studentQuery,
        (snap) => {
          setStudents(snap.docs.map((d) => ({ ...(d.data() as StudentRecord), id: d.id })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'students')
      )
    );

    // 4. Attendance
    if (role === 'guru') {
      attachMergedSnapshots<AttendanceRecord>(
        [
          query(collection(db, 'attendance'), where('teacherUid', '==', uid)),
          query(collection(db, 'attendance'), where('teacherUids', 'array-contains', uid)),
        ],
        setAttendance,
        'attendance',
        (items) => [...items].sort((a, b) => b.date.localeCompare(a.date)),
        unsubs
      );
    } else if (role === 'admin') {
      unsubs.push(
        onSnapshot(
          collection(db, 'attendance'),
          (snap) => {
            setAttendance(
              [...snap.docs.map((d) => ({ ...(d.data() as AttendanceRecord), id: d.id }))].sort((a, b) =>
                b.date.localeCompare(a.date)
              )
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
        )
      );
    } else {
      const attQueries: Array<any> = [];
      if (role === 'siswa') {
        attQueries.push(query(collection(db, 'attendance'), where('studentUid', '==', uid)));
      } else if (role === 'orangtua') {
        attQueries.push(query(collection(db, 'attendance'), where('parentUids', 'array-contains', uid)));
      }
      if (profile?.linkedStudentIds && profile.linkedStudentIds.length > 0) {
        attQueries.push(query(collection(db, 'attendance'), where('studentId', 'in', profile.linkedStudentIds.slice(0, 10))));
      }
      if (attQueries.length === 0) {
        attQueries.push(query(collection(db, 'attendance'), where('studentUid', '==', uid)));
      }

      attachMergedSnapshots<AttendanceRecord>(
        attQueries,
        setAttendance,
        'attendance',
        (items) => [...items].sort((a, b) => b.date.localeCompare(a.date)),
        unsubs
      );
    }

    // 5b. Grades (Nilai Akademik Siswa)
    if (role === 'guru') {
      attachMergedSnapshots<GradeRecord>(
        [
          query(collection(db, 'grades'), where('teacherUid', '==', uid)),
          query(collection(db, 'grades'), where('teacherUids', 'array-contains', uid)),
        ],
        setGrades,
        'grades',
        sortByCreatedDesc,
        unsubs
      );
    } else {
      const gradesQuery =
        role === 'admin'
          ? collection(db, 'grades')
          : role === 'siswa'
          ? query(collection(db, 'grades'), where('studentUid', '==', uid))
          : query(collection(db, 'grades'), where('parentUids', 'array-contains', uid));

      unsubs.push(
        onSnapshot(
          gradesQuery,
          (snap) => {
            const items = snap.docs.map((d) => d.data() as GradeRecord);
            setGrades(sortByCreatedDesc(items));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'grades')
        )
      );
    }

    // 5c. Student Violations (Buku Kedisiplinan / BK)
    if (role === 'guru') {
      attachMergedSnapshots<StudentViolationRecord>(
        [
          query(collection(db, 'studentViolations'), where('reportedByUid', '==', uid)),
          query(collection(db, 'studentViolations'), where('teacherUids', 'array-contains', uid)),
        ],
        setStudentViolations,
        'studentViolations',
        (items) => [...items].sort((a, b) => b.date.localeCompare(a.date)),
        unsubs
      );
    } else {
      const vioQuery =
        role === 'admin'
          ? collection(db, 'studentViolations')
          : role === 'siswa'
          ? query(collection(db, 'studentViolations'), where('studentUid', '==', uid))
          : query(collection(db, 'studentViolations'), where('parentUids', 'array-contains', uid));

      unsubs.push(
        onSnapshot(
          vioQuery,
          (snap) => {
            const items = snap.docs.map((d) => d.data() as StudentViolationRecord);
            items.sort((a, b) => b.date.localeCompare(a.date));
            setStudentViolations(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'studentViolations')
        )
      );
    }

    // 5d. Teaching Journals (Jurnal Mengajar - Admin & Guru only)
    const sortJournalsDesc = (items: TeachingJournalRecord[]) =>
      [...items].sort((a, b) => {
        const dateDiff = b.date.localeCompare(a.date);
        if (dateDiff !== 0) return dateDiff;
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });

    if (role === 'guru') {
      attachMergedSnapshots<TeachingJournalRecord>(
        [
          query(collection(db, 'teachingJournals'), where('teacherUid', '==', uid)),
          query(collection(db, 'teachingJournals'), where('teacherUids', 'array-contains', uid)),
        ],
        setTeachingJournals,
        'teachingJournals',
        sortJournalsDesc,
        unsubs
      );
    } else if (role === 'admin') {
      unsubs.push(
        onSnapshot(
          collection(db, 'teachingJournals'),
          (snap) => {
            setTeachingJournals(
              sortJournalsDesc(snap.docs.map((d) => d.data() as TeachingJournalRecord))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'teachingJournals')
        )
      );
    } else {
      setTeachingJournals([]);
    }

    // 5e. Class Schedules (Jadwal Pelajaran Terstruktur)
    const SCHEDULE_DAY_ORDER: Record<string, number> = {
      Senin: 1,
      Selasa: 2,
      Rabu: 3,
      Kamis: 4,
      Jumat: 5,
      Sabtu: 6,
    };
    const sortClassSchedules = (items: ClassScheduleRecord[]) =>
      [...items].sort((a, b) => {
        const dayDiff = (SCHEDULE_DAY_ORDER[a.dayOfWeek] || 99) - (SCHEDULE_DAY_ORDER[b.dayOfWeek] || 99);
        if (dayDiff !== 0) return dayDiff;
        const timeDiff = (a.startTime || '').localeCompare(b.startTime || '');
        if (timeDiff !== 0) return timeDiff;
        return (a.className || '').localeCompare(b.className || '', 'id-ID');
      });

    if (role === 'guru') {
      attachMergedSnapshots<ClassScheduleRecord>(
        [
          query(collection(db, 'classSchedules'), where('isActive', '==', true)),
          query(collection(db, 'classSchedules'), where('teacherUids', 'array-contains', uid)),
          query(collection(db, 'classSchedules'), where('createdBy', '==', uid)),
        ],
        setClassSchedules,
        'classSchedules',
        sortClassSchedules,
        unsubs
      );
    } else {
      const scheduleQuery =
        role === 'admin'
          ? collection(db, 'classSchedules')
          : query(collection(db, 'classSchedules'), where('isActive', '==', true));
      unsubs.push(
        onSnapshot(
          scheduleQuery,
          (snap) => {
            setClassSchedules(
              sortClassSchedules(snap.docs.map((d) => d.data() as ClassScheduleRecord))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'classSchedules')
        )
      );
    }

    // 6. Announcements
    const annQuery =
      role === 'admin'
        ? collection(db, 'announcements')
        : query(collection(db, 'announcements'), where('isPublished', '==', true));

    unsubs.push(
      onSnapshot(
        annQuery,
        (snap) => {
          if (
            role === 'admin' &&
            !cleanedLegacyScheduleRef.current &&
            snap.docs.some((d) => d.id === 'ann_mi_sat_2026')
          ) {
            cleanedLegacyScheduleRef.current = true;
            void deleteDoc(doc(db, 'announcements', 'ann_mi_sat_2026')).catch((err) =>
              console.warn('Legacy schedule cleanup failed:', err)
            );
          }
          const rows = sortByCreatedDesc(
            snap.docs
              .filter((d) => d.id !== 'ann_mi_sat_2026')
              .map((d) => d.data() as AnnouncementRecord)
          );
          rows.sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
          setAnnouncements(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
      )
    );

    // 7. Personal Notifications
    const personalNotifQuery =
      role === 'admin'
        ? query(collection(db, 'notifications'), where('isBroadcast', '==', false))
        : query(collection(db, 'notifications'), where('recipientUid', '==', uid));

    unsubs.push(
      onSnapshot(
        personalNotifQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as NotificationRecord);
          setPersonalNotifs(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    // 8. Broadcast Notifications
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('isBroadcast', '==', true)),
        (snap) => {
          setBroadcastNotifs(snap.docs.map((d) => d.data() as NotificationRecord));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    // 9. Admin-only management collections
    if (role === 'admin') {
      unsubs.push(
        onSnapshot(
          collection(db, 'users'),
          (snap) => {
            setAllUsers(snap.docs.map((d) => d.data() as UserProfile));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'roleInvites'),
          (snap) => {
            setRoleInvites(
              snap.docs.map((d) => ({ id: d.id, ...d.data() } as RoleInvite))
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'roleInvites')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'teachers'),
          (snap) => {
            const rows = snap.docs.map((d) => d.data() as TeacherRecord);
            rows.sort((a, b) => {
              const orderDiff = (a.orderNo || 0) - (b.orderNo || 0);
              return orderDiff !== 0 ? orderDiff : a.fullName.localeCompare(b.fullName, 'id-ID');
            });
            setTeachers(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'teachers')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'madrasahRegistrations'),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MadrasahRegistrationRecord));
            setMadrasahRegistrations(sortByCreatedDesc(rows));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'madrasahRegistrations')
        )
      );
    }

    if (role === 'guru') {
      attachMergedSnapshots<LmsExamRecord>(
        [
          query(collection(db, 'lmsExams'), where('createdBy', '==', uid)),
          query(collection(db, 'lmsExams'), where('teacherUids', 'array-contains', uid)),
        ],
        setLmsExams,
        'lmsExams',
        sortByCreatedDesc,
        unsubs
      );

      attachMergedSnapshots<LmsExamSubmissionRecord>(
        [
          query(collection(db, 'lmsSubmissions'), where('examCreatedBy', '==', uid)),
          query(collection(db, 'lmsSubmissions'), where('teacherUids', 'array-contains', uid)),
        ],
        setLmsSubmissions,
        'lmsSubmissions',
        sortByCreatedDesc,
        unsubs
      );
    } else {
      const examQuery =
        role === 'admin'
          ? collection(db, 'lmsExams')
          : query(collection(db, 'lmsExams'), where('isPublished', '==', true));
      unsubs.push(
        onSnapshot(
          examQuery,
          (snap) => {
            setLmsExams(sortByCreatedDesc(snap.docs.map((d) => d.data() as LmsExamRecord)));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'lmsExams')
        )
      );

      const subQuery =
        role === 'admin'
          ? collection(db, 'lmsSubmissions')
          : query(collection(db, 'lmsSubmissions'), where('studentUid', '==', uid));
      unsubs.push(
        onSnapshot(
          subQuery,
          (snap) => {
            setLmsSubmissions(sortByCreatedDesc(snap.docs.map((d) => d.data() as LmsExamSubmissionRecord)));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'lmsSubmissions')
        )
      );
    }

    // 10. Student Mutations (Admin only)
    if (role === 'admin') {
      unsubs.push(
        onSnapshot(
          collection(db, 'studentMutations'),
          (snap) => {
            const items = snap.docs.map((d) => d.data() as StudentMutationRecord);
            items.sort((a, b) => b.mutationDate.localeCompare(a.mutationDate));
            setStudentMutations(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'studentMutations')
        )
      );

      // 11. Finance Transactions (Keuangan Madrasah - Admin only)
      unsubs.push(
        onSnapshot(
          collection(db, 'financeTransactions'),
          (snap) => {
            const items = sortByCreatedDesc(
              snap.docs.map((d) => d.data() as FinanceTransactionRecord)
            );
            items.sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
            setFinanceTransactions(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'financeTransactions')
        )
      );

      // 11b. ERKAM Annual/Monthly Plans (Keuangan Madrasah - Admin only)
      unsubs.push(
        onSnapshot(
          collection(db, 'erkamPlans'),
          (snap) => {
            const items = snap.docs.map((d) => d.data() as ErkamPlanRecord);
            items.sort((a, b) => {
              if (b.year !== a.year) return b.year - a.year;
              if (a.month !== b.month) return a.month - b.month;
              return a.activityName.localeCompare(b.activityName, 'id-ID');
            });
            setErkamPlans(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'erkamPlans')
        )
      );

      // 11c. Bukti Fisik (Admin only)
      unsubs.push(
        onSnapshot(
          collection(db, 'physicalProofs'),
          (snap) => {
            const items = sortByCreatedDesc(
              snap.docs.map((d) => d.data() as PhysicalProofRecord)
            );
            items.sort((a, b) => b.proofDate.localeCompare(a.proofDate));
            setPhysicalProofs(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'physicalProofs')
        )
      );

      // 11d. Customizable Physical Proof Types (Admin only)
      unsubs.push(
        onSnapshot(
          query(collection(db, 'physicalProofTypes'), where('isShared', '==', true)),
          (snap) => {
            const items = snap.docs.map((d) => d.data() as PhysicalProofTypeRecord);
            items.sort((a, b) => (a.orderNo || 0) - (b.orderNo || 0));
            setPhysicalProofTypes(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'physicalProofTypes')
        )
      );

      // 12. Outgoing Mails (Administrasi Surat Menyurat - Admin only)
      unsubs.push(
        onSnapshot(
          collection(db, 'outgoingMails'),
          (snap) => {
            const items = sortByCreatedDesc(
              snap.docs.map((d) => d.data() as OutgoingMailRecord)
            );
            items.sort((a, b) => b.letterDate.localeCompare(a.letterDate));
            setOutgoingMails(items);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'outgoingMails')
        )
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser, profile]);

  const notifications = useMemo(() => {
    const map = new Map<string, NotificationRecord>();
    for (const n of personalNotifs) map.set(n.id, n);
    for (const n of broadcastNotifs) map.set(n.id, n);
    return sortByCreatedDesc(Array.from(map.values()));
  }, [personalNotifs, broadcastNotifs]);

  // Real-time toast trigger when a brand-new notification arrives after initial snapshot
  useEffect(() => {
    if (!firebaseUser) return;
    if (!initialNotifLoadedRef.current) {
      if (notifications.length > 0 || !loading) {
        notifications.forEach((n) => knownNotifIdsRef.current.add(n.id));
        initialNotifLoadedRef.current = true;
      }
      return;
    }

    const newest = notifications.find((n) => !knownNotifIdsRef.current.has(n.id));
    notifications.forEach((n) => knownNotifIdsRef.current.add(n.id));

    if (newest) {
      setLatestToast(newest);
      if (isExternalNotifEnabled()) {
        void showExternalSystemNotification({
          id: newest.id,
          title: newest.title,
          message: newest.message,
        });
      }
      const timer = window.setTimeout(() => {
        setLatestToast((prev) => (prev?.id === newest.id ? null : prev));
      }, 6000);
      return () => window.clearTimeout(timer);
    }
  }, [notifications, firebaseUser, loading]);

  const unreadCount = useMemo(() => {
    if (!firebaseUser) return 0;
    const uid = firebaseUser.uid;
    return notifications.filter((n) => {
      if (n.isBroadcast) {
        return !(n.readByUids || []).includes(uid);
      }
      return !n.isRead && n.recipientUid === uid;
    }).length;
  }, [notifications, firebaseUser]);

  // Sync unread count to PWA App Icon Badge (Badging API) and browser tab title
  useEffect(() => {
    void syncAppBadge(unreadCount);
  }, [unreadCount]);

  return {
    madrasahIdentity,
    classes,
    students,
    attendance,
    announcements,
    notifications,
    unreadCount,
    publicProfiles,
    allUsers,
    roleInvites,
    teachers,
    studentMutations,
    financeTransactions,
    erkamPlans,
    physicalProofs,
    physicalProofTypes,
    outgoingMails,
    madrasahRegistrations,
    lmsExams,
    lmsSubmissions,
    grades,
    studentViolations,
    teachingJournals,
    classSchedules,
    attendanceReportLinks,
    loading,
    latestToast,
    dismissToast: () => setLatestToast(null),
  };
}
