import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BellRing,
  BookCheck,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Database,
  DatabaseBackup,
  Eye,
  FileCheck2,
  FileText,
  FlaskConical,
  FolderKanban,
  GraduationCap,
  HardDrive,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  PiggyBank,
  MessageSquare,
  Printer,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { extractNikFromAuthEmail, extractNisnFromAuthEmail, todayIsoDate } from '../lib/validation';
import { useSchoolData } from '../hooks/useSchoolData';
import {
  clearLegacyStudentPasswordsOnce,
  seedSampleSchoolData,
} from '../services/schoolService';
import {
  ClassScheduleRecord,
  FinanceTransactionRecord,
  MadrasahIdentity,
  OutgoingMailRecord,
  PortalPreviewMode,
  TeacherRecord,
  UserProfile,
} from '../types/school';
import { detectIndonesiaHoliday } from '../utils/indonesiaHolidays';
import {
  AdministrationMailView,
  AdministrasiSubmenu,
  SURAT_KELUAR_CATEGORIES,
  SuratKeluarCategoryFilter,
  SuratMenyuratSubmenu,
} from './AdministrationMailView';
import { AdminManagementView } from './AdminManagementView';
import { AnnouncementsView } from './AnnouncementsView';
import { BackupRestoreView } from './BackupRestoreView';
import {
  FinanceManagementView,
  KeuanganSubmenu,
} from './FinanceManagementView';
import { IdentitasMadrasahView } from './IdentitasMadrasahView';
import { MadrasahLogo } from './MadrasahEmblem';
import { PWAInstallButton } from './PWAInstallButton';
import {
  NotificationBellPopover,
  NotificationCenterPage,
  NotificationToast,
} from './NotificationCenter';
import { SiswaSubmenu, StudentManagementView } from './StudentManagementView';
import { StudentParentPortalView } from './StudentParentPortalView';
import { GuruSubmenu, TeacherDirectoryView } from './TeacherDirectoryView';
import { LmsExamView } from './LmsExamView';
import { AcademicGradesManagementView } from './AcademicGradesManagementView';
import { StudentDisciplineManagementView } from './StudentDisciplineManagementView';
import { TeachingJournalView } from './TeachingJournalView';
import { AttendanceMonitoringLinkView } from './AttendanceMonitoringLinkView';
import { ClassScheduleView } from './ClassScheduleView';
import { ResetPasswordManagementView } from './ResetPasswordManagementView';
import { ClassChatAndPermitView } from './ClassChatAndPermitView';
import { SpmbReportView } from './SpmbReportView';
import { TeacherSavingsCashView } from './TeacherSavingsCashView';
import { LabVisitView } from './LabVisitView';
import { ReportCardHandoverView } from './ReportCardHandoverView';
import { OperatorTasksView } from './OperatorTasksView';
import { OperatorTaskAlarmMonitor } from './OperatorTaskAlarmMonitor';
import { DriveLinksView } from './DriveLinksView';
import { RingtoneSettingsView } from './RingtoneSettingsView';
import { AnimatedMetricValue, InteractiveKineticText } from './MotionPrimitives';

type NavTab =
  | 'overview'
  | 'identitas'
  | 'guru'
  | 'data_siswa'
  | 'absensi_pantau'
  | 'jadwal_pelajaran'
  | 'jurnal_mengajar'
  | 'ujian_lms'
  | 'buku_nilai'
  | 'daftar_raport'
  | 'kedisiplinan'
  | 'tabungan_kas'
  | 'spmb'
  | 'keuangan'
  | 'administrasi'
  | 'list_kerjaan_operator'
  | 'link_drive'
  | 'notifikasi'
  | 'pengaturan_nada'
  | 'pengumuman'
  | 'backup_restore'
  | 'admin'
  | 'reset_password'
  | 'change_own_password'
  | 'perizinan'
  | 'kunjungan_lab'
  | 'grup_chat_siswa'
  | 'ruang_guru'
  | 'ruang_guru_chat';

type NavSectionId = 'utama' | 'ruang_guru' | 'akademik' | 'keuangan_tu' | 'sistem';

interface NavItemConfig {
  id: NavTab;
  label: string;
  section: NavSectionId;
  icon: typeof LayoutDashboard;
  iconIdleClass: string;
  badgeCount?: number;
}

const NAV_SECTIONS: Array<{ id: NavSectionId; label: string }> = [
  { id: 'utama', label: 'Utama & Informasi' },
  { id: 'ruang_guru', label: 'Menu Pendidik' },
  { id: 'akademik', label: 'Kurikulum & Akademik' },
  { id: 'keuangan_tu', label: 'Keuangan & Tata Usaha' },
  { id: 'sistem', label: 'Pengaturan & Sistem' },
];

const KEUANGAN_SUBMENUS: Array<{
  id: KeuanganSubmenu;
  label: string;
  icon: typeof Landmark;
  iconIdleClass: string;
}> = [
  {
    id: 'erkam',
    label: 'ERKAM (Jan–Des)',
    icon: ClipboardList,
    iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
  },
  {
    id: 'bos_madrasah',
    label: 'BOS Madrasah',
    icon: Landmark,
    iconIdleClass: 'bg-amber-500/20 text-amber-300',
  },
  {
    id: 'cetak_kwitansi',
    label: 'Cetak Kwitansi',
    icon: Printer,
    iconIdleClass: 'bg-violet-500/20 text-violet-300',
  },
  {
    id: 'bukti_fisik',
    label: 'Bukti Fisik',
    icon: FileCheck2,
    iconIdleClass: 'bg-rose-500/20 text-rose-300',
  },
];

const SIDEBAR_COLLAPSE_STORAGE_KEY = 'lentera_madrasah_sidebar_collapsed_v1';

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function DashboardWorkspace() {
  const {
    firebaseUser,
    profile,
    isNisnStudentSession,
    isNikTeacherSession,
    changeOwnPassword,
    previewMode,
    setPreviewMode,
    effectiveRole,
    signOut,
  } = useAuth();
  const {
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
    spmbRegistrants,
    studentSavingsTransactions,
    classCashTransactions,
    labSessions,
    labVisits,
    labSlotReservations,
    reportCardHandovers,
    operatorTasks,
    driveLinks,
    loading,
    latestToast,
    dismissToast,
  } = useSchoolData();

  const [chatInitialSubtab, setChatInitialSubtab] = useState<'chat' | 'permits' | 'student_groups'>(() => {
    if (typeof window !== 'undefined') {
      const subParam = new URLSearchParams(window.location.search).get('sub');
      if (subParam === 'permits') return 'permits';
      if (subParam === 'student_groups') return 'student_groups';
    }
    return 'chat';
  });

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'notifikasi') return 'notifikasi';
      if (tabParam === 'pengaturan_nada') return 'pengaturan_nada';
      if (tabParam === 'absensi') return 'absensi_pantau';
      if (tabParam === 'pengumuman') return 'pengumuman';
      if (tabParam === 'perizinan') return 'perizinan';
      if (tabParam === 'kunjungan_lab') return 'kunjungan_lab';
      if (tabParam === 'daftar_raport') return 'daftar_raport';
      if (tabParam === 'list_kerjaan_operator') return 'list_kerjaan_operator';
      if (tabParam === 'link_drive') return 'link_drive';
      if (tabParam === 'grup_chat_siswa') return 'grup_chat_siswa';
      if (tabParam === 'ruang_guru_chat') {
        return profile?.role === 'siswa' || profile?.role === 'orangtua'
          ? 'perizinan'
          : 'ruang_guru_chat';
      }
    }
    return 'overview';
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isParentOrStudentRole = effectiveRole === 'siswa' || effectiveRole === 'orangtua';
    const applyRouteFromSearch = (searchParams: URLSearchParams) => {
      const tab = searchParams.get('tab');
      const sub = searchParams.get('sub');
      if (sub === 'permits' || sub === 'chat' || sub === 'student_groups') {
        setChatInitialSubtab(sub);
      }
      if (tab === 'notifikasi') {
        setActiveTab('notifikasi');
        return true;
      }
      if (tab === 'pengaturan_nada') {
        setActiveTab('pengaturan_nada');
        return true;
      }
      if (tab === 'absensi') {
        setActiveTab('absensi_pantau');
        return true;
      }
      if (tab === 'pengumuman') {
        setActiveTab('pengumuman');
        return true;
      }
      if (tab === 'grup_chat_siswa') {
        if (effectiveRole === 'siswa') {
          setActiveTab('grup_chat_siswa');
        } else if (!isParentOrStudentRole) {
          setChatInitialSubtab('student_groups');
          setActiveTab('ruang_guru_chat');
          setRuangGuruMenuOpen(true);
        }
        return true;
      }
      if (tab === 'perizinan') {
        setActiveTab(isParentOrStudentRole ? 'perizinan' : 'ruang_guru_chat');
        if (!isParentOrStudentRole) {
          setChatInitialSubtab('permits');
          setRuangGuruMenuOpen(true);
        }
        return true;
      }
      if (tab === 'kunjungan_lab') {
        if (effectiveRole === 'siswa' || effectiveRole === 'admin') {
          setActiveTab('kunjungan_lab');
        }
        return true;
      }
      if (tab === 'daftar_raport') {
        if (!isParentOrStudentRole) {
          setActiveTab('daftar_raport');
          setRuangGuruMenuOpen(true);
        }
        return true;
      }
      if (tab === 'list_kerjaan_operator') {
        if (effectiveRole === 'admin') {
          setActiveTab('list_kerjaan_operator');
        }
        return true;
      }
      if (tab === 'link_drive') {
        if (effectiveRole === 'admin') {
          setActiveTab('link_drive');
        }
        return true;
      }
      if (tab === 'ruang_guru_chat') {
        if (isParentOrStudentRole) {
          setActiveTab('perizinan');
        } else {
          setActiveTab('ruang_guru_chat');
          setRuangGuruMenuOpen(true);
        }
        return true;
      }
      return false;
    };

    const url = new URL(window.location.href);
    if (applyRouteFromSearch(url.searchParams)) {
      url.searchParams.delete('tab');
      url.searchParams.delete('sub');
      window.history.replaceState({}, '', url.toString());
    }

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (!event.data) return;
      if (event.data.type === 'OPEN_NOTIFICATIONS') {
        setActiveTab('notifikasi');
      } else if (event.data.type === 'OPEN_TAB') {
        try {
          const targetUrl = new URL(String(event.data.url || '/'), window.location.origin);
          if (!applyRouteFromSearch(targetUrl.searchParams)) {
            setActiveTab('notifikasi');
          }
        } catch {
          setActiveTab('notifikasi');
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [effectiveRole]);

  const [guruSubmenu, setGuruSubmenu] = useState<GuruSubmenu>('direktori');
  const [siswaSubmenu, setSiswaSubmenu] = useState<SiswaSubmenu>('daftar');
  const [keuanganSubmenu, setKeuanganSubmenu] = useState<KeuanganSubmenu | null>(null);
  const [keuanganMenuOpen, setKeuanganMenuOpen] = useState(false);
  const [administrasiSubmenu, setAdministrasiSubmenu] = useState<AdministrasiSubmenu | null>(null);
  const [administrasiSecondSubmenu, setAdministrasiSecondSubmenu] =
    useState<SuratMenyuratSubmenu | null>(null);
  const [suratKeluarCategory, setSuratKeluarCategory] =
    useState<SuratKeluarCategoryFilter>('semua');
  const [administrasiMenuOpen, setAdministrasiMenuOpen] = useState(false);
  const [ruangGuruMenuOpen, setRuangGuruMenuOpen] = useState(false);
  const [journalPrefill, setJournalPrefill] = useState<{
    schedule?: ClassScheduleRecord;
    classId?: string;
    date?: string;
  } | null>(null);
  const [attendanceJumpTarget, setAttendanceJumpTarget] = useState<{
    classId?: string;
    date?: string;
  } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [changePwModalOpen, setChangePwModalOpen] = useState(false);
  const [oldPwInput, setOldPwInput] = useState('');
  const [newPwInput, setNewPwInput] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const legacyWipeAttemptedRef = useRef(false);
  const [legacyClearNotice, setLegacyClearNotice] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !firebaseUser?.uid || profile?.role !== 'admin') return;
    if (legacyWipeAttemptedRef.current) return;
    legacyWipeAttemptedRef.current = true;

    void clearLegacyStudentPasswordsOnce().then((res) => {
      if (res.ran) {
        setLegacyClearNotice(
          res.clearedCount > 0
            ? `${res.clearedCount} akun & password siswa sebelumnya telah dihapus. Admin dan Guru kelas kini dapat membuat atau mengubah password siswa melalui menu Reset Password.`
            : 'Pembersihan password siswa dan data kredensial lama telah selesai. Admin dan Guru kelas kini dapat membuat atau mengubah password siswa melalui menu Reset Password.'
        );
      }
    });
  }, [loading, firebaseUser?.uid, profile?.role]);

  const handleSubmitChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    setChangingPw(true);
    try {
      await changeOwnPassword(oldPwInput, newPwInput);
      setOldPwInput('');
      setNewPwInput('');
      setPwFeedback({ type: 'success', text: 'Password Anda berhasil diperbarui.' });
    } catch (err) {
      setPwFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengubah password.',
      });
    } finally {
      setChangingPw(false);
    }
  };

  const isAdminAccount = profile?.role === 'admin';
  const isAdminView = isAdminAccount && effectiveRole === 'admin';
  const isScopedTeacherAccount = profile?.role === 'guru';
  const canTeach = effectiveRole === 'guru' || effectiveRole === 'admin';

  const assignedClassIdsSet = useMemo(() => {
    if (!isScopedTeacherAccount || !profile) return null;
    const ids = new Set<string>(profile.classIds || []);
    for (const cls of classes) {
      if (cls.homeroomTeacherUid === profile.uid) {
        ids.add(cls.id);
      }
    }
    return ids;
  }, [isScopedTeacherAccount, profile, classes]);

  const classTeacherUidsMap = useMemo<Record<string, string[]>>(() => {
    const map = new Map<string, Set<string>>();
    for (const cls of classes) {
      const set = new Set<string>();
      if (cls.homeroomTeacherUid && cls.homeroomTeacherUid !== 'unassigned') {
        set.add(cls.homeroomTeacherUid);
      }
      map.set(cls.id, set);
    }
    for (const u of allUsers) {
      if (u.role !== 'guru') continue;
      for (const cid of u.classIds || []) {
        const set = map.get(cid) || new Set<string>();
        set.add(u.uid);
        map.set(cid, set);
      }
    }
    const out: Record<string, string[]> = {};
    map.forEach((set, cid) => {
      out[cid] = Array.from(set);
    });
    return out;
  }, [classes, allUsers]);

  const scopedClasses = useMemo(
    () => (assignedClassIdsSet ? classes.filter((c) => assignedClassIdsSet.has(c.id)) : classes),
    [classes, assignedClassIdsSet]
  );

  const scopedStudents = useMemo(
    () => (assignedClassIdsSet ? students.filter((s) => assignedClassIdsSet.has(s.classId)) : students),
    [students, assignedClassIdsSet]
  );

  const scopedStudentIdSet = useMemo(
    () => new Set(scopedStudents.map((s) => s.id)),
    [scopedStudents]
  );

  const scopedStudentMutations = useMemo(
    () =>
      assignedClassIdsSet
        ? studentMutations.filter((m) => assignedClassIdsSet.has(m.classId))
        : studentMutations,
    [studentMutations, assignedClassIdsSet]
  );

  const scopedGrades = useMemo(
    () =>
      assignedClassIdsSet
        ? grades.filter((g) => assignedClassIdsSet.has(g.classId) || scopedStudentIdSet.has(g.studentId))
        : grades,
    [grades, assignedClassIdsSet, scopedStudentIdSet]
  );

  const scopedViolations = useMemo(
    () =>
      assignedClassIdsSet
        ? studentViolations.filter(
            (v) => assignedClassIdsSet.has(v.classId) || scopedStudentIdSet.has(v.studentId)
          )
        : studentViolations,
    [studentViolations, assignedClassIdsSet, scopedStudentIdSet]
  );

  const scopedTeachingJournals = useMemo(
    () =>
      assignedClassIdsSet
        ? teachingJournals.filter((j) => assignedClassIdsSet.has(j.classId))
        : teachingJournals,
    [teachingJournals, assignedClassIdsSet]
  );

  const scopedAttendance = useMemo(
    () =>
      assignedClassIdsSet
        ? attendance.filter((a) => assignedClassIdsSet.has(a.classId))
        : attendance,
    [attendance, assignedClassIdsSet]
  );

  const scopedStudentSavings = useMemo(
    () =>
      assignedClassIdsSet
        ? studentSavingsTransactions.filter(
            (tx) => assignedClassIdsSet.has(tx.classId) || scopedStudentIdSet.has(tx.studentId)
          )
        : studentSavingsTransactions,
    [studentSavingsTransactions, assignedClassIdsSet, scopedStudentIdSet]
  );

  const scopedClassCash = useMemo(
    () =>
      assignedClassIdsSet
        ? classCashTransactions.filter((tx) => assignedClassIdsSet.has(tx.classId))
        : classCashTransactions,
    [classCashTransactions, assignedClassIdsSet]
  );

  const scopedReportCardHandovers = useMemo(
    () =>
      assignedClassIdsSet
        ? reportCardHandovers.filter(
            (r) =>
              assignedClassIdsSet.has(r.classId) ||
              (firebaseUser?.uid ? r.createdBy === firebaseUser.uid || r.homeroomTeacherUid === firebaseUser.uid : false)
          )
        : reportCardHandovers,
    [reportCardHandovers, assignedClassIdsSet, firebaseUser?.uid]
  );

  const scopedClassSchedules = useMemo(() => {
    if (!assignedClassIdsSet || !profile) return classSchedules;
    return classSchedules.filter(
      (s) =>
        assignedClassIdsSet.has(s.classId) ||
        s.teacherUid === profile.uid ||
        (s.teacherUids || []).includes(profile.uid)
    );
  }, [classSchedules, assignedClassIdsSet, profile]);

  const scopedLmsExams = useMemo(
    () =>
      assignedClassIdsSet
        ? lmsExams.filter((e) => Boolean(e.classId) && assignedClassIdsSet.has(e.classId))
        : lmsExams,
    [lmsExams, assignedClassIdsSet]
  );

  const scopedExamIdSet = useMemo(
    () => new Set(scopedLmsExams.map((e) => e.id)),
    [scopedLmsExams]
  );

  const scopedLmsSubmissions = useMemo(
    () =>
      assignedClassIdsSet
        ? lmsSubmissions.filter(
            (sub) =>
              (sub.classId && assignedClassIdsSet.has(sub.classId)) ||
              scopedStudentIdSet.has(sub.studentId) ||
              scopedExamIdSet.has(sub.examId)
          )
        : lmsSubmissions,
    [lmsSubmissions, assignedClassIdsSet, scopedStudentIdSet, scopedExamIdSet]
  );

  const pendingApprovalsCount = useMemo(() => {
    if (!isAdminAccount) return 0;
    const pendingUsers = allUsers.filter((u) => u.role === 'pending').length;
    const pendingMadrasahs = madrasahRegistrations.filter((m) => m.status === 'pending').length;
    return pendingUsers + pendingMadrasahs;
  }, [isAdminAccount, allUsers, madrasahRegistrations]);

  const pendingLabVisitsCount = useMemo(
    () => labVisits.filter((v) => v.status === 'Menunggu').length,
    [labVisits]
  );

  const dueOperatorTasksCount = useMemo(() => {
    const todayStr = todayIsoDate();
    return operatorTasks.filter((t) => {
      if (t.status === 'Selesai') return false;
      const checkDate = t.reminderEnabled && t.reminderDate ? t.reminderDate : t.deadlineDate;
      return Boolean(checkDate && checkDate <= todayStr);
    }).length;
  }, [operatorTasks]);

  const acceptedStudentLabVisitsCount = useMemo(() => {
    if (effectiveRole !== 'siswa' || !firebaseUser?.uid) return 0;
    const studentIds = new Set(students.map((s) => s.id));
    return labVisits.filter(
      (v) =>
        v.status === 'Diterima' &&
        (studentIds.has(v.studentId) || v.studentUid === firebaseUser.uid)
    ).length;
  }, [effectiveRole, firebaseUser?.uid, students, labVisits]);

  const ruangGuruSubmenus = useMemo<
    Array<{
      id: NavTab;
      label: string;
      icon: typeof LayoutDashboard;
      iconIdleClass: string;
      badgeCount?: number;
    }>
  >(
    () => [
      {
        id: 'data_siswa',
        label: 'Data Siswa',
        icon: Users,
        iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
      },
      {
        id: 'absensi_pantau',
        label: 'Link Pantau Absensi',
        icon: CalendarCheck,
        iconIdleClass: 'bg-teal-500/20 text-teal-300',
      },
      {
        id: 'jadwal_pelajaran',
        label: 'Jadwal Pelajaran',
        icon: CalendarDays,
        iconIdleClass: 'bg-sky-500/20 text-sky-300',
        badgeCount: scopedClassSchedules.length > 0 ? scopedClassSchedules.length : undefined,
      },
      {
        id: 'jurnal_mengajar',
        label: 'Jurnal Mengajar',
        icon: BookOpen,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        badgeCount: scopedTeachingJournals.length > 0 ? scopedTeachingJournals.length : undefined,
      },
      {
        id: 'ujian_lms',
        label: 'Ujian CBT',
        icon: FileText,
        iconIdleClass: 'bg-indigo-500/20 text-indigo-300',
      },
      {
        id: 'buku_nilai',
        label: 'Buku Nilai & Asesmen',
        icon: Award,
        iconIdleClass: 'bg-amber-500/20 text-amber-300',
      },
      {
        id: 'daftar_raport',
        label: 'Pengambilan & Penerimaan Raport',
        icon: BookCheck,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        badgeCount: scopedReportCardHandovers.length > 0 ? scopedReportCardHandovers.length : undefined,
      },
      {
        id: 'kedisiplinan',
        label: 'Buku Kedisiplinan & BK',
        icon: ShieldAlert,
        iconIdleClass: 'bg-rose-500/20 text-rose-300',
      },
      {
        id: 'tabungan_kas',
        label: 'Tabungan Siswa & KAS',
        icon: PiggyBank,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
      },
      {
        id: 'ruang_guru_chat' as NavTab,
        label: 'Obrolan Grup & Perizinan Kelas',
        icon: MessageSquare,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
      },
      ...(!isAdminView
        ? [
            {
              id: 'reset_password' as NavTab,
              label: 'Kelola & Ubah Password Siswa',
              icon: KeyRound,
              iconIdleClass: 'bg-teal-500/20 text-teal-300',
            },
          ]
        : []),
    ],
    [
      isAdminView,
      scopedClassSchedules.length,
      scopedTeachingJournals.length,
      scopedReportCardHandovers.length,
    ]
  );

  const ruangGuruTabSet = useMemo(
    () => new Set<NavTab>(ruangGuruSubmenus.map((item) => item.id)),
    [ruangGuruSubmenus]
  );

  const handleNavigateTab = (tab: NavTab) => {
    setActiveTab(tab);
    if (ruangGuruTabSet.has(tab)) {
      setRuangGuruMenuOpen(true);
    }
  };

  const navItems = useMemo<NavItemConfig[]>(() => {
    if (effectiveRole === 'siswa' || effectiveRole === 'orangtua') {
      return [
        // 1. Utama & Informasi
        {
          id: 'overview',
          label: 'Ringkasan Akademik MI',
          section: 'utama',
          icon: LayoutDashboard,
          iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        },
        {
          id: 'pengumuman',
          label: 'Pengumuman Kegiatan',
          section: 'utama',
          icon: Megaphone,
          iconIdleClass: 'bg-amber-500/20 text-amber-300',
        },
        {
          id: 'notifikasi',
          label: 'Notifikasi Real-Time',
          section: 'utama',
          icon: BellRing,
          iconIdleClass: 'bg-rose-500/20 text-rose-300',
          badgeCount: unreadCount,
        },
        {
          id: 'perizinan' as NavTab,
          label: 'Pengajuan Izin / Sakit',
          section: 'utama',
          icon: FileText,
          iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
        },
        ...(effectiveRole === 'siswa'
          ? [
              {
                id: 'grup_chat_siswa' as NavTab,
                label: 'Grup Chat Siswa',
                section: 'utama' as NavSectionId,
                icon: MessageSquare,
                iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
              },
            ]
          : []),

        // 2. Kurikulum & Akademik
        {
          id: 'jadwal_pelajaran',
          label: 'Jadwal Pelajaran',
          section: 'akademik',
          icon: CalendarDays,
          iconIdleClass: 'bg-sky-500/20 text-sky-300',
        },
        {
          id: 'absensi_pantau',
          label: 'Link Pantau Absensi',
          section: 'akademik',
          icon: CalendarCheck,
          iconIdleClass: 'bg-teal-500/20 text-teal-300',
        },
        ...(effectiveRole === 'siswa'
          ? [
              {
                id: 'ujian_lms' as NavTab,
                label: 'Ujian CBT',
                section: 'akademik' as NavSectionId,
                icon: FileText,
                iconIdleClass: 'bg-indigo-500/20 text-indigo-300',
              },
            ]
          : []),
        {
          id: 'buku_nilai',
          label: effectiveRole === 'orangtua' ? 'Nilai Akademik Anak' : 'Nilai Akademik Saya',
          section: 'akademik',
          icon: Award,
          iconIdleClass: 'bg-amber-500/20 text-amber-300',
        },
        {
          id: 'kedisiplinan',
          label: effectiveRole === 'orangtua' ? 'Catatan Kedisiplinan' : 'Buku Kedisiplinan',
          section: 'akademik',
          icon: ShieldAlert,
          iconIdleClass: 'bg-rose-500/20 text-rose-300',
        },
        ...(effectiveRole === 'siswa'
          ? [
              {
                id: 'kunjungan_lab' as NavTab,
                label: 'Pendaftaran Kunjungan Lab',
                section: 'akademik' as NavSectionId,
                icon: FlaskConical,
                iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
                badgeCount:
                  acceptedStudentLabVisitsCount > 0 ? acceptedStudentLabVisitsCount : undefined,
              },
            ]
          : []),
        {
          id: 'identitas',
          label: 'Identitas Madrasah',
          section: 'akademik',
          icon: Building2,
          iconIdleClass: 'bg-sky-500/20 text-sky-300',
        },

        // 3. Pengaturan & Sistem
        {
          id: 'pengaturan_nada' as NavTab,
          label: 'Pengaturan Nada Dering',
          section: 'sistem' as NavSectionId,
          icon: Music,
          iconIdleClass: 'bg-amber-500/20 text-amber-300',
        },
        {
          id: 'change_own_password' as NavTab,
          label: 'Ganti Password Akun',
          section: 'sistem' as NavSectionId,
          icon: KeyRound,
          iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        },
      ];
    }

    if (!isAdminView) {
      return [
        // 1. Utama & Informasi
        {
          id: 'overview',
          label: 'Ringkasan Kelas',
          section: 'utama',
          icon: LayoutDashboard,
          iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        },
        {
          id: 'pengumuman',
          label: 'Pengumuman Kegiatan',
          section: 'utama',
          icon: Megaphone,
          iconIdleClass: 'bg-amber-500/20 text-amber-300',
        },
        {
          id: 'notifikasi',
          label: 'Notifikasi Real-Time',
          section: 'utama',
          icon: BellRing,
          iconIdleClass: 'bg-rose-500/20 text-rose-300',
          badgeCount: unreadCount,
        },

        // 2. Menu Pendidik
        ...((isScopedTeacherAccount || canTeach)
          ? [
              {
                id: 'ruang_guru' as NavTab,
                label: 'Ruang Guru',
                section: 'ruang_guru' as NavSectionId,
                icon: GraduationCap,
                iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
              },
            ]
          : []),

        // 3. Pengaturan & Sistem
        {
          id: 'pengaturan_nada' as NavTab,
          label: 'Pengaturan Nada Dering',
          section: 'sistem' as NavSectionId,
          icon: Music,
          iconIdleClass: 'bg-amber-500/20 text-amber-300',
        },
        {
          id: 'change_own_password' as NavTab,
          label: 'Ganti Password Akun',
          section: 'sistem' as NavSectionId,
          icon: KeyRound,
          iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        },
      ];
    }

    const items: NavItemConfig[] = [
      // 1. Utama & Informasi
      {
        id: 'overview',
        label: 'Ringkasan Madrasah',
        section: 'utama',
        icon: LayoutDashboard,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
      },
      {
        id: 'pengumuman',
        label: 'Pengumuman Kegiatan',
        section: 'utama',
        icon: Megaphone,
        iconIdleClass: 'bg-amber-500/20 text-amber-300',
      },
      {
        id: 'notifikasi',
        label: 'Notifikasi Real-Time',
        section: 'utama',
        icon: BellRing,
        iconIdleClass: 'bg-rose-500/20 text-rose-300',
        badgeCount: unreadCount,
      },

      // 2. Kurikulum & Akademik
      {
        id: 'ruang_guru' as NavTab,
        label: 'Ruang Guru',
        section: 'akademik' as NavSectionId,
        icon: BookOpen,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
      },
      {
        id: 'guru' as NavTab,
        label: 'Data Guru',
        section: 'akademik' as NavSectionId,
        icon: GraduationCap,
        iconIdleClass: 'bg-violet-500/20 text-violet-300',
      },
      {
        id: 'spmb' as NavTab,
        label: 'Laporan SPMB',
        section: 'akademik' as NavSectionId,
        icon: UserPlus,
        iconIdleClass: 'bg-teal-500/20 text-teal-300',
        badgeCount: spmbRegistrants.length > 0 ? spmbRegistrants.length : undefined,
      },
      {
        id: 'kunjungan_lab' as NavTab,
        label: 'Kunjungan Lab',
        section: 'akademik' as NavSectionId,
        icon: FlaskConical,
        iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
        badgeCount: pendingLabVisitsCount > 0 ? pendingLabVisitsCount : undefined,
      },
      {
        id: 'identitas' as NavTab,
        label: 'Identitas Madrasah',
        section: 'akademik' as NavSectionId,
        icon: Building2,
        iconIdleClass: 'bg-sky-500/20 text-sky-300',
      },

      // 3. Keuangan & Tata Usaha
      {
        id: 'keuangan' as NavTab,
        label: 'Keuangan Madrasah',
        section: 'keuangan_tu' as NavSectionId,
        icon: Wallet,
        iconIdleClass: 'bg-lime-500/20 text-lime-300',
      },
      {
        id: 'administrasi' as NavTab,
        label: 'Administrasi',
        section: 'keuangan_tu' as NavSectionId,
        icon: FolderKanban,
        iconIdleClass: 'bg-orange-500/20 text-orange-300',
      },
      {
        id: 'list_kerjaan_operator' as NavTab,
        label: 'List Kerjaan Operator',
        section: 'keuangan_tu' as NavSectionId,
        icon: ClipboardCheck,
        iconIdleClass: 'bg-amber-500/20 text-amber-300',
        badgeCount: dueOperatorTasksCount > 0 ? dueOperatorTasksCount : undefined,
      },
      {
        id: 'link_drive' as NavTab,
        label: 'Link Drive',
        section: 'keuangan_tu' as NavSectionId,
        icon: HardDrive,
        iconIdleClass: 'bg-sky-500/20 text-sky-300',
      },

      // 4. Pengaturan & Sistem
      {
        id: 'pengaturan_nada' as NavTab,
        label: 'Pengaturan Nada Dering',
        section: 'sistem' as NavSectionId,
        icon: Music,
        iconIdleClass: 'bg-amber-500/20 text-amber-300',
      },
      {
        id: 'reset_password' as NavTab,
        label: 'Reset Password Guru & Siswa',
        section: 'sistem' as NavSectionId,
        icon: KeyRound,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
      },
      {
        id: 'backup_restore' as NavTab,
        label: 'Backup & Restore',
        section: 'sistem' as NavSectionId,
        icon: DatabaseBackup,
        iconIdleClass: 'bg-teal-500/20 text-teal-300',
      },
      {
        id: 'admin' as NavTab,
        label: 'Kelola Peran & Akses',
        section: 'sistem' as NavSectionId,
        icon: ShieldCheck,
        iconIdleClass: 'bg-indigo-500/20 text-indigo-300',
        badgeCount: pendingApprovalsCount,
      },
    ];

    return items;
  }, [
    effectiveRole,
    isAdminView,
    isScopedTeacherAccount,
    canTeach,
    unreadCount,
    pendingApprovalsCount,
    scopedClassSchedules.length,
    scopedTeachingJournals.length,
    spmbRegistrants.length,
    pendingLabVisitsCount,
    acceptedStudentLabVisitsCount,
    dueOperatorTasksCount,
  ]);

  useEffect(() => {
    if (!isAdminView) {
      if (
        activeTab === 'identitas' ||
        activeTab === 'guru' ||
        activeTab === 'spmb' ||
        activeTab === 'keuangan' ||
        activeTab === 'administrasi' ||
        activeTab === 'list_kerjaan_operator' ||
        activeTab === 'link_drive' ||
        activeTab === 'backup_restore' ||
        activeTab === 'admin' ||
        (activeTab === 'kunjungan_lab' && effectiveRole !== 'siswa')
      ) {
        setActiveTab('overview');
      }
      if (siswaSubmenu !== 'daftar') {
        setSiswaSubmenu('daftar');
      }
    }
  }, [isAdminView, effectiveRole, activeTab, siswaSubmenu]);

  const groupedNavSections = useMemo(() => {
    return NAV_SECTIONS.map((sec) => ({
      ...sec,
      items: navItems.filter((item) => item.section === sec.id),
    })).filter((sec) => sec.items.length > 0);
  }, [navItems]);

  const handleModeChange = (mode: PortalPreviewMode) => {
    setPreviewMode(mode);
    setActiveTab('overview');
    setKeuanganSubmenu(null);
    setKeuanganMenuOpen(false);
    setAdministrasiSubmenu(null);
    setAdministrasiSecondSubmenu(null);
    setSuratKeluarCategory('semua');
    setAdministrasiMenuOpen(false);
    setRuangGuruMenuOpen(false);
  };

  const handleQuickSeed = async () => {
    if (!firebaseUser || !profile) return;
    setSeeding(true);
    try {
      await seedSampleSchoolData(firebaseUser.uid, profile.displayName);
    } catch (err) {
      console.error('Quick seed failed:', err);
    } finally {
      setSeeding(false);
    }
  };

  const portalLabel =
    effectiveRole === 'guru'
      ? 'Portal Guru'
      : effectiveRole === 'siswa'
      ? 'Portal Siswa'
      : effectiveRole === 'orangtua'
      ? 'Portal Orang Tua'
      : 'Panel Admin';

  const activeRuangGuruSubLabel =
    ruangGuruTabSet.has(activeTab)
      ? activeTab === 'data_siswa'
        ? siswaSubmenu === 'mutasi'
          ? 'Data Siswa / Mutasi Keluar & Masuk'
          : siswaSubmenu === 'kenaikan'
          ? 'Data Siswa / Kenaikan Kelas'
          : siswaSubmenu === 'alumni'
          ? 'Data Siswa / Alumni'
          : 'Data Siswa / Daftar Siswa'
        : ruangGuruSubmenus.find((s) => s.id === activeTab)?.label || ''
      : null;

  const activeNavLabel =
    activeRuangGuruSubLabel
      ? `Ruang Guru / ${activeRuangGuruSubLabel}`
      : activeTab === 'guru'
      ? guruSubmenu === 'wali_kelas'
        ? 'Data Guru / Pengaturan Wali Kelas'
        : guruSubmenu === 'akun_nik'
        ? 'Data Guru / Akun Guru (NIK)'
        : 'Data Guru / Direktori Guru'
      : activeTab === 'data_siswa'
      ? siswaSubmenu === 'mutasi'
        ? 'Data Siswa / Mutasi Keluar & Masuk'
        : siswaSubmenu === 'kenaikan'
        ? 'Data Siswa / Kenaikan Kelas'
        : siswaSubmenu === 'alumni'
        ? 'Data Siswa / Alumni'
        : 'Data Siswa / Daftar Siswa'
      : activeTab === 'keuangan'
      ? keuanganSubmenu
        ? `Keuangan Madrasah / ${KEUANGAN_SUBMENUS.find((s) => s.id === keuanganSubmenu)?.label || ''}`
        : 'Keuangan Madrasah'
      : activeTab === 'administrasi'
      ? administrasiSubmenu === 'surat_menyurat'
        ? administrasiSecondSubmenu === 'surat_keluar'
          ? suratKeluarCategory !== 'semua'
            ? `Administrasi / Surat Keluar / ${
                SURAT_KELUAR_CATEGORIES.find((c) => c.id === suratKeluarCategory)?.label || ''
              }`
            : 'Administrasi / Surat Keluar'
          : 'Administrasi / Surat Menyurat'
        : 'Administrasi'
      : navItems.find((i) => i.id === activeTab)?.label || 'Ringkasan';

  return (
    <div className="min-h-screen bg-[#F1F0EA] flex">
      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (Deep Forest Emerald, collapsible on desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 bg-[#062C21] bg-madrasah-lattice-dark text-[#E6F1EC] border-r border-[#144D3C] flex flex-col transition-all duration-200 lg:static lg:translate-x-0 shrink-0 ${
          sidebarCollapsed ? 'w-[264px] lg:w-[76px]' : 'w-[264px]'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div
          className={`px-4 py-4 border-b border-[#165341] flex items-center gap-2 ${
            sidebarCollapsed ? 'lg:justify-center lg:px-2' : 'justify-between'
          }`}
        >
          <div className="group flex items-center gap-3 min-w-0">
            <MadrasahLogo
              logoUrl={madrasahIdentity?.logoUrl}
              alt={madrasahIdentity?.namaMadrasah || 'Logo Madrasah'}
              className="w-9 h-9 shrink-0 transition-transform duration-200 group-hover:scale-125"
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <span className="block font-display text-base font-bold text-[#FAF8F2] truncate leading-tight">
                  Lentera Madrasah
                </span>
                <span className="block text-[11px] font-medium text-[#F3D88B] truncate mt-0.5">
                  {madrasahIdentity?.namaMadrasah || 'Madrasah Ibtidaiyah (MI)'}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? 'Perluas Sidebar' : 'Kecilkan Sidebar'}
            aria-label={sidebarCollapsed ? 'Perluas Sidebar' : 'Kecilkan Sidebar'}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#B8D1C7] hover:text-[#FAF8F2] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu"
            className="lg:hidden p-1 text-[#B8D1C7] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
          {groupedNavSections.map((section) => (
            <div key={section.id} className="space-y-1">
              {!sidebarCollapsed ? (
                <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#F3D88B]/85">
                  {section.label}
                </p>
              ) : (
                <div className="hidden lg:block mx-2 my-2 border-t border-[#165341]" />
              )}

              {section.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;

                if (item.id === 'keuangan') {
                  return (
                    <div key={item.id} className="space-y-1">
                      <button
                        type="button"
                        title={item.label}
                        onClick={() => {
                          if (sidebarCollapsed) {
                            setActiveTab('keuangan');
                            setKeuanganSubmenu(null);
                            setMobileMenuOpen(false);
                            return;
                          }
                          if (activeTab === 'keuangan') {
                            setKeuanganMenuOpen((prev) => !prev);
                          } else {
                            setActiveTab('keuangan');
                            setKeuanganSubmenu(null);
                            setKeuanganMenuOpen(true);
                            setAdministrasiMenuOpen(false);
                          }
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border relative click-scale ${
                          sidebarCollapsed ? 'lg:justify-center lg:px-2' : ''
                        } ${
                          active
                            ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                            : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="sidebarActiveRail"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#D4A74A]"
                          />
                        )}
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-transform duration-200 ${
                              active ? 'bg-[#D4A74A] text-[#062C21] scale-105' : item.iconIdleClass
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!sidebarCollapsed && (
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                              keuanganMenuOpen ? 'rotate-90 text-[#F3D88B]' : 'text-[#8BB7A7]'
                            }`}
                          />
                        )}
                      </button>

                      <AnimatePresence initial={false}>
                      {keuanganMenuOpen && !sidebarCollapsed && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="overflow-hidden ml-4 pl-3 border-l border-[#1C5E4A] space-y-1"
                        >
                          {KEUANGAN_SUBMENUS.map((sub) => {
                            const SubIcon = sub.icon;
                            const subActive = activeTab === 'keuangan' && keuanganSubmenu === sub.id;

                            return (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => {
                                  setActiveTab('keuangan');
                                  setKeuanganSubmenu(sub.id);
                                  setMobileMenuOpen(false);
                                }}
                                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left border ${
                                  subActive
                                    ? 'bg-[#125C46] text-[#F3D88B] border-[#2C7B63] font-semibold'
                                    : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                                }`}
                              >
                                <span
                                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                    subActive ? 'bg-[#D4A74A] text-[#062C21]' : sub.iconIdleClass
                                  }`}
                                >
                                  <SubIcon className="w-3 h-3" />
                                </span>
                                <span className="truncate">{sub.label}</span>
                              </button>
                            );
                          })}
                        </motion.div>
                      )}
                      </AnimatePresence>
                    </div>
                  );
                }

                if (item.id === 'administrasi') {
                  return (
                    <div key={item.id} className="space-y-1">
                      <button
                        type="button"
                        title={item.label}
                        onClick={() => {
                          if (sidebarCollapsed) {
                            setActiveTab('administrasi');
                            setAdministrasiSubmenu('surat_menyurat');
                            setAdministrasiSecondSubmenu('surat_keluar');
                            setMobileMenuOpen(false);
                            return;
                          }
                          if (activeTab === 'administrasi') {
                            setAdministrasiMenuOpen((prev) => !prev);
                          } else {
                            setActiveTab('administrasi');
                            setAdministrasiSubmenu('surat_menyurat');
                            setAdministrasiSecondSubmenu('surat_keluar');
                            setSuratKeluarCategory('semua');
                            setAdministrasiMenuOpen(true);
                            setKeuanganMenuOpen(false);
                          }
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border relative click-scale ${
                          sidebarCollapsed ? 'lg:justify-center lg:px-2' : ''
                        } ${
                          active
                            ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                            : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="sidebarActiveRail"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#D4A74A]"
                          />
                        )}
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-transform duration-200 ${
                              active ? 'bg-[#D4A74A] text-[#062C21] scale-105' : item.iconIdleClass
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!sidebarCollapsed && (
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                              administrasiMenuOpen ? 'rotate-90 text-[#F3D88B]' : 'text-[#8BB7A7]'
                            }`}
                          />
                        )}
                      </button>

                      <AnimatePresence initial={false}>
                      {administrasiMenuOpen && !sidebarCollapsed && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="overflow-hidden ml-4 pl-3 border-l border-[#1C5E4A] space-y-1"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('administrasi');
                              setAdministrasiSubmenu('surat_menyurat');
                              setAdministrasiSecondSubmenu(null);
                              setSuratKeluarCategory('semua');
                              setMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left border ${
                              activeTab === 'administrasi' &&
                              administrasiSubmenu === 'surat_menyurat' &&
                              !administrasiSecondSubmenu
                                ? 'bg-[#125C46] text-[#F3D88B] border-[#2C7B63] font-semibold'
                                : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                activeTab === 'administrasi' &&
                                administrasiSubmenu === 'surat_menyurat' &&
                                !administrasiSecondSubmenu
                                  ? 'bg-[#D4A74A] text-[#062C21]'
                                  : 'bg-sky-500/20 text-sky-300'
                              }`}
                            >
                              <Mail className="w-3 h-3" />
                            </span>
                            <span className="truncate">Portal Surat</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('administrasi');
                              setAdministrasiSubmenu('surat_menyurat');
                              setAdministrasiSecondSubmenu('surat_keluar');
                              setSuratKeluarCategory('semua');
                              setMobileMenuOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left border ${
                              activeTab === 'administrasi' &&
                              administrasiSecondSubmenu === 'surat_keluar'
                                ? 'bg-[#125C46] text-[#F3D88B] border-[#2C7B63] font-semibold'
                                : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                activeTab === 'administrasi' &&
                                administrasiSecondSubmenu === 'surat_keluar'
                                  ? 'bg-[#D4A74A] text-[#062C21]'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              <Send className="w-3 h-3" />
                            </span>
                            <span className="truncate">Buku Surat Keluar</span>
                          </button>
                        </motion.div>
                      )}
                      </AnimatePresence>
                    </div>
                  );
                }

                if (item.id === 'ruang_guru') {
                  const isRuangGuruActive = ruangGuruTabSet.has(activeTab);

                  return (
                    <div key={item.id} className="space-y-1">
                      <button
                        type="button"
                        title={item.label}
                        onClick={() => {
                          if (sidebarCollapsed) {
                            setSidebarCollapsed(false);
                            try {
                              window.localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, '0');
                            } catch {
                              // Ignore storage error
                            }
                            setRuangGuruMenuOpen(true);
                            return;
                          }
                          setRuangGuruMenuOpen((prev) => {
                            const next = !prev;
                            if (next) {
                              setKeuanganMenuOpen(false);
                              setAdministrasiMenuOpen(false);
                            }
                            return next;
                          });
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border relative click-scale ${
                          sidebarCollapsed ? 'lg:justify-center lg:px-2' : ''
                        } ${
                          isRuangGuruActive || ruangGuruMenuOpen
                            ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                            : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                        }`}
                      >
                        {isRuangGuruActive && (
                          <motion.span
                            layoutId="sidebarActiveRail"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#D4A74A]"
                          />
                        )}
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-transform duration-200 ${
                              isRuangGuruActive || ruangGuruMenuOpen
                                ? 'bg-[#D4A74A] text-[#062C21] scale-105'
                                : item.iconIdleClass
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!sidebarCollapsed && (
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                              ruangGuruMenuOpen ? 'rotate-90 text-[#F3D88B]' : 'text-[#8BB7A7]'
                            }`}
                          />
                        )}
                      </button>

                      <AnimatePresence initial={false}>
                      {ruangGuruMenuOpen && !sidebarCollapsed && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="overflow-hidden ml-4 pl-3 border-l border-[#1C5E4A] space-y-1"
                        >
                          {ruangGuruSubmenus.map((sub) => {
                            const SubIcon = sub.icon;
                            const subActive = activeTab === sub.id;

                            return (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => {
                                  setActiveTab(sub.id);
                                  setMobileMenuOpen(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left border ${
                                  subActive
                                    ? 'bg-[#125C46] text-[#F3D88B] border-[#2C7B63] font-semibold'
                                    : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                      subActive ? 'bg-[#D4A74A] text-[#062C21]' : sub.iconIdleClass
                                    }`}
                                  >
                                    <SubIcon className="w-3 h-3" />
                                  </span>
                                  <span className="truncate">{sub.label}</span>
                                </span>
                                {typeof sub.badgeCount === 'number' && sub.badgeCount > 0 && (
                                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums bg-rose-500 text-white shrink-0">
                                    {sub.badgeCount > 99 ? '99+' : sub.badgeCount}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </motion.div>
                      )}
                      </AnimatePresence>
                    </div>
                  );
                }

                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => {
                      setActiveTab(item.id);
                      setKeuanganMenuOpen(false);
                      setAdministrasiMenuOpen(false);
                      setMobileMenuOpen(false);
                    }}
                    className={`group w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-150 cursor-pointer whitespace-nowrap border relative click-scale ${
                      sidebarCollapsed ? 'lg:justify-center lg:px-2' : 'hover:translate-x-0.5'
                    } ${
                      active
                        ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                        : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="sidebarActiveRail"
                        transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#D4A74A]"
                      />
                    )}
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 ${
                          active ? 'bg-[#D4A74A] text-[#062C21] scale-105' : item.iconIdleClass
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span
                        className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                          sidebarCollapsed
                            ? 'lg:absolute lg:top-1 lg:right-1 lg:px-1 lg:py-0'
                            : ''
                        } ${
                          item.id === 'admin'
                            ? 'bg-amber-400 text-[#062C21]'
                            : 'bg-rose-500 text-white'
                        }`}
                      >
                        {item.badgeCount > 99 ? '99+' : item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div
          className={`p-4 border-t border-[#165341] bg-[#04231A]/70 space-y-3 ${
            sidebarCollapsed ? 'lg:p-3' : ''
          }`}
        >
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#FAF8F2] truncate">{profile?.displayName}</p>
              <p className="text-xs text-[#A8C6BB] truncate font-mono tabular-nums">
                {profile?.role === 'admin' ? 'Administrator Madrasah' : portalLabel} ·{' '}
                {isNisnStudentSession
                  ? `NISN ${extractNisnFromAuthEmail(profile?.email)}`
                  : isNikTeacherSession
                  ? `NIK ${extractNikFromAuthEmail(profile?.email)}`
                  : profile?.email}
              </p>
            </div>
          )}
          {(isNisnStudentSession || isNikTeacherSession) && (
            <button
              type="button"
              onClick={() => {
                setPwFeedback(null);
                setOldPwInput('');
                setNewPwInput('');
                setChangePwModalOpen(true);
              }}
              title="Ubah Password"
              className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#2C6B57] bg-[#0F4938] text-[#F3D88B] text-xs font-medium hover:bg-[#145C46] transition-colors cursor-pointer ${
                sidebarCollapsed ? 'lg:px-2' : ''
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span>Ubah Password</span>}
            </button>
          )}
          <button
            type="button"
            onClick={signOut}
            title="Keluar Akun"
            className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#23614E] bg-[#0A3A2B] text-[#E6F1EC] text-xs font-medium hover:bg-[#104A39] transition-colors cursor-pointer ${
              sidebarCollapsed ? 'lg:px-2' : ''
            }`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Keluar Akun</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Workspace Header */}
        <header className="sticky top-0 z-20 bg-[#FAF9F5] border-b border-[#DDD9CE] px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden p-2 rounded-lg border border-[#D4CFC2] bg-[#FCFBF8] text-slate-700 hover:bg-[#EAE7DC] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs sm:text-sm text-slate-500 truncate flex items-center">
              <span className="font-semibold text-[#064E3B]">{portalLabel}</span>
              <span className="mx-1.5 text-slate-400">/</span>
              <AnimatePresence mode="wait">
                <motion.span
                  key={activeNavLabel}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="text-slate-900 font-medium inline-block truncate"
                >
                  {activeNavLabel}
                </motion.span>
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <PWAInstallButton compact />

            {isAdminAccount && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-[#FCFBF8]">
                <Eye className="w-3.5 h-3.5 text-[#064E3B] shrink-0 hidden sm:block" />
                <label htmlFor="admin-portal-preview" className="text-[11px] font-medium text-slate-500 hidden sm:inline whitespace-nowrap">
                  Pratinjau:
                </label>
                <select
                  id="admin-portal-preview"
                  value={previewMode}
                  onChange={(e) => handleModeChange(e.target.value as PortalPreviewMode)}
                  className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none cursor-pointer pr-1"
                >
                  <option value="admin">Admin</option>
                  <option value="guru">Guru</option>
                  <option value="siswa">Siswa</option>
                  <option value="orangtua">Orang Tua</option>
                </select>
              </div>
            )}

            <NotificationBellPopover
              notifications={notifications}
              unreadCount={unreadCount}
              onOpenAll={() => setActiveTab('notifikasi')}
            />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1240px] w-full mx-auto">
          {legacyClearNotice && (
            <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                <span>{legacyClearNotice}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('reset_password');
                    setLegacyClearNotice(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                >
                  Buka Kelola Password
                </button>
                <button
                  type="button"
                  onClick={() => setLegacyClearNotice(null)}
                  className="p-1.5 rounded-lg text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {loading ? (
            <div className="space-y-4">
              <div className="h-24 w-full bg-[#E5E2D7] rounded-xl animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl animate-pulse" />
                ))}
              </div>
              <div className="h-64 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl animate-pulse" />
            </div>
          ) : (
            <motion.div
              key={`${activeTab}_${effectiveRole}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {(activeTab === 'overview' ||
                activeTab === 'jadwal_pelajaran' ||
                activeTab === 'absensi_pantau' ||
                activeTab === 'perizinan' ||
                activeTab === 'kunjungan_lab' ||
                activeTab === 'grup_chat_siswa' ||
                activeTab === 'buku_nilai' ||
                activeTab === 'kedisiplinan') &&
                (effectiveRole === 'siswa' || effectiveRole === 'orangtua') && (
                  <StudentParentPortalView
                    mode={effectiveRole}
                    students={students}
                    attendance={attendance}
                    announcements={announcements}
                    grades={grades}
                    studentViolations={studentViolations}
                    classes={classes}
                    classSchedules={classSchedules}
                    publicProfiles={publicProfiles}
                    labSessions={labSessions}
                    labVisits={labVisits}
                    labSlotReservations={labSlotReservations}
                    initialTab={
                      activeTab === 'jadwal_pelajaran'
                        ? 'schedule'
                        : activeTab === 'absensi_pantau'
                        ? 'attendance_monitor'
                        : activeTab === 'perizinan'
                        ? 'permits'
                        : activeTab === 'kunjungan_lab' && effectiveRole === 'siswa'
                        ? 'lab_visit'
                        : activeTab === 'grup_chat_siswa' && effectiveRole === 'siswa'
                        ? 'student_groups'
                        : activeTab === 'buku_nilai'
                        ? 'grades'
                        : activeTab === 'kedisiplinan'
                        ? 'violations'
                        : 'overview'
                    }
                  />
                )}

              {activeTab === 'kunjungan_lab' && isAdminView && (
                <LabVisitView
                  mode="admin"
                  labSessions={labSessions}
                  labVisits={labVisits}
                  labSlotReservations={labSlotReservations}
                />
              )}

              {activeTab === 'overview' && canTeach && (
                <TeacherOverview
                  madrasahIdentity={madrasahIdentity}
                  classesCount={scopedClasses.length}
                  studentsCount={scopedStudents.length}
                  teachers={teachers}
                  financeTransactions={financeTransactions}
                  outgoingMails={outgoingMails}
                  todayAttendanceCount={scopedAttendance.filter((a) => a.date === todayIsoDate()).length}
                  lmsExamsCount={scopedLmsExams.length}
                  announcements={announcements}
                  allUsers={allUsers}
                  activeUserProfile={profile}
                  isAdmin={isAdminView}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  assignedClassNames={scopedClasses.map((c) => c.name)}
                  seeding={seeding}
                  onSeed={handleQuickSeed}
                  onNavigate={handleNavigateTab}
                  onOpenKeuanganSubmenu={(sub) => {
                    setActiveTab('keuangan');
                    setKeuanganSubmenu(sub);
                    setKeuanganMenuOpen(true);
                  }}
                  onOpenSuratKeluar={() => {
                    setActiveTab('administrasi');
                    setAdministrasiSubmenu('surat_menyurat');
                    setAdministrasiSecondSubmenu('surat_keluar');
                    setSuratKeluarCategory('semua');
                    setAdministrasiMenuOpen(true);
                  }}
                />
              )}

              {activeTab === 'identitas' && (isAdminView || effectiveRole === 'siswa' || effectiveRole === 'orangtua') && (
                <IdentitasMadrasahView
                  identity={madrasahIdentity}
                  canEdit={isAdminView}
                  onOpenSpmbReport={isAdminView ? () => setActiveTab('spmb') : undefined}
                />
              )}

              {activeTab === 'spmb' && isAdminView && (
                <SpmbReportView
                  registrants={spmbRegistrants}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                />
              )}

              {activeTab === 'guru' && isAdminView && (
                <TeacherDirectoryView
                  teachers={teachers}
                  classes={classes}
                  students={students}
                  allUsers={allUsers}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  activeSubmenu={guruSubmenu}
                  onChangeSubmenu={setGuruSubmenu}
                  onNavigateResetPassword={() => setActiveTab('reset_password')}
                />
              )}

              {activeTab === 'data_siswa' && canTeach && (
                <StudentManagementView
                  students={scopedStudents}
                  classes={scopedClasses}
                  mutations={isAdminView ? scopedStudentMutations : []}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isAdmin={isAdminView}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                  activeSubmenu={isAdminView ? siswaSubmenu : 'daftar'}
                  onChangeSubmenu={(sub) => {
                    if (isAdminView || sub === 'daftar') {
                      setSiswaSubmenu(sub);
                    }
                  }}
                  onNavigateResetPassword={() => handleNavigateTab('reset_password')}
                />
              )}

              {activeTab === 'absensi_pantau' && (
                <AttendanceMonitoringLinkView
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isAdmin={isAdminView}
                />
              )}

              {activeTab === 'jadwal_pelajaran' && canTeach && (
                <ClassScheduleView
                  classes={scopedClasses}
                  schedules={scopedClassSchedules}
                  teachers={teachers}
                  journals={scopedTeachingJournals}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isAdmin={isAdminView}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                  onOpenJournalFromSchedule={(schedule, date) => {
                    setJournalPrefill({ schedule, date });
                    handleNavigateTab('jurnal_mengajar');
                  }}
                />
              )}

              {activeTab === 'ujian_lms' && (
                <LmsExamView
                  exams={effectiveRole === 'siswa' ? lmsExams : scopedLmsExams}
                  submissions={effectiveRole === 'siswa' ? lmsSubmissions : scopedLmsSubmissions}
                  classes={effectiveRole === 'siswa' ? classes : scopedClasses}
                  students={effectiveRole === 'siswa' ? students : scopedStudents}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                />
              )}

              {activeTab === 'buku_nilai' && canTeach && (
                <AcademicGradesManagementView
                  classes={scopedClasses}
                  students={scopedStudents}
                  grades={scopedGrades}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                />
              )}

              {activeTab === 'daftar_raport' && canTeach && (
                <ReportCardHandoverView
                  handovers={scopedReportCardHandovers}
                  classes={scopedClasses}
                  students={scopedStudents}
                  madrasahIdentity={madrasahIdentity}
                  classTeacherUidsMap={classTeacherUidsMap}
                  isAdmin={isAdminView}
                />
              )}

              {activeTab === 'kedisiplinan' && canTeach && (
                <StudentDisciplineManagementView
                  classes={scopedClasses}
                  students={scopedStudents}
                  violations={scopedViolations}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                />
              )}

              {activeTab === 'jurnal_mengajar' && canTeach && (
                <TeachingJournalView
                  classes={scopedClasses}
                  students={scopedStudents}
                  journals={scopedTeachingJournals}
                  schedules={scopedClassSchedules}
                  attendance={scopedAttendance}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                  initialPrefill={journalPrefill}
                  onConsumePrefill={() => setJournalPrefill(null)}
                  onOpenDailyAttendance={(classId, date) => {
                    setAttendanceJumpTarget({ classId, date });
                    handleNavigateTab('absensi_pantau');
                  }}
                />
              )}

              {activeTab === 'tabungan_kas' && canTeach && (
                <TeacherSavingsCashView
                  classes={scopedClasses}
                  students={scopedStudents}
                  savingsTransactions={scopedStudentSavings}
                  cashTransactions={scopedClassCash}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isScopedTeacherAccount={isScopedTeacherAccount}
                  classTeacherUidsMap={classTeacherUidsMap}
                />
              )}

              {activeTab === 'ruang_guru_chat' && canTeach && (
                <ClassChatAndPermitView
                  classes={scopedClasses}
                  students={scopedStudents}
                  publicProfiles={publicProfiles}
                  canTeach={canTeach}
                  isAdmin={isAdminView}
                  isParentOrStudent={false}
                  initialSubtab={chatInitialSubtab}
                />
              )}

              {activeTab === 'keuangan' && isAdminView && (
                <FinanceManagementView
                  transactions={financeTransactions}
                  erkamPlans={erkamPlans}
                  physicalProofs={physicalProofs}
                  physicalProofTypes={physicalProofTypes}
                  teachers={teachers}
                  publicProfiles={publicProfiles}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  madrasahIdentity={madrasahIdentity}
                  activeSubmenu={keuanganSubmenu}
                  onChangeSubmenu={(sub) => {
                    setKeuanganSubmenu(sub);
                  }}
                />
              )}

              {activeTab === 'administrasi' && isAdminView && (
                <AdministrationMailView
                  mails={outgoingMails}
                  students={students}
                  madrasahIdentity={madrasahIdentity}
                  activeSubmenu={administrasiSubmenu}
                  onChangeSubmenu={(sub) => {
                    setAdministrasiSubmenu(sub);
                    if (sub === 'surat_menyurat') {
                      setAdministrasiMenuOpen(true);
                    }
                  }}
                  activeSecondSubmenu={administrasiSecondSubmenu}
                  onChangeSecondSubmenu={(sub2) => {
                    setAdministrasiSecondSubmenu(sub2);
                    if (sub2 === 'surat_keluar') {
                      setAdministrasiMenuOpen(true);
                    }
                  }}
                  selectedCategory={suratKeluarCategory}
                  onChangeCategory={setSuratKeluarCategory}
                />
              )}

              {activeTab === 'list_kerjaan_operator' && isAdminView && (
                <OperatorTasksView
                  tasks={operatorTasks}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  onOpenRingtoneSettings={() => handleNavigateTab('pengaturan_nada')}
                />
              )}

              {activeTab === 'link_drive' && isAdminView && (
                <DriveLinksView
                  links={driveLinks}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                />
              )}

              {activeTab === 'pengumuman' && (
                <AnnouncementsView
                  announcements={announcements}
                  canManage={isAdminView}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  jadwalPelajaranUrl={madrasahIdentity?.jadwalPelajaranUrl}
                  isAdmin={isAdminView}
                  hasMadrasahIdentity={Boolean(madrasahIdentity)}
                />
              )}

              {activeTab === 'notifikasi' && (
                <NotificationCenterPage
                  notifications={notifications}
                  onOpenRingtoneSettings={() => handleNavigateTab('pengaturan_nada')}
                />
              )}

              {activeTab === 'pengaturan_nada' && (
                <RingtoneSettingsView
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  showOperatorAlarmConfig={isAdminView}
                  onOpenOperatorTasks={
                    isAdminView ? () => handleNavigateTab('list_kerjaan_operator') : undefined
                  }
                  onOpenNotifications={() => handleNavigateTab('notifikasi')}
                />
              )}

              {activeTab === 'backup_restore' && isAdminView && (
                <BackupRestoreView madrasahName={madrasahIdentity?.namaMadrasah} />
              )}

              {activeTab === 'admin' && isAdminView && (
                <AdminManagementView
                  users={allUsers}
                  invites={roleInvites}
                  students={students}
                  madrasahRegistrations={madrasahRegistrations}
                />
              )}

              {(activeTab === 'reset_password' || activeTab === 'change_own_password') && (
                <ResetPasswordManagementView
                  teachers={teachers}
                  students={scopedStudents}
                  classes={classes}
                  allUsers={allUsers}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isAdmin={isAdminView}
                  isScopedTeacher={isScopedTeacherAccount || effectiveRole === 'guru'}
                  assignedClassIds={assignedClassIdsSet}
                  defaultTab={
                    activeTab === 'change_own_password' ||
                    effectiveRole === 'siswa' ||
                    effectiveRole === 'orangtua'
                      ? 'sendiri'
                      : isAdminView
                      ? 'guru'
                      : 'siswa'
                  }
                />
              )}
            </motion.div>
          )}
        </main>
      </div>

      <NotificationToast
        notification={latestToast}
        onDismiss={dismissToast}
        onOpenCenter={() => {
          const relatedId = latestToast?.relatedId || '';
          if (relatedId.startsWith('chat_') && canTeach) {
            setChatInitialSubtab('chat');
            handleNavigateTab('ruang_guru_chat');
          } else if (relatedId.startsWith('labv_')) {
            handleNavigateTab('kunjungan_lab');
          } else if (relatedId.startsWith('permit_')) {
            if (canTeach) {
              setChatInitialSubtab('permits');
              handleNavigateTab('ruang_guru_chat');
            } else {
              handleNavigateTab('perizinan');
            }
          } else if (latestToast?.id?.startsWith('ann_toast_')) {
            handleNavigateTab('pengumuman');
          } else {
            handleNavigateTab('notifikasi');
          }
        }}
      />

      {isAdminView && (
        <OperatorTaskAlarmMonitor
          tasks={operatorTasks}
          onOpenTasks={() => handleNavigateTab('list_kerjaan_operator')}
        />
      )}

      <AnimatePresence>
      {changePwModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setChangePwModalOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C]">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-[#F3D88B]" />
                <h2 className="font-display text-base font-bold">
                  {isNikTeacherSession ? 'Ubah Password Akun Guru' : 'Ubah Password Akun'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setChangePwModalOpen(false)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitChangePassword} className="p-6 space-y-4">
              {pwFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    pwFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {pwFeedback.text}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={oldPwInput}
                  onChange={(e) => setOldPwInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password Baru (Minimal 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={32}
                  value={newPwInput}
                  onChange={(e) => setNewPwInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setChangePwModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={changingPw}
                  className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                >
                  {changingPw ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}

function TeacherOverview({
  madrasahIdentity,
  classesCount,
  studentsCount,
  teachers,
  financeTransactions,
  outgoingMails,
  todayAttendanceCount,
  lmsExamsCount,
  announcements,
  allUsers = [],
  activeUserProfile,
  isAdmin,
  isScopedTeacherAccount = false,
  assignedClassNames = [],
  seeding,
  onSeed,
  onNavigate,
  onOpenKeuanganSubmenu,
  onOpenSuratKeluar,
}: {
  madrasahIdentity: MadrasahIdentity | null;
  classesCount: number;
  studentsCount: number;
  teachers: TeacherRecord[];
  financeTransactions: FinanceTransactionRecord[];
  outgoingMails: OutgoingMailRecord[];
  todayAttendanceCount: number;
  lmsExamsCount: number;
  announcements: ReturnType<typeof useSchoolData>['announcements'];
  allUsers?: UserProfile[];
  activeUserProfile?: UserProfile | null;
  isAdmin: boolean;
  isScopedTeacherAccount?: boolean;
  assignedClassNames?: string[];
  seeding: boolean;
  onSeed: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenKeuanganSubmenu: (sub: KeuanganSubmenu) => void;
  onOpenSuratKeluar: () => void;
}) {
  const activeTeachersCount = useMemo(
    () => teachers.filter((t) => t.isActive).length,
    [teachers]
  );

  const bosSummary = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    let count = 0;
    for (const tx of financeTransactions) {
      if (tx.category !== 'bos_madrasah') continue;
      count += 1;
      if (tx.transactionType === 'Masuk') masuk += tx.amount || 0;
      else if (tx.transactionType === 'Keluar') keluar += tx.amount || 0;
    }
    return {
      masuk,
      keluar,
      saldo: masuk - keluar,
      count,
    };
  }, [financeTransactions]);

  const currentMonthPrefix = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const mailsThisMonthCount = useMemo(
    () => outgoingMails.filter((m) => (m.letterDate || '').startsWith(currentMonthPrefix)).length,
    [outgoingMails, currentMonthPrefix]
  );

  const recentAnnouncements = useMemo(() => announcements.slice(0, 3), [announcements]);
  const todayHolidayInfo = useMemo(() => detectIndonesiaHoliday(todayIsoDate()), []);

  const [loginFilterRole, setLoginFilterRole] = useState<'all' | 'admin' | 'guru' | 'siswa' | 'orangtua'>('all');
  const [loginViewMode, setLoginViewMode] = useState<'logged_in' | 'all'>('logged_in');

  const getUserLoginDate = (u: UserProfile): Date | null => {
    const raw = u.lastLogin as unknown;
    if (!raw) return null;
    if (typeof (raw as { toDate?: () => Date }).toDate === 'function') {
      const d = (raw as { toDate: () => Date }).toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    if (typeof raw === 'object' && raw !== null && 'seconds' in raw) {
      const sec = Number((raw as { seconds?: unknown }).seconds);
      if (Number.isFinite(sec)) {
        const d = new Date(sec * 1000);
        return !Number.isNaN(d.getTime()) ? d : null;
      }
    }
    return null;
  };

  const loginSummaryStats = useMemo(() => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    let recorded = 0;
    let todayCount = 0;
    for (const u of allUsers) {
      const d = getUserLoginDate(u);
      if (d) {
        recorded += 1;
        if (`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` === todayKey) {
          todayCount += 1;
        }
      }
    }
    return { total: allUsers.length, recorded, todayCount };
  }, [allUsers]);

  const overviewLoginList = useMemo(() => {
    return [...allUsers]
      .filter((u) => {
        if (loginFilterRole !== 'all' && u.role !== loginFilterRole) return false;
        if (loginViewMode === 'logged_in') {
          return getUserLoginDate(u) !== null;
        }
        return true;
      })
      .sort((a, b) => {
        const msA = getUserLoginDate(a)?.getTime() || 0;
        const msB = getUserLoginDate(b)?.getTime() || 0;
        if (msA !== msB) return msB - msA;
        return a.displayName.localeCompare(b.displayName, 'id-ID');
      });
  }, [allUsers, loginFilterRole, loginViewMode]);

  return (
    <div className="space-y-6">
      {/* Executive Madrasah Overview Banner with Interactive Text & Motion UI */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5"
      >
        <div className="flex items-start gap-4 min-w-0">
          <motion.div
            whileHover={{ scale: 1.18, rotate: 3 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            className="shrink-0 mt-0.5 cursor-pointer"
          >
            <MadrasahLogo
              logoUrl={madrasahIdentity?.logoUrl}
              alt={madrasahIdentity?.namaMadrasah || 'Logo Madrasah'}
              className="w-12 h-12"
            />
          </motion.div>
          <div className="min-w-0">
            <motion.p
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, delay: 0.04 }}
              className="text-xs font-semibold text-[#F3D88B]"
            >
              {madrasahIdentity
                ? `${madrasahIdentity.namaYayasan} · Akreditasi ${madrasahIdentity.statusAkreditasi}`
                : 'Portal Akademik Madrasah Ibtidaiyah (MI)'}
            </motion.p>
            <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5 leading-snug">
              <InteractiveKineticText
                text={madrasahIdentity ? madrasahIdentity.namaMadrasah : 'Ringkasan Akademik Madrasah (MI)'}
                delayOffset={0.04}
                wordClassName="interactive-text-shimmer bg-gradient-to-r from-[#FAF8F2] via-[#FFF5D6] to-[#F3D88B] bg-clip-text text-transparent hover:from-[#FFF5D6] hover:to-[#D4A74A]"
              />
            </h1>
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.28, delay: 0.14 }}
              className="text-xs sm:text-sm text-[#C6DDD4] mt-1"
            >
              {madrasahIdentity
                ? `NSM ${madrasahIdentity.nsm} · NPSN ${madrasahIdentity.npsn} · Kepala Madrasah: ${madrasahIdentity.namaKepalaMadrasah}`
                : isAdmin
                ? 'Pantau perkembangan data siswa kelas I–VI, keuangan BOS, agenda surat, dan pengumuman aktif secara terpadu.'
                : 'Pantau perkembangan data siswa kelas yang Anda ampu, absensi bulanan, buku nilai, kedisiplinan, dan Ujian CBT.'}
            </motion.p>
            {activeUserProfile && (
              <p className="text-[11px] sm:text-xs text-[#F3D88B]/90 mt-1.5 font-medium truncate">
                Login aktif: <span className="text-[#FAF8F2] font-semibold">{activeUserProfile.displayName}</span>
                {activeUserProfile.email ? ` · ${activeUserProfile.email}` : ''}
              </p>
            )}
          </div>
        </div>
      </motion.div>

      {isScopedTeacherAccount && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.06 }}
          className={`rounded-xl px-5 py-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            assignedClassNames.length > 0
              ? 'bg-[#E4EFE9] border-[#B8D5C6] text-[#064E3B]'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <p className="text-xs sm:text-sm font-semibold">
            {assignedClassNames.length > 0
              ? `Akses Guru Terbatas Kelas Diampu: Kelas ${assignedClassNames.join(', ')}`
              : 'Belum Ada Kelas Diampu yang Ditetapkan untuk Akun Anda'}
          </p>
          <p className="text-xs opacity-90">
            {assignedClassNames.length > 0
              ? 'Data Siswa, Pantau Absensi, Buku Nilai, Kedisiplinan, dan Ujian CBT otomatis terfilter hanya untuk kelas Anda.'
              : 'Hubungi Administrator Madrasah agar menetapkan kelas atau status Wali Kelas pada akun NIK Anda.'}
          </p>
        </motion.div>
      )}

      {/* Institutional Identity Strip / Setup Prompt (Admin Only) */}
      {isAdmin &&
        (madrasahIdentity ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.06 }}
            className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-shadow duration-200 hover:shadow-xs"
          >
            <p className="text-xs text-slate-600 truncate">
              Berdiri Tahun <span className="font-mono font-semibold text-slate-900 tabular-nums">{madrasahIdentity.tahunBerdiri}</span> · {madrasahIdentity.alamat} · Kalender Hari Ini:{' '}
              <span className={`font-semibold ${todayHolidayInfo.isHoliday ? 'text-amber-800' : 'text-[#064E3B]'}`}>
                {todayHolidayInfo.isHoliday ? todayHolidayInfo.title : `Hari Aktif (${todayHolidayInfo.dayName})`}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('absensi_pantau')}
                className="nav-link-motion text-xs font-semibold text-teal-800 hover:text-teal-950 whitespace-nowrap cursor-pointer"
              >
                Buka Link Pantau Absensi
              </button>
              <button
                type="button"
                onClick={() => onNavigate('identitas')}
                className="nav-link-motion text-xs font-semibold text-[#064E3B] hover:text-emerald-950 whitespace-nowrap cursor-pointer"
              >
                Kelola Identitas Madrasah
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.06 }}
            className="bg-[#FCFBF8] border border-amber-300/70 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Identitas Madrasah Belum Dilengkapi
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Lengkapi Nama Yayasan, Nama Madrasah, NSM, NPSN, Akreditasi, Tahun Berdiri, Kepala Madrasah, Alamat, dan Logo Drive.
              </p>
            </div>
            <motion.button
              type="button"
              whileHover={{ scale: 1.08, y: -2 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => onNavigate('identitas')}
              className="px-3.5 py-2 rounded-lg border border-amber-700/30 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Isi Identitas Madrasah
            </motion.button>
          </motion.div>
        ))}

      {/* Empty State Onboarding Banner */}
      {classesCount === 0 && studentsCount === 0 && isAdmin && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08 }}
          className="bg-[#FCFBF8] border border-emerald-800/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Mulai Cepat dengan Data Contoh Madrasah Ibtidaiyah (MI)
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Basis data masih kosong. Muat contoh kelas IV A &amp; V B, 5 siswa MI, serta pengumuman kegiatan madrasah.
            </p>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.08, y: -2 }}
            whileTap={{ scale: 0.92 }}
            onClick={onSeed}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-medium hover:bg-[#04392B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Database className="w-4 h-4" />
            <span>{seeding ? 'Memuat Data...' : 'Muat Data Contoh MI'}</span>
          </motion.button>
        </motion.div>
      )}

      {/* Harmonized 4-Column Executive KPI Strip with Motion UI, Hover Zoom & Click-to-Scale */}
      {isAdmin ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onNavigate('data_siswa')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-[#064E3B]/50 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-[#064E3B] transition-colors">
                Siswa &amp; Rombel
              </span>
              <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 text-[#064E3B] flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              <AnimatedMetricValue value={studentsCount} />{' '}
              <span className="text-xs font-sans font-medium text-slate-500">Siswa</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">{classesCount} Rombongan Belajar (I–VI)</p>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onNavigate('guru')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-violet-600/45 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-violet-800 transition-colors">
                Guru &amp; Tendik Aktif
              </span>
              <span className="w-8 h-8 rounded-lg bg-violet-50 border border-violet-200/70 text-violet-700 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <GraduationCap className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              <AnimatedMetricValue value={activeTeachersCount} />{' '}
              <span className="text-xs font-sans font-medium text-slate-500">Orang</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">{teachers.length} total tercatat di direktori</p>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onOpenKeuanganSubmenu('bos_madrasah')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-amber-600/45 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-amber-800 transition-colors">
                Saldo Kas BOS
              </span>
              <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-mono text-xl sm:text-2xl font-bold tabular-nums mt-2.5 truncate ${
                bosSummary.saldo >= 0 ? 'text-[#064E3B]' : 'text-red-700'
              }`}
            >
              <AnimatedMetricValue value={bosSummary.saldo} formatter={formatRupiah} />
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {bosSummary.count} transaksi tercatat
            </p>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={onOpenSuratKeluar}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-sky-600/45 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-sky-800 transition-colors">
                Agenda Surat Keluar
              </span>
              <span className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200/70 text-sky-700 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <Mail className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              <AnimatedMetricValue value={outgoingMails.length} />{' '}
              <span className="text-xs font-sans font-medium text-slate-500">Surat</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {mailsThisMonthCount} diterbitkan bulan ini
            </p>
          </motion.button>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onNavigate('data_siswa')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-[#064E3B]/50 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-[#064E3B] transition-colors">
                Siswa Kelas Diampu
              </span>
              <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 text-[#064E3B] flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              <AnimatedMetricValue value={studentsCount} />{' '}
              <span className="text-xs font-sans font-medium text-slate-500">Siswa</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">{classesCount} Rombel yang Anda ampu</p>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onNavigate('absensi_pantau')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-teal-600/45 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-teal-800 transition-colors">
                Link Pantau Absensi
              </span>
              <span className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200/70 text-teal-700 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <CalendarCheck className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              {todayHolidayInfo.isHoliday ? (
                <span className="text-amber-700">Libur</span>
              ) : (
                <>
                  <AnimatedMetricValue value={todayAttendanceCount} />{' '}
                  <span className="text-xs font-sans font-medium text-slate-500">Siswa</span>
                </>
              )}
            </p>
            <p className="text-xs text-slate-500 mt-1 truncate">
              {todayHolidayInfo.isHoliday
                ? todayHolidayInfo.nationalHolidayName || 'Hari Minggu'
                : 'Tautan rekap & pantau kehadiran'}
            </p>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onNavigate('ujian_lms')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-indigo-600/45 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-indigo-800 transition-colors">
                Ujian CBT
              </span>
              <span className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200/70 text-indigo-700 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <FileText className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              <AnimatedMetricValue value={lmsExamsCount} />{' '}
              <span className="text-xs font-sans font-medium text-slate-500">Paket</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">Ujian CBT &amp; TKA kelas yang Anda ampu</p>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -6, scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={{ duration: 0.22, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onNavigate('pengumuman')}
            className="group text-left bg-[#FCFBF8] border border-[#DDD9CE] hover:border-amber-600/45 relative hover:z-20 hover:shadow-xl rounded-xl p-5 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 group-hover:text-amber-800 transition-colors">
                Pengumuman Aktif
              </span>
              <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-125 group-hover:-rotate-6">
                <Megaphone className="w-4 h-4" />
              </span>
            </div>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-2.5">
              <AnimatedMetricValue value={announcements.length} />{' '}
              <span className="text-xs font-sans font-medium text-slate-500">Info</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">Agenda resmi madrasah</p>
          </motion.button>
        </div>
      )}

      {/* Akun yang Sudah Login (Admin Only — immediately visible in Ringkasan) */}
      {isAdmin && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden shadow-xs"
        >
          <div className="px-5 py-3.5 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-[#E4EFE9] border border-[#B8D5C6] text-[#064E3B] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Akun yang Sudah Login ({loginSummaryStats.recorded} dari {loginSummaryStats.total} akun)
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-600">
                  {loginSummaryStats.todayCount} akun aktif hari ini · Diurutkan dari login terbaru
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex rounded-lg border border-[#D4CFC2] bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLoginViewMode('logged_in')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    loginViewMode === 'logged_in'
                      ? 'bg-[#064E3B] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sudah Login ({loginSummaryStats.recorded})
                </button>
                <button
                  type="button"
                  onClick={() => setLoginViewMode('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    loginViewMode === 'all'
                      ? 'bg-[#064E3B] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua Akun ({loginSummaryStats.total})
                </button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="group inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#064E3B]/30 bg-white text-xs font-semibold text-[#064E3B] hover:bg-[#E4EFE9] cursor-pointer whitespace-nowrap transition-colors"
              >
                <span>Kelola Peran &amp; Akses</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>

          <div className="px-5 pt-3 pb-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Semua Peran' },
                  { id: 'admin', label: 'Admin' },
                  { id: 'guru', label: 'Guru' },
                  { id: 'siswa', label: 'Siswa' },
                  { id: 'orangtua', label: 'Orang Tua' },
                ] as const
              ).map((roleOpt) => (
                <button
                  key={roleOpt.id}
                  type="button"
                  onClick={() => setLoginFilterRole(roleOpt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    loginFilterRole === roleOpt.id
                      ? 'bg-[#062C21] text-[#F3D88B] border-[#062C21]'
                      : 'bg-white text-slate-600 border-[#DDD9CE] hover:bg-[#F5F3EC]'
                  }`}
                >
                  {roleOpt.label}
                </button>
              ))}
            </div>

            {overviewLoginList.length === 0 ? (
              <div className="py-5 px-4 rounded-lg border border-dashed border-[#D4CFC2] bg-white text-center space-y-1">
                <p className="text-xs sm:text-sm font-semibold text-slate-800">
                  {loginViewMode === 'logged_in'
                    ? 'Belum ada waktu login yang cocok dengan filter ini.'
                    : 'Tidak ada akun pada peran ini.'}
                </p>
                <p className="text-xs text-slate-500">
                  Waktu login tercatat otomatis setiap kali akun membuka atau masuk ulang ke portal.
                </p>
                {loginViewMode === 'logged_in' && loginSummaryStats.total > 0 && (
                  <button
                    type="button"
                    onClick={() => setLoginViewMode('all')}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] hover:underline cursor-pointer"
                  >
                    Tampilkan semua {loginSummaryStats.total} akun terdaftar
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto border border-[#EAE6DB] rounded-lg bg-white">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#F5F3EC] border-b border-[#EAE6DB] text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="py-2 px-3 w-10 text-center">No</th>
                      <th className="py-2 px-3">Nama Akun</th>
                      <th className="py-2 px-3">Peran</th>
                      <th className="py-2 px-3 hidden md:table-cell">Email / Username</th>
                      <th className="py-2 px-3 text-right">Waktu Login</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE2] text-xs sm:text-sm">
                    {overviewLoginList.map((u, idx) => {
                      const d = getUserLoginDate(u);
                      const isSelf = activeUserProfile?.uid === u.uid;
                      const roleLabel =
                        u.role === 'admin'
                          ? 'Admin'
                          : u.role === 'guru'
                          ? 'Guru'
                          : u.role === 'siswa'
                          ? 'Siswa'
                          : u.role === 'orangtua'
                          ? 'Orang Tua'
                          : 'Pending';
                      const roleStyle =
                        u.role === 'admin'
                          ? 'bg-[#064E3B] text-[#F3D88B]'
                          : u.role === 'guru'
                          ? 'bg-violet-100 text-violet-800'
                          : u.role === 'siswa'
                          ? 'bg-sky-100 text-sky-800'
                          : u.role === 'orangtua'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800';
                      const timeText = d
                        ? d.toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })
                        : 'Belum tercatat';

                      return (
                        <tr
                          key={`overview-login-${u.uid}`}
                          onClick={() => onNavigate('admin')}
                          className={`cursor-pointer transition-colors ${
                            isSelf ? 'bg-[#E4EFE9]/45 hover:bg-[#E4EFE9]/75' : 'hover:bg-[#F7F5EE]'
                          }`}
                        >
                          <td className="py-2 px-3 text-center font-mono text-xs text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3">
                            <p className="font-semibold text-slate-900">
                              {u.displayName}
                              {isSelf && (
                                <span className="ml-1.5 text-[10px] font-semibold text-[#064E3B]">
                                  (Akun Anda)
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 md:hidden break-all">{u.email}</p>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${roleStyle}`}>
                              {roleLabel}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-xs text-slate-600 hidden md:table-cell break-all">
                            {u.email}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono text-xs whitespace-nowrap tabular-nums ${
                              d ? 'font-semibold text-[#064E3B]' : 'text-slate-400 italic font-sans'
                            }`}
                          >
                            {timeText}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {/* Akses Cepat Akademik: Link Pantau Absensi, Jurnal Mengajar, Buku Nilai & Kedisiplinan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -6, scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          transition={{ duration: 0.22, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => onNavigate('absensi_pantau')}
          className="flex items-center justify-between p-4 bg-[#FCFBF8] border border-[#DDD9CE] hover:border-teal-500/50 relative hover:z-20 hover:shadow-xl rounded-xl text-left group cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0 group-hover:scale-125 group-hover:-rotate-6 transition-transform duration-200">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 group-hover:text-teal-800 transition-colors">
                Link Pantau Absensi
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Akses tautan Google Sheets &amp; pantau rekap kehadiran siswa
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 group-hover:translate-x-1.5 transition-all duration-200 shrink-0 ml-2" />
        </motion.button>

        <motion.button
          type="button"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -6, scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          transition={{ duration: 0.22, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => onNavigate('jurnal_mengajar')}
          className="flex items-center justify-between p-4 bg-[#FCFBF8] border border-[#DDD9CE] hover:border-emerald-600/50 relative hover:z-20 hover:shadow-xl rounded-xl text-left group cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center shrink-0 group-hover:scale-125 group-hover:-rotate-6 transition-transform duration-200">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 group-hover:text-[#064E3B] transition-colors">
                Jurnal Mengajar
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Catatan materi, metode &amp; refleksi KBM harian
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#064E3B] group-hover:translate-x-1.5 transition-all duration-200 shrink-0 ml-2" />
        </motion.button>

        <motion.button
          type="button"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -6, scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          transition={{ duration: 0.22, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => onNavigate('buku_nilai')}
          className="flex items-center justify-between p-4 bg-[#FCFBF8] border border-[#DDD9CE] hover:border-amber-500/50 relative hover:z-20 hover:shadow-xl rounded-xl text-left group cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0 group-hover:scale-125 group-hover:-rotate-6 transition-transform duration-200">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 group-hover:text-amber-800 transition-colors">
                Buku Nilai &amp; Asesmen
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Kelola nilai UH, STS, SAS, TKA &amp; tugas
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-700 group-hover:translate-x-1.5 transition-all duration-200 shrink-0 ml-2" />
        </motion.button>

        <motion.button
          type="button"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -6, scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          transition={{ duration: 0.22, delay: 0.26, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => onNavigate('kedisiplinan')}
          className="flex items-center justify-between p-4 bg-[#FCFBF8] border border-[#DDD9CE] hover:border-rose-500/50 relative hover:z-20 hover:shadow-xl rounded-xl text-left group cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0 group-hover:scale-125 group-hover:-rotate-6 transition-transform duration-200">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900 group-hover:text-rose-800 transition-colors">
                Buku Kedisiplinan &amp; BK
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Pencatatan pelanggaran &amp; poin 1 tahun ajaran
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-700 group-hover:translate-x-1.5 transition-all duration-200 shrink-0 ml-2" />
        </motion.button>
      </div>

      {/* 2-Column Executive Summary: Keuangan BOS (Admin Only) & Pengumuman Terbaru */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {isAdmin && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden flex flex-col hover:shadow-sm transition-shadow duration-200"
          >
            <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Ringkasan Keuangan &amp; BOS</h2>
              <button
                type="button"
                onClick={() => onNavigate('keuangan')}
                className="group inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] hover:text-emerald-950 cursor-pointer click-scale"
              >
                <span>Kelola Keuangan</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-[#FAF8F2] border border-[#EAE6DB] hover:border-[#064E3B]/35 hover-zoom-card">
                  <p className="text-xs text-slate-500">Total Penerimaan BOS</p>
                  <p className="font-mono text-base font-bold text-[#064E3B] tabular-nums mt-1">
                    <AnimatedMetricValue value={bosSummary.masuk} formatter={formatRupiah} />
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#FAF8F2] border border-[#EAE6DB] hover:border-amber-600/35 hover-zoom-card">
                  <p className="text-xs text-slate-500">Total Belanja BOS</p>
                  <p className="font-mono text-base font-bold text-amber-700 tabular-nums mt-1">
                    <AnimatedMetricValue value={bosSummary.keluar} formatter={formatRupiah} />
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EAE6DB]">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.1, y: -2 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onOpenKeuanganSubmenu('erkam')}
                  className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-slate-700 hover:bg-[#F5F3EC] hover:border-[#064E3B]/40 transition-colors cursor-pointer"
                >
                  ERKAM
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.1, y: -2 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onOpenKeuanganSubmenu('bos_madrasah')}
                  className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-slate-700 hover:bg-[#F5F3EC] hover:border-[#064E3B]/40 transition-colors cursor-pointer"
                >
                  Buku Kas BOS
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.1, y: -2 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onOpenKeuanganSubmenu('cetak_kwitansi')}
                  className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-slate-700 hover:bg-[#F5F3EC] hover:border-[#064E3B]/40 transition-colors cursor-pointer"
                >
                  Cetak Kwitansi
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.1, y: -2 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onOpenKeuanganSubmenu('bukti_fisik')}
                  className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-slate-700 hover:bg-[#F5F3EC] hover:border-[#064E3B]/40 transition-colors cursor-pointer"
                >
                  Bukti Fisik
                </motion.button>
              </div>
            </div>
          </motion.div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.26, ease: [0.16, 1, 0.3, 1] }}
          className={`${isAdmin ? 'lg:col-span-6' : 'lg:col-span-12'} bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden flex flex-col hover:shadow-sm transition-shadow duration-200`}
        >
          <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Pengumuman &amp; Agenda Terbaru ({announcements.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('pengumuman')}
              className="group inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] hover:text-emerald-950 cursor-pointer click-scale"
            >
              <span>Lihat Semua</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
            </button>
          </div>
          <div className="p-5 flex-1">
            {recentAnnouncements.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-4">
                <p className="text-sm font-medium text-slate-700">Belum ada pengumuman aktif</p>
                <p className="text-xs text-slate-500 mt-1">
                  Tambahkan agenda atau informasi kegiatan madrasah untuk siswa dan guru.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#EAE6DB]">
                {recentAnnouncements.map((item) => (
                  <li
                    key={item.id}
                    onClick={() => onNavigate('pengumuman')}
                    className="py-2.5 first:pt-0 last:pb-0 px-2 -mx-2 rounded-lg hover:bg-[#F5F3EC]/80 hover:translate-x-1 transition-all duration-150 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{item.content}</p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0">
                        {item.eventDate || item.category}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
