import { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Database,
  DatabaseBackup,
  FileCheck2,
  FolderKanban,
  GraduationCap,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Printer,
  Send,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSchoolData } from '../hooks/useSchoolData';
import { seedSampleSchoolData } from '../services/schoolService';
import { MadrasahIdentity, PortalPreviewMode } from '../types/school';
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

type NavTab =
  | 'overview'
  | 'identitas'
  | 'guru'
  | 'data_siswa'
  | 'keuangan'
  | 'administrasi'
  | 'notifikasi'
  | 'pengumuman'
  | 'backup_restore'
  | 'admin';

interface NavItemConfig {
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
  iconIdleClass: string;
  iconActiveClass: string;
}

const KEUANGAN_SUBMENUS: Array<{
  id: KeuanganSubmenu;
  label: string;
  icon: typeof Landmark;
  iconIdleClass: string;
  activeClass: string;
}> = [
  {
    id: 'erkam',
    label: 'ERKAM (Jan–Des)',
    icon: ClipboardList,
    iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
    activeClass: 'bg-cyan-400 text-slate-950 font-semibold',
  },
  {
    id: 'bos_madrasah',
    label: 'BOS Madrasah',
    icon: Landmark,
    iconIdleClass: 'bg-amber-500/20 text-amber-300',
    activeClass: 'bg-amber-400 text-slate-950 font-semibold',
  },
  {
    id: 'cetak_kwitansi',
    label: 'Cetak Kwitansi',
    icon: Printer,
    iconIdleClass: 'bg-violet-500/20 text-violet-300',
    activeClass: 'bg-violet-400 text-slate-950 font-semibold',
  },
  {
    id: 'bukti_fisik',
    label: 'Bukti Fisik',
    icon: FileCheck2,
    iconIdleClass: 'bg-rose-500/20 text-rose-300',
    activeClass: 'bg-rose-400 text-slate-950 font-semibold',
  },
];

const SURAT_CATEGORY_SIDEBAR_COLORS: Record<
  string,
  { iconIdleClass: string; activeClass: string }
> = {
  surat_keterangan: {
    iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
    activeClass: 'bg-emerald-400 text-slate-950 font-semibold',
  },
  undangan: {
    iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
    activeClass: 'bg-cyan-400 text-slate-950 font-semibold',
  },
  pemberitahuan: {
    iconIdleClass: 'bg-amber-500/20 text-amber-300',
    activeClass: 'bg-amber-400 text-slate-950 font-semibold',
  },
  surat_mutasi: {
    iconIdleClass: 'bg-violet-500/20 text-violet-300',
    activeClass: 'bg-violet-400 text-slate-950 font-semibold',
  },
  surat_lainnya: {
    iconIdleClass: 'bg-rose-500/20 text-rose-300',
    activeClass: 'bg-rose-400 text-slate-950 font-semibold',
  },
  sk_panitia: {
    iconIdleClass: 'bg-teal-500/20 text-teal-300',
    activeClass: 'bg-teal-400 text-slate-950 font-semibold',
  },
};

export function DashboardWorkspace() {
  const { firebaseUser, profile, previewMode, setPreviewMode, effectiveRole, signOut } = useAuth();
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
    outgoingMails,
    madrasahRegistrations,
    attendanceReportLinks,
    loading,
    latestToast,
    dismissToast,
  } = useSchoolData();

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'notifikasi') return 'notifikasi';
    }
    return 'pengumuman';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') === 'notifikasi') {
      setActiveTab('notifikasi');
      url.searchParams.delete('tab');
      window.history.replaceState({}, '', url.toString());
    }

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'OPEN_NOTIFICATIONS') {
        setActiveTab('notifikasi');
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);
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
  const [suratMenyuratOpen, setSuratMenyuratOpen] = useState(false);
  const [suratKeluarOpen, setSuratKeluarOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const isAdminAccount = profile?.role === 'admin';
  const canTeach = effectiveRole === 'guru' || effectiveRole === 'admin';

  const navItems = useMemo<NavItemConfig[]>(() => {
    if (effectiveRole === 'siswa' || effectiveRole === 'orangtua') {
      return [
        {
          id: 'pengumuman',
          label: 'Pengumuman Kegiatan',
          icon: Megaphone,
          iconIdleClass: 'bg-amber-500/20 text-amber-300',
          iconActiveClass: 'bg-amber-400 text-slate-950',
        },
        {
          id: 'overview',
          label: 'Ringkasan Akademik MI',
          icon: LayoutDashboard,
          iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
          iconActiveClass: 'bg-emerald-400 text-slate-950',
        },
        {
          id: 'identitas',
          label: 'Identitas Madrasah',
          icon: Building2,
          iconIdleClass: 'bg-sky-500/20 text-sky-300',
          iconActiveClass: 'bg-sky-400 text-slate-950',
        },
        {
          id: 'notifikasi',
          label: 'Notifikasi Real-Time',
          icon: BellRing,
          iconIdleClass: 'bg-rose-500/20 text-rose-300',
          iconActiveClass: 'bg-rose-400 text-slate-950',
        },
      ];
    }

    const items: NavItemConfig[] = [
      {
        id: 'pengumuman',
        label: 'Pengumuman Kegiatan',
        icon: Megaphone,
        iconIdleClass: 'bg-amber-500/20 text-amber-300',
        iconActiveClass: 'bg-amber-400 text-slate-950',
      },
      {
        id: 'overview',
        label: 'Ringkasan Madrasah',
        icon: LayoutDashboard,
        iconIdleClass: 'bg-emerald-500/20 text-emerald-300',
        iconActiveClass: 'bg-emerald-400 text-slate-950',
      },
      {
        id: 'identitas',
        label: 'Identitas Madrasah',
        icon: Building2,
        iconIdleClass: 'bg-sky-500/20 text-sky-300',
        iconActiveClass: 'bg-sky-400 text-slate-950',
      },
      ...(isAdminAccount
        ? [
            {
              id: 'guru' as NavTab,
              label: 'Data Guru',
              icon: GraduationCap,
              iconIdleClass: 'bg-violet-500/20 text-violet-300',
              iconActiveClass: 'bg-violet-400 text-slate-950',
            },
          ]
        : []),
      {
        id: 'data_siswa',
        label: 'Data Siswa',
        icon: Users,
        iconIdleClass: 'bg-cyan-500/20 text-cyan-300',
        iconActiveClass: 'bg-cyan-400 text-slate-950',
      },
      {
        id: 'keuangan',
        label: 'Keuangan Madrasah',
        icon: Wallet,
        iconIdleClass: 'bg-lime-500/20 text-lime-300',
        iconActiveClass: 'bg-lime-400 text-slate-950',
      },
      {
        id: 'administrasi',
        label: 'Administrasi',
        icon: FolderKanban,
        iconIdleClass: 'bg-orange-500/20 text-orange-300',
        iconActiveClass: 'bg-orange-400 text-slate-950',
      },
      {
        id: 'notifikasi',
        label: 'Notifikasi Real-Time',
        icon: BellRing,
        iconIdleClass: 'bg-rose-500/20 text-rose-300',
        iconActiveClass: 'bg-rose-400 text-slate-950',
      },
      {
        id: 'backup_restore',
        label: 'Backup & Restore',
        icon: DatabaseBackup,
        iconIdleClass: 'bg-teal-500/20 text-teal-300',
        iconActiveClass: 'bg-teal-400 text-slate-950',
      },
    ];

    if (isAdminAccount) {
      items.push({
        id: 'admin',
        label: 'Kelola Peran & Akses',
        icon: ShieldCheck,
        iconIdleClass: 'bg-indigo-500/20 text-indigo-300',
        iconActiveClass: 'bg-indigo-400 text-slate-950',
      });
    }
    return items;
  }, [effectiveRole, isAdminAccount]);

  const handleModeChange = (mode: PortalPreviewMode) => {
    setPreviewMode(mode);
    setActiveTab('pengumuman');
    setKeuanganSubmenu(null);
    setKeuanganMenuOpen(false);
    setAdministrasiSubmenu(null);
    setAdministrasiSecondSubmenu(null);
    setSuratKeluarCategory('semua');
    setAdministrasiMenuOpen(false);
    setSuratMenyuratOpen(false);
    setSuratKeluarOpen(false);
  };

  const handleQuickSeed = async () => {
    if (!firebaseUser || !profile) return;
    setSeeding(true);
    try {
      await seedSampleSchoolData(firebaseUser.uid, profile.displayName);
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

  const activeNavLabel =
    activeTab === 'guru'
      ? guruSubmenu === 'wali_kelas'
        ? 'Data Guru / Pengaturan Wali Kelas'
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
            ? `Administrasi / Surat Menyurat / Surat Keluar / ${
                SURAT_KELUAR_CATEGORIES.find((c) => c.id === suratKeluarCategory)?.label || ''
              }`
            : 'Administrasi / Surat Menyurat / Surat Keluar'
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

      {/* Left Sidebar (264px Deep Forest Emerald) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[264px] bg-[#062C21] bg-madrasah-lattice-dark text-[#E6F1EC] border-r border-[#144D3C] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-[#165341] flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <MadrasahLogo
              logoUrl={madrasahIdentity?.logoUrl}
              alt={madrasahIdentity?.namaMadrasah || 'Logo Madrasah'}
              className="w-9 h-9 shrink-0"
            />
            <div className="min-w-0">
              <span className="block font-display text-base font-bold text-[#FAF8F2] truncate leading-tight">
                Lentera Madrasah
              </span>
              <span className="block text-[11px] font-medium text-[#F3D88B] truncate mt-0.5">
                {madrasahIdentity?.namaMadrasah || 'Madrasah Ibtidaiyah (MI)'}
              </span>
            </div>
          </div>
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
          <div className="space-y-1">
            <p className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#F3D88B]">
              Menu Utama Madrasah
            </p>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;

              if (item.id === 'keuangan') {
                return (
                  <div key={item.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTab === 'keuangan') {
                          setKeuanganMenuOpen((prev) => !prev);
                        } else {
                          setActiveTab('keuangan');
                          setKeuanganSubmenu(null);
                          setKeuanganMenuOpen(true);
                          setAdministrasiMenuOpen(false);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                        active
                          ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                          : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                            active ? item.iconActiveClass : item.iconIdleClass
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {keuanganMenuOpen ? (
                        <ChevronDown className="w-4 h-4 shrink-0 text-lime-300" />
                      ) : (
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#8BB7A7]" />
                      )}
                    </button>

                    {keuanganMenuOpen && (
                      <div className="ml-4 pl-3 border-l border-[#1C5E4A] space-y-1">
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
                              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                                subActive
                                  ? sub.activeClass
                                  : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2]'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                  subActive ? 'bg-slate-950/15 text-slate-950' : sub.iconIdleClass
                                }`}
                              >
                                <SubIcon className="w-3 h-3" />
                              </span>
                              <span className="truncate">{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              if (item.id === 'administrasi') {
                return (
                  <div key={item.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTab === 'administrasi') {
                          setAdministrasiMenuOpen((prev) => !prev);
                        } else {
                          setActiveTab('administrasi');
                          setAdministrasiSubmenu('surat_menyurat');
                          setAdministrasiSecondSubmenu(null);
                          setSuratKeluarCategory('semua');
                          setAdministrasiMenuOpen(true);
                          setSuratMenyuratOpen(true);
                          setSuratKeluarOpen(false);
                          setKeuanganMenuOpen(false);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                        active
                          ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                          : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                            active ? item.iconActiveClass : item.iconIdleClass
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {administrasiMenuOpen ? (
                        <ChevronDown className="w-4 h-4 shrink-0 text-orange-300" />
                      ) : (
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#8BB7A7]" />
                      )}
                    </button>

                    {administrasiMenuOpen && (
                      <div className="ml-4 pl-3 border-l border-[#1C5E4A] space-y-1">
                        {/* Submenu Pertama: Surat Menyurat */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('administrasi');
                              setAdministrasiSubmenu('surat_menyurat');
                              setAdministrasiSecondSubmenu(null);
                              setSuratKeluarCategory('semua');
                              setSuratMenyuratOpen((prev) => !prev);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                              activeTab === 'administrasi' &&
                              administrasiSubmenu === 'surat_menyurat' &&
                              !administrasiSecondSubmenu
                                ? 'bg-sky-400 text-slate-950 font-semibold'
                                : activeTab === 'administrasi' && administrasiSubmenu === 'surat_menyurat'
                                ? 'bg-white/10 text-sky-200'
                                : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                  activeTab === 'administrasi' &&
                                  administrasiSubmenu === 'surat_menyurat' &&
                                  !administrasiSecondSubmenu
                                    ? 'bg-slate-950/15 text-slate-950'
                                    : 'bg-sky-500/20 text-sky-300'
                                }`}
                              >
                                <Mail className="w-3 h-3" />
                              </span>
                              <span className="truncate">Surat Menyurat</span>
                            </span>
                            {suratMenyuratOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-sky-300" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#8BB7A7]" />
                            )}
                          </button>

                          {suratMenyuratOpen && (
                            <div className="ml-3 pl-2.5 border-l border-[#1C5E4A] space-y-1">
                              {/* Submenu Kedua: Surat Keluar */}
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('administrasi');
                                  setAdministrasiSubmenu('surat_menyurat');
                                  setAdministrasiSecondSubmenu('surat_keluar');
                                  setSuratKeluarCategory('semua');
                                  setSuratKeluarOpen((prev) => !prev);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer text-left ${
                                  activeTab === 'administrasi' &&
                                  administrasiSecondSubmenu === 'surat_keluar' &&
                                  suratKeluarCategory === 'semua'
                                    ? 'bg-amber-400 text-slate-950 font-semibold'
                                    : activeTab === 'administrasi' &&
                                      administrasiSecondSubmenu === 'surat_keluar'
                                    ? 'bg-white/10 text-amber-200'
                                    : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2]'
                                }`}
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                                      activeTab === 'administrasi' &&
                                      administrasiSecondSubmenu === 'surat_keluar' &&
                                      suratKeluarCategory === 'semua'
                                        ? 'bg-slate-950/15 text-slate-950'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    <Send className="w-2.5 h-2.5" />
                                  </span>
                                  <span className="truncate">Surat Keluar</span>
                                </span>
                                {suratKeluarOpen ? (
                                  <ChevronDown className="w-3 h-3 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3 h-3 shrink-0" />
                                )}
                              </button>

                              {suratKeluarOpen && (
                                <div className="ml-2.5 pl-2 border-l border-[#1C5E4A] flex flex-col gap-0.5">
                                  {SURAT_KELUAR_CATEGORIES.map((cat) => {
                                    const CatIcon = cat.icon;
                                    const catActive =
                                      activeTab === 'administrasi' &&
                                      administrasiSecondSubmenu === 'surat_keluar' &&
                                      suratKeluarCategory === cat.id;
                                    const catColor = SURAT_CATEGORY_SIDEBAR_COLORS[cat.id] || {
                                      iconIdleClass: 'bg-slate-500/20 text-slate-300',
                                      activeClass: 'bg-amber-400 text-slate-950 font-semibold',
                                    };
                                    return (
                                      <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() => {
                                          setActiveTab('administrasi');
                                          setAdministrasiSubmenu('surat_menyurat');
                                          setAdministrasiSecondSubmenu('surat_keluar');
                                          setSuratKeluarCategory(cat.id);
                                          setMobileMenuOpen(false);
                                        }}
                                        className={`w-full flex items-center gap-1.5 text-left px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                                          catActive
                                            ? catColor.activeClass
                                            : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2]'
                                        }`}
                                      >
                                        <span
                                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                                            catActive
                                              ? 'bg-slate-950/15 text-slate-950'
                                              : catColor.iconIdleClass
                                          }`}
                                        >
                                          <CatIcon className="w-2.5 h-2.5" />
                                        </span>
                                        <span className="truncate">{cat.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setKeuanganMenuOpen(false);
                    setAdministrasiMenuOpen(false);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                    active
                      ? 'bg-[#0F533F] text-[#FAF8F2] border-[#2A7860] shadow-xs'
                      : 'text-[#C6DDD4] hover:bg-white/10 hover:text-[#FAF8F2] border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                        active ? item.iconActiveClass : item.iconIdleClass
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-[#165341] bg-[#04231A]/70 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#FAF8F2] truncate">{profile?.displayName}</p>
            <p className="text-xs text-[#A8C6BB] truncate">
              {profile?.role === 'admin' ? 'Administrator Madrasah' : portalLabel} · {profile?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#23614E] bg-[#0A3A2B] text-[#E6F1EC] text-xs font-medium hover:bg-[#104A39] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Akun</span>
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
            <div className="text-xs sm:text-sm text-slate-500 truncate">
              <span className="font-semibold text-[#064E3B]">{portalLabel}</span>
              <span className="mx-1.5 text-slate-400">/</span>
              <span className="text-slate-900 font-medium">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <PWAInstallButton compact />
            {isAdminAccount && (
              <div className="hidden md:inline-flex items-center gap-1 p-1 bg-[#E9E6DC] rounded-lg border border-[#D8D3C6]">
                {(
                  [
                    ['guru', 'Guru'],
                    ['siswa', 'Siswa'],
                    ['orangtua', 'Orang Tua'],
                    ['admin', 'Admin'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleModeChange(mode)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      previewMode === mode
                        ? 'bg-[#064E3B] text-[#FAF8F2]'
                        : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <NotificationBellPopover
              notifications={notifications}
              unreadCount={unreadCount}
              onOpenAll={() => setActiveTab('notifikasi')}
            />
          </div>
        </header>

        {/* Mobile Role Switcher for Admin */}
        {isAdminAccount && (
          <div className="md:hidden px-4 py-2.5 bg-[#FAF9F5] border-b border-[#DDD9CE] flex items-center justify-between gap-2 overflow-x-auto">
            <span className="text-xs font-medium text-slate-600 whitespace-nowrap">Mode Portal:</span>
            <div className="inline-flex items-center gap-1 p-1 bg-[#E9E6DC] rounded-lg border border-[#D8D3C6]">
              {(
                [
                  ['guru', 'Guru'],
                  ['siswa', 'Siswa'],
                  ['orangtua', 'Orang Tua'],
                  ['admin', 'Admin'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleModeChange(mode)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    previewMode === mode
                      ? 'bg-[#064E3B] text-[#FAF8F2]'
                      : 'text-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1200px] w-full mx-auto">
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
            <>
              {activeTab === 'overview' &&
                (effectiveRole === 'siswa' || effectiveRole === 'orangtua') && (
                  <StudentParentPortalView
                    mode={effectiveRole}
                    students={students}
                    attendance={attendance}
                    announcements={announcements}
                  />
                )}

              {activeTab === 'overview' && canTeach && (
                <TeacherOverview
                  madrasahIdentity={madrasahIdentity}
                  classesCount={classes.length}
                  studentsCount={students.length}
                  attendanceReportLinksCount={attendanceReportLinks.length}
                  announcements={announcements}
                  isAdmin={isAdminAccount}
                  seeding={seeding}
                  onSeed={handleQuickSeed}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'identitas' && (
                <IdentitasMadrasahView
                  identity={madrasahIdentity}
                  canEdit={isAdminAccount}
                />
              )}

              {activeTab === 'guru' && isAdminAccount && (
                <TeacherDirectoryView
                  teachers={teachers}
                  classes={classes}
                  students={students}
                  allUsers={allUsers}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  activeSubmenu={guruSubmenu}
                  onChangeSubmenu={setGuruSubmenu}
                />
              )}

              {activeTab === 'data_siswa' && canTeach && (
                <StudentManagementView
                  students={students}
                  classes={classes}
                  mutations={studentMutations}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  isAdmin={isAdminAccount}
                  activeSubmenu={siswaSubmenu}
                  onChangeSubmenu={setSiswaSubmenu}
                />
              )}



              {activeTab === 'keuangan' && canTeach && (
                <FinanceManagementView
                  transactions={financeTransactions}
                  erkamPlans={erkamPlans}
                  physicalProofs={physicalProofs}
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

              {activeTab === 'administrasi' && canTeach && (
                <AdministrationMailView
                  mails={outgoingMails}
                  students={students}
                  madrasahIdentity={madrasahIdentity}
                  activeSubmenu={administrasiSubmenu}
                  onChangeSubmenu={(sub) => {
                    setAdministrasiSubmenu(sub);
                    if (sub === 'surat_menyurat') {
                      setAdministrasiMenuOpen(true);
                      setSuratMenyuratOpen(true);
                    }
                  }}
                  activeSecondSubmenu={administrasiSecondSubmenu}
                  onChangeSecondSubmenu={(sub2) => {
                    setAdministrasiSecondSubmenu(sub2);
                    if (sub2 === 'surat_keluar') {
                      setAdministrasiMenuOpen(true);
                      setSuratMenyuratOpen(true);
                      setSuratKeluarOpen(true);
                    }
                  }}
                  selectedCategory={suratKeluarCategory}
                  onChangeCategory={setSuratKeluarCategory}
                />
              )}

              {activeTab === 'pengumuman' && (
                <AnnouncementsView
                  announcements={announcements}
                  canManage={canTeach}
                  madrasahName={madrasahIdentity?.namaMadrasah}
                  jadwalPelajaranUrl={madrasahIdentity?.jadwalPelajaranUrl}
                  isAdmin={isAdminAccount}
                  hasMadrasahIdentity={Boolean(madrasahIdentity)}
                />
              )}

              {activeTab === 'notifikasi' && (
                <NotificationCenterPage notifications={notifications} />
              )}

              {activeTab === 'backup_restore' && canTeach && (
                <BackupRestoreView madrasahName={madrasahIdentity?.namaMadrasah} />
              )}

              {activeTab === 'admin' && isAdminAccount && (
                <AdminManagementView
                  users={allUsers}
                  invites={roleInvites}
                  students={students}
                  madrasahRegistrations={madrasahRegistrations}
                />
              )}
            </>
          )}
        </main>
      </div>

      <NotificationToast
        notification={latestToast}
        onDismiss={dismissToast}
        onOpenCenter={() => setActiveTab('notifikasi')}
      />
    </div>
  );
}

function TeacherOverview({
  madrasahIdentity,
  classesCount,
  studentsCount,
  attendanceReportLinksCount,
  announcements,
  isAdmin,
  seeding,
  onSeed,
  onNavigate,
}: {
  madrasahIdentity: MadrasahIdentity | null;
  classesCount: number;
  studentsCount: number;
  attendanceReportLinksCount: number;
  announcements: ReturnType<typeof useSchoolData>['announcements'];
  isAdmin: boolean;
  seeding: boolean;
  onSeed: () => void;
  onNavigate: (tab: NavTab) => void;
}) {
  const absensiUrl = (madrasahIdentity?.absensiReportUrl || '').trim();
  const hasAnyAttendanceLink = attendanceReportLinksCount > 0 || Boolean(absensiUrl);

  return (
    <div className="space-y-6">
      {/* Executive Madrasah Overview Banner */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          <MadrasahLogo
            logoUrl={madrasahIdentity?.logoUrl}
            alt={madrasahIdentity?.namaMadrasah || 'Logo Madrasah'}
            className="w-12 h-12 shrink-0 mt-0.5"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#F3D88B]">
              {madrasahIdentity
                ? `${madrasahIdentity.namaYayasan} · Akreditasi ${madrasahIdentity.statusAkreditasi}`
                : 'Portal Akademik Madrasah Ibtidaiyah (MI)'}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
              {madrasahIdentity ? madrasahIdentity.namaMadrasah : 'Ringkasan Akademik Madrasah (MI)'}
            </h1>
            <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1">
              {madrasahIdentity
                ? `NSM ${madrasahIdentity.nsm} · NPSN ${madrasahIdentity.npsn} · Kepala Madrasah: ${madrasahIdentity.namaKepalaMadrasah}`
                : 'Pantau perkembangan data siswa kelas I–VI, pratinjau laporan absensi, dan pengumuman aktif secara terpadu.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('data_siswa')}
            className="px-4 py-2 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] transition-colors whitespace-nowrap cursor-pointer"
          >
            Data Siswa
          </button>
          <button
            type="button"
            onClick={() => onNavigate('keuangan')}
            className="px-4 py-2 rounded-lg border border-[#2C6B57] bg-[#0B3A2C] text-[#FAF8F2] text-sm font-medium hover:bg-[#104A39] transition-colors whitespace-nowrap cursor-pointer"
          >
            Keuangan Madrasah
          </button>
        </div>
      </div>

      {/* Institutional Identity Strip / Setup Prompt */}
      {madrasahIdentity ? (
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600 truncate">
            Berdiri Tahun <span className="font-mono font-semibold text-slate-900 tabular-nums">{madrasahIdentity.tahunBerdiri}</span> · {madrasahIdentity.alamat}
          </p>
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('identitas')}
              className="text-xs font-semibold text-[#064E3B] hover:text-emerald-950 whitespace-nowrap cursor-pointer"
            >
              {isAdmin ? 'Kelola Identitas Madrasah' : 'Lihat Profil Madrasah'}
            </button>
          </div>
        </div>
      ) : (
        isAdmin && (
          <div className="bg-[#FCFBF8] border border-amber-300/70 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Identitas Madrasah Belum Dilengkapi
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Lengkapi Nama Yayasan, Nama Madrasah, NSM, NPSN, Akreditasi, Tahun Berdiri, Kepala Madrasah, Alamat, dan Logo Drive.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('identitas')}
              className="px-3.5 py-2 rounded-lg border border-amber-700/30 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Isi Identitas Madrasah
            </button>
          </div>
        )
      )}

      {/* Empty State Onboarding Banner */}
      {classesCount === 0 && studentsCount === 0 && isAdmin && (
        <div className="bg-[#FCFBF8] border border-emerald-800/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Mulai Cepat dengan Data Contoh Madrasah Ibtidaiyah (MI)
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Basis data masih kosong. Muat contoh kelas IV A &amp; V B, 5 siswa MI, serta pengumuman kegiatan madrasah.
            </p>
          </div>
          <button
            type="button"
            onClick={onSeed}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-medium hover:bg-[#04392B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Database className="w-4 h-4" />
            <span>{seeding ? 'Memuat Data...' : 'Muat Data Contoh MI'}</span>
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-emerald-900 via-emerald-950 to-[#04231A] border border-emerald-700/50 rounded-2xl p-5 text-white shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-full blur-xl pointer-events-none"></div>
          <p className="text-xs font-semibold text-emerald-200 uppercase tracking-wider">Total Siswa</p>
          <p className="font-mono text-2xl sm:text-3xl font-extrabold text-[#F3D88B] tabular-nums mt-2">
            {studentsCount} <span className="text-sm font-sans font-medium text-emerald-100">Siswa</span>
          </p>
          <p className="text-xs text-emerald-300/80 mt-1">Peserta didik terdaftar</p>
        </div>

        <div className="bg-gradient-to-br from-teal-800 via-teal-950 to-[#042018] border border-teal-600/50 rounded-2xl p-5 text-white shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-teal-500/10 rounded-full blur-xl pointer-events-none"></div>
          <p className="text-xs font-semibold text-teal-200 uppercase tracking-wider">Rombongan Belajar</p>
          <p className="font-mono text-2xl sm:text-3xl font-extrabold text-teal-300 tabular-nums mt-2">
            {classesCount} <span className="text-sm font-sans font-medium text-teal-100">Kelas</span>
          </p>
          <p className="text-xs text-teal-300/80 mt-1">Kelas I sampai Kelas VI</p>
        </div>

        <div className="bg-gradient-to-br from-cyan-800 via-cyan-950 to-[#041E28] border border-cyan-600/50 rounded-2xl p-5 text-white shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-cyan-500/10 rounded-full blur-xl pointer-events-none"></div>
          <p className="text-xs font-semibold text-cyan-200 uppercase tracking-wider">Laporan Absensi</p>
          <p className="font-display text-xl sm:text-2xl font-extrabold text-cyan-300 mt-2 truncate">
            {attendanceReportLinksCount > 0
              ? `${attendanceReportLinksCount} Rombel`
              : absensiUrl
              ? 'Terhubung'
              : 'Belum Diatur'}
          </p>
          <p className="text-xs text-cyan-300/80 mt-1 truncate">
            {attendanceReportLinksCount > 0
              ? 'Link per kelas & rombel'
              : 'Link laporan eksternal'}
          </p>
        </div>

        <div className="bg-gradient-to-br from-indigo-900 via-blue-950 to-[#091528] border border-indigo-700/50 rounded-2xl p-5 text-white shadow-md relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/10 rounded-full blur-xl pointer-events-none"></div>
          <p className="text-xs font-semibold text-indigo-200 uppercase tracking-wider">Pengumuman Aktif</p>
          <p className="font-mono text-2xl sm:text-3xl font-extrabold text-indigo-300 tabular-nums mt-2">
            {announcements.length}
          </p>
          <p className="text-xs text-indigo-300/80 mt-1">Agenda &amp; info kegiatan</p>
        </div>
      </div>

      {/* Keuangan & ERKAM Summary Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-12 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Keuangan &amp; ERKAM Madrasah</h2>
            <button
              type="button"
              onClick={() => onNavigate('keuangan')}
              className="text-xs font-semibold text-[#064E3B] hover:text-emerald-950 cursor-pointer"
            >
              Kelola Keuangan
            </button>
          </div>
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold">
                <Wallet className="w-3.5 h-3.5" />
                <span>Pengelolaan Dana BOS &amp; Bukti Fisik</span>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                Kelola perencanaan anggaran ERKAM, pencatatan BOS Madrasah, cetak kwitansi, serta bukti fisik daftar penerima honor secara transparan dan terstruktur.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('keuangan')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors cursor-pointer"
              >
                <Wallet className="w-4 h-4 text-lime-300" />
                <span>Buka Menu Keuangan Madrasah</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
