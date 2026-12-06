import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  type DocumentData,
  limit,
  onSnapshot,
  orderBy,
  type Query,
  query,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  initNotificationAudioUnlock,
  isExternalNotifEnabled,
  isExternalSoundEnabled,
  playNotificationChime,
  showExternalSystemNotification,
  syncAppBadge,
} from '../utils/externalNotifications';
import { AttendancePermitRequestRecord, ClassChatMessageRecord } from '../types/chatAndPermit';
import {
  AnnouncementRecord,
  AttendanceRecord,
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

export function useSchoolData() {
  const { firebaseUser, profile, authReady } = useAuth();
  const { madrasahIdentity } = useMadrasahIdentity();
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
  const knownAnnouncementSignaturesRef = useRef<Map<string, string>>(new Map());
  const initialAnnounceLoadedRef = useRef(false);
  const knownChatIdsRef = useRef<Set<string>>(new Set());
  const knownPermitSignaturesRef = useRef<Map<string, string>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const cleanedLegacyScheduleRef = useRef(false);

  useEffect(() => {
    initNotificationAudioUnlock();
  }, []);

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
      initialAnnounceLoadedRef.current = false;
      knownAnnouncementSignaturesRef.current.clear();
      knownChatIdsRef.current.clear();
      knownPermitSignaturesRef.current.clear();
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
        query(collection(db, 'publicProfiles'), where('isPublic', '==', true), limit(500)),
        (snap) => {
          setPublicProfiles(snap.docs.map((d) => d.data() as PublicProfile));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
      )
    );

    // 3. Students (role-scoped query matching firestore.rules allow list)
    const studentQuery =
      role === 'admin'
        ? query(collection(db, 'students'), limit(1500))
        : role === 'guru'
        ? query(collection(db, 'students'), where('teacherUids', 'array-contains', uid), limit(500))
        : role === 'siswa'
        ? query(collection(db, 'students'), where('studentUid', '==', uid), limit(20))
        : query(collection(db, 'students'), where('parentUids', 'array-contains', uid), limit(20));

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
          query(collection(db, 'attendance'), where('teacherUid', '==', uid), limit(1500)),
          query(collection(db, 'attendance'), where('teacherUids', 'array-contains', uid), limit(1500)),
        ],
        setAttendance,
        'attendance',
        (items) => [...items].sort((a, b) => b.date.localeCompare(a.date)),
        unsubs
      );
    } else if (role === 'admin') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'attendance'), orderBy('date', 'desc'), limit(2500)),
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
      const attQuery =
        role === 'siswa'
          ? query(collection(db, 'attendance'), where('studentUid', '==', uid), limit(400))
          : query(collection(db, 'attendance'), where('parentUids', 'array-contains', uid), limit(400));

      unsubs.push(
        onSnapshot(
          attQuery,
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
    }

    // 5b. Grades (Nilai Akademik Siswa)
    if (role === 'guru') {
      attachMergedSnapshots<GradeRecord>(
        [
          query(collection(db, 'grades'), where('teacherUid', '==', uid), limit(1200)),
          query(collection(db, 'grades'), where('teacherUids', 'array-contains', uid), limit(1200)),
        ],
        setGrades,
        'grades',
        sortByCreatedDesc,
        unsubs
      );
    } else {
      const gradesQuery =
        role === 'admin'
          ? query(collection(db, 'grades'), orderBy('createdAt', 'desc'), limit(2500))
          : role === 'siswa'
          ? query(collection(db, 'grades'), where('studentUid', '==', uid), limit(400))
          : query(collection(db, 'grades'), where('parentUids', 'array-contains', uid), limit(400));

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
          query(collection(db, 'studentViolations'), where('reportedByUid', '==', uid), limit(400)),
          query(collection(db, 'studentViolations'), where('teacherUids', 'array-contains', uid), limit(400)),
        ],
        setStudentViolations,
        'studentViolations',
        (items) => [...items].sort((a, b) => b.date.localeCompare(a.date)),
        unsubs
      );
    } else {
      const vioQuery =
        role === 'admin'
          ? query(collection(db, 'studentViolations'), orderBy('date', 'desc'), limit(1000))
          : role === 'siswa'
          ? query(collection(db, 'studentViolations'), where('studentUid', '==', uid), limit(200))
          : query(collection(db, 'studentViolations'), where('parentUids', 'array-contains', uid), limit(200));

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
          query(collection(db, 'teachingJournals'), where('teacherUid', '==', uid), limit(600)),
          query(collection(db, 'teachingJournals'), where('teacherUids', 'array-contains', uid), limit(600)),
        ],
        setTeachingJournals,
        'teachingJournals',
        sortJournalsDesc,
        unsubs
      );
    } else if (role === 'admin') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'teachingJournals'), orderBy('date', 'desc'), limit(1200)),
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
        ? query(collection(db, 'notifications'), where('isBroadcast', '==', false), limit(300))
        : query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(200));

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
        query(collection(db, 'notifications'), where('isBroadcast', '==', true), limit(250)),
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
          query(collection(db, 'lmsExams'), where('createdBy', '==', uid), limit(150)),
          query(collection(db, 'lmsExams'), where('teacherUids', 'array-contains', uid), limit(150)),
        ],
        setLmsExams,
        'lmsExams',
        sortByCreatedDesc,
        unsubs
      );

      attachMergedSnapshots<LmsExamSubmissionRecord>(
        [
          query(collection(db, 'lmsSubmissions'), where('examCreatedBy', '==', uid), limit(1000)),
          query(collection(db, 'lmsSubmissions'), where('teacherUids', 'array-contains', uid), limit(1000)),
        ],
        setLmsSubmissions,
        'lmsSubmissions',
        sortByCreatedDesc,
        unsubs
      );
    } else {
      const examQuery =
        role === 'admin'
          ? query(collection(db, 'lmsExams'), orderBy('createdAt', 'desc'), limit(300))
          : query(collection(db, 'lmsExams'), where('isPublished', '==', true), limit(150));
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
          ? query(collection(db, 'lmsSubmissions'), orderBy('createdAt', 'desc'), limit(2500))
          : query(collection(db, 'lmsSubmissions'), where('studentUid', '==', uid), limit(250));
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
          query(collection(db, 'studentMutations'), orderBy('mutationDate', 'desc'), limit(1000)),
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
          query(collection(db, 'financeTransactions'), orderBy('transactionDate', 'desc'), limit(1500)),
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
          query(collection(db, 'erkamPlans'), limit(1000)),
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
          query(collection(db, 'physicalProofs'), orderBy('proofDate', 'desc'), limit(1500)),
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
          query(collection(db, 'physicalProofTypes'), where('isShared', '==', true), limit(100)),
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
          query(collection(db, 'outgoingMails'), orderBy('letterDate', 'desc'), limit(1500)),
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

  // Real-time toast & external system notification when brand-new notifications arrive
  useEffect(() => {
    if (!firebaseUser) return;
    if (!initialNotifLoadedRef.current) {
      if (notifications.length > 0 || !loading) {
        notifications.forEach((n) => knownNotifIdsRef.current.add(n.id));
        initialNotifLoadedRef.current = true;
      }
      return;
    }

    const brandNew = notifications.filter((n) => !knownNotifIdsRef.current.has(n.id));
    notifications.forEach((n) => knownNotifIdsRef.current.add(n.id));

    if (brandNew.length > 0) {
      const uid = firebaseUser.uid;
      const incoming = brandNew.filter(
        (n) =>
          n.senderUid !== uid &&
          (n.isBroadcast || n.recipientUid === uid || profile?.role === 'admin')
      );
      if (incoming.length === 0) return;

      const targetList = incoming;
      const attendanceItem = targetList.find((n) => n.type === 'absensi');
      const primary = attendanceItem || targetList[0];

      setLatestToast(primary);

      const resolveSoundKind = (n: NotificationRecord) => {
        if (n.type === 'absensi') {
          return /Alpha|Sakit|Izin|Ditolak/i.test(`${n.title} ${n.message}`)
            ? 'absensi_alert'
            : 'absensi';
        }
        if (n.type === 'nilai') return 'nilai';
        return 'pengumuman';
      };

      const resolveUrl = (n: NotificationRecord) => {
        if (n.relatedId?.startsWith('permit_')) {
          return profile?.role === 'orangtua' || profile?.role === 'siswa'
            ? '/?tab=perizinan'
            : '/?tab=ruang_guru_chat&sub=permits';
        }
        if (n.type === 'absensi') return '/?tab=absensi';
        if (n.type === 'pengumuman') return '/?tab=pengumuman';
        return '/?tab=notifikasi';
      };

      const currentUnread = notifications.filter((n) =>
        n.isBroadcast ? !(n.readByUids || []).includes(uid) : !n.isRead && n.recipientUid === uid
      ).length;

      if (isExternalNotifEnabled()) {
        if (targetList.length <= 2) {
          for (const item of targetList) {
            const soundKind = resolveSoundKind(item);
            void showExternalSystemNotification(
              {
                id: item.id,
                title: item.title,
                message: item.message,
                url: resolveUrl(item),
                soundKind,
                requireInteraction: soundKind === 'absensi_alert',
              },
              currentUnread
            );
          }
        } else {
          const attCount = targetList.filter((n) => n.type === 'absensi').length;
          const hasAlert = targetList.some(
            (n) =>
              n.type === 'absensi' && /Alpha|Sakit|Izin|Ditolak/i.test(`${n.title} ${n.message}`)
          );
          void showExternalSystemNotification(
            {
              id: `batch_${primary.id}`,
              title:
                attCount > 0
                  ? `📋 ${attCount} Pembaruan Absensi & Info Madrasah`
                  : `🔔 ${targetList.length} Pemberitahuan Baru Madrasah`,
              message: `${primary.title} — ${primary.message}`,
              url: resolveUrl(primary),
              soundKind: attCount > 0 ? (hasAlert ? 'absensi_alert' : 'absensi') : 'default',
              requireInteraction: hasAlert,
            },
            currentUnread
          );
        }
      } else if (isExternalSoundEnabled()) {
        playNotificationChime(resolveSoundKind(primary));
      }

      const timer = window.setTimeout(() => {
        setLatestToast((prev) => (prev?.id === primary.id ? null : prev));
      }, 6000);
      return () => window.clearTimeout(timer);
    }
  }, [notifications, firebaseUser, profile?.role, loading]);

  // Real-time toast & external system notification when an announcement is posted or updated
  useEffect(() => {
    if (!firebaseUser) return;
    if (!initialAnnounceLoadedRef.current) {
      if (announcements.length > 0 || !loading) {
        announcements.forEach((a) => {
          const sig = `${a.title}_${a.updatedAt?.seconds || a.createdAt?.seconds || ''}_${a.isPublished}`;
          knownAnnouncementSignaturesRef.current.set(a.id, sig);
        });
        initialAnnounceLoadedRef.current = true;
      }
      return;
    }

    const changed = announcements.find((a) => {
      if (!a.isPublished || a.authorUid === firebaseUser.uid) return false;
      const sig = `${a.title}_${a.updatedAt?.seconds || a.createdAt?.seconds || ''}_${a.isPublished}`;
      const prevSig = knownAnnouncementSignaturesRef.current.get(a.id);
      return !prevSig || prevSig !== sig;
    });

    announcements.forEach((a) => {
      const sig = `${a.title}_${a.updatedAt?.seconds || a.createdAt?.seconds || ''}_${a.isPublished}`;
      knownAnnouncementSignaturesRef.current.set(a.id, sig);
    });

    if (changed) {
      const syntheticNotif: NotificationRecord = {
        id: `ann_toast_${changed.id}_${Date.now()}`,
        recipientUid: firebaseUser.uid,
        isBroadcast: true,
        type: 'pengumuman',
        title: `📢 Info Terbaru: ${changed.title}`,
        message: changed.content.slice(0, 160),
        studentId: '',
        studentName: '',
        relatedId: changed.id,
        isRead: false,
        readByUids: [],
        senderUid: changed.authorUid,
        senderName: changed.authorName,
        createdAt: changed.updatedAt || changed.createdAt,
        updatedAt: changed.updatedAt || changed.createdAt,
      };
      setLatestToast(syntheticNotif);
      if (isExternalNotifEnabled()) {
        void showExternalSystemNotification({
          id: `ann-${changed.id}`,
          title: `📢 Info Madrasah: ${changed.title}`,
          message: changed.content.slice(0, 160),
          url: '/?tab=pengumuman',
          soundKind: 'pengumuman',
        });
      } else if (isExternalSoundEnabled()) {
        playNotificationChime('pengumuman');
      }
      const timer = window.setTimeout(() => {
        setLatestToast((prev) => (prev?.relatedId === changed.id ? null : prev));
      }, 6500);
      return () => window.clearTimeout(timer);
    }
  }, [announcements, firebaseUser, loading]);

  const teacherClassIdsKey = useMemo(() => {
    if (!firebaseUser || !profile || profile.role !== 'guru') return '';
    const ids = new Set<string>(profile.classIds || []);
    for (const c of classes) {
      if (c.homeroomTeacherUid === firebaseUser.uid) {
        ids.add(c.id);
      }
    }
    return Array.from(ids).sort().join(',');
  }, [firebaseUser, profile, classes]);

  // Real-time external & in-app notifications for Group Chat messages and Parent Permit submissions
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (profile.role !== 'admin' && profile.role !== 'guru') return;

    const uid = firebaseUser.uid;
    const role = profile.role;
    const scopedClassIds = teacherClassIdsKey ? teacherClassIdsKey.split(',').filter(Boolean) : [];
    const subUnsubs: Array<() => void> = [];

    const pushToast = (toast: NotificationRecord, durationMs = 6000) => {
      setLatestToast(toast);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setLatestToast((prev) => (prev?.id === toast.id ? null : prev));
        toastTimerRef.current = null;
      }, durationMs);
    };

    // 1. Group Chat Messages Watcher
    const chatQueries: Array<Query<DocumentData>> =
      role === 'admin'
        ? [query(collection(db, 'classChatMessages'), orderBy('createdAt', 'desc'), limit(40))]
        : scopedClassIds.map((cid) =>
            query(collection(db, 'classChatMessages'), where('classId', '==', cid), limit(25))
          );

    chatQueries.forEach((cq) => {
      let initialized = false;
      const unsub = onSnapshot(
        cq,
        (snap) => {
          if (!initialized) {
            initialized = true;
            snap.docs.forEach((d) => knownChatIdsRef.current.add(d.id));
            return;
          }
          const incomingChats: ClassChatMessageRecord[] = [];
          snap.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const msg = { ...(change.doc.data() as ClassChatMessageRecord), id: change.doc.id };
              if (!knownChatIdsRef.current.has(msg.id)) {
                knownChatIdsRef.current.add(msg.id);
                if (msg.senderUid !== uid) {
                  incomingChats.push(msg);
                }
              }
            }
          });

          if (incomingChats.length > 0) {
            const latest = incomingChats[incomingChats.length - 1];
            const syntheticToast: NotificationRecord = {
              id: `chat_toast_${latest.id}`,
              recipientUid: uid,
              isBroadcast: false,
              type: 'pengumuman',
              title: `💬 Obrolan Grup Kelas ${latest.className}`,
              message: `${latest.senderName}: ${latest.message.slice(0, 140)}`,
              studentId: '',
              studentName: '',
              relatedId: `chat_${latest.id}`,
              isRead: false,
              readByUids: [],
              senderUid: latest.senderUid,
              senderName: latest.senderName,
              createdAt: latest.createdAt,
              updatedAt: latest.updatedAt,
            };
            pushToast(syntheticToast, 6000);

            if (isExternalNotifEnabled()) {
              for (const item of incomingChats.slice(-2)) {
                void showExternalSystemNotification({
                  id: `chat_${item.id}`,
                  title: `💬 Grup Kelas ${item.className} — ${item.senderName}`,
                  message: item.message.slice(0, 150),
                  url: '/?tab=ruang_guru_chat&sub=chat',
                  soundKind: 'default',
                });
              }
            } else if (isExternalSoundEnabled()) {
              playNotificationChime('default');
            }
          }
        },
        (err) => console.warn('Group chat notification listener error:', err)
      );
      subUnsubs.push(unsub);
    });

    // 2. Parent Permit Submissions Watcher (triggers for teachers & admin when parents submit Izin/Sakit)
    const permitQueries: Array<Query<DocumentData>> =
      role === 'admin'
        ? [query(collection(db, 'attendancePermitRequests'), limit(50))]
        : scopedClassIds.map((cid) =>
            query(collection(db, 'attendancePermitRequests'), where('classId', '==', cid), limit(30))
          );

    permitQueries.forEach((pq) => {
      let initialized = false;
      const unsub = onSnapshot(
        pq,
        (snap) => {
          if (!initialized) {
            initialized = true;
            snap.docs.forEach((d) => {
              const p = d.data() as AttendancePermitRequestRecord;
              knownPermitSignaturesRef.current.set(d.id, p.approvalStatus || 'Menunggu');
            });
            return;
          }

          const newPermits: AttendancePermitRequestRecord[] = [];
          snap.docChanges().forEach((change) => {
            const p = { ...(change.doc.data() as AttendancePermitRequestRecord), id: change.doc.id };
            const prevStatus = knownPermitSignaturesRef.current.get(p.id);
            knownPermitSignaturesRef.current.set(p.id, p.approvalStatus);
            if (
              change.type === 'added' &&
              !prevStatus &&
              p.approvalStatus === 'Menunggu' &&
              p.parentUid !== uid
            ) {
              newPermits.push(p);
            }
          });

          if (newPermits.length > 0) {
            const primary = newPermits[0];
            const syntheticToast: NotificationRecord = {
              id: `permit_toast_${primary.id}`,
              recipientUid: uid,
              isBroadcast: false,
              type: 'absensi',
              title: `📝 Pengajuan ${primary.status} — ${primary.studentName}`,
              message: `Kelas ${primary.className} (${primary.date}): ${primary.reason.slice(0, 130)}`,
              studentId: primary.studentId,
              studentName: primary.studentName,
              relatedId: `permit_${primary.id}`,
              isRead: false,
              readByUids: [],
              senderUid: primary.parentUid,
              senderName: primary.parentName,
              createdAt: primary.createdAt,
              updatedAt: primary.updatedAt,
            };
            pushToast(syntheticToast, 6500);

            if (isExternalNotifEnabled()) {
              for (const item of newPermits.slice(0, 2)) {
                void showExternalSystemNotification({
                  id: `permit_${item.id}`,
                  title: `📝 Pengajuan ${item.status} — ${item.studentName}`,
                  message: `Kelas ${item.className} (${item.date}): ${item.reason.slice(0, 130)}`,
                  url: '/?tab=ruang_guru_chat&sub=permits',
                  soundKind: 'absensi_alert',
                  requireInteraction: true,
                });
              }
            } else if (isExternalSoundEnabled()) {
              playNotificationChime('absensi_alert');
            }
          }
        },
        (err) => console.warn('Permit notification listener error:', err)
      );
      subUnsubs.push(unsub);
    });

    return () => {
      subUnsubs.forEach((fn) => fn());
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [authReady, firebaseUser, profile, teacherClassIdsKey]);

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
    loading,
    latestToast,
    dismissToast: () => setLatestToast(null),
  };
}
