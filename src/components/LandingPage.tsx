import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  Compass,
  ExternalLink,
  Eye,
  EyeOff,
  GraduationCap,
  Image as ImageIcon,
  KeyRound,
  Landmark,
  Loader2,
  LogIn,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  Phone,
  Search,
  ShieldCheck,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  useMadrasahIdentity,
  usePublicAnnouncements,
  usePublicSpmbRegistrants,
} from '../hooks/useSchoolData';
import {
  normalizeWhatsAppUrl,
  resolveMadrasahLogoCandidates,
  sanitizeExternalHttpUrl,
} from '../lib/validation';
import { AnnouncementsView } from './AnnouncementsView';
import { MadrasahLogo } from './MadrasahEmblem';
import { InteractiveKineticText } from './MotionPrimitives';
import { PWAInstallButton } from './PWAInstallButton';

type PublicModalType =
  | 'login'
  | 'profil'
  | 'pengumuman'
  | 'agenda'
  | 'galeri'
  | 'spmb'
  | 'kontak'
  | null;

const DEFAULT_HERO_PHOTO =
  'https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=1200&q=80';

const DEFAULT_GALLERY_PHOTOS = [
  'https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1577896851231-70ef18881754?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1427504494785-3a9ca7044f45?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1546410531-bb4caa6b424d?auto=format&fit=crop&w=800&q=80',
];

function SquareGalleryItem({ rawUrl, alt, index = 0 }: { rawUrl: string; alt: string; index?: number }) {
  const isFolder = /drive\.google\.com\/drive\/folders\//i.test(rawUrl);
  const imageCandidates = useMemo(() => {
    if (isFolder) return [];
    return resolveMadrasahLogoCandidates(rawUrl);
  }, [rawUrl, isFolder]);

  const [candidateIdx, setCandidateIdx] = useState(0);
  const [useFallbackPhoto, setUseFallbackPhoto] = useState(isFolder);

  useEffect(() => {
    setCandidateIdx(0);
    setUseFallbackPhoto(isFolder);
  }, [rawUrl, isFolder]);

  const fallbackPhoto = DEFAULT_GALLERY_PHOTOS[index % DEFAULT_GALLERY_PHOTOS.length];
  const activeSrc =
    useFallbackPhoto || candidateIdx >= imageCandidates.length
      ? fallbackPhoto
      : imageCandidates[candidateIdx];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: Math.min(index * 0.04, 0.24), ease: [0.16, 1, 0.3, 1] }}
      className="group aspect-square w-full rounded-xl overflow-hidden border border-[#DDD9CE] bg-slate-100 shadow-xs hover-zoom-card"
    >
      <img
        src={activeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          if (!useFallbackPhoto && candidateIdx + 1 < imageCandidates.length) {
            setCandidateIdx((prev) => prev + 1);
          } else {
            setUseFallbackPhoto(true);
          }
        }}
        className="w-full h-full object-cover hover-zoom-media"
      />
    </motion.div>
  );
}

export function LandingPage() {
  const { signInWithGoogle, signInWithNisn, signInWithNik, authError, clearAuthError } = useAuth();
  const { madrasahIdentity } = useMadrasahIdentity();
  const { announcements, announcementsLoading } = usePublicAnnouncements();
  const { publicSpmbRegistrants, publicSpmbLoading } = usePublicSpmbRegistrants();

  const [signingIn, setSigningIn] = useState(false);
  const [loginTab, setLoginTab] = useState<'siswa' | 'guru_nik' | 'google'>('siswa');
  const [nisnInput, setNisnInput] = useState('');
  const [nikInput, setNikInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [activeModal, setActiveModal] = useState<PublicModalType>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [socialNotice, setSocialNotice] = useState<string | null>(null);
  const [spmbSearch, setSpmbSearch] = useState('');

  const filteredPublicSpmb = useMemo(() => {
    const q = spmbSearch.trim().toLowerCase();
    if (!q) return publicSpmbRegistrants;
    return publicSpmbRegistrants.filter(
      (item) =>
        item.fullName.toLowerCase().includes(q) ||
        item.birthPlace.toLowerCase().includes(q) ||
        item.fatherName.toLowerCase().includes(q) ||
        item.motherName.toLowerCase().includes(q) ||
        item.address.toLowerCase().includes(q) ||
        (item.previousSchool || '').toLowerCase().includes(q)
    );
  }, [publicSpmbRegistrants, spmbSearch]);

  const handleOpenLoginModal = (tab: 'siswa' | 'guru_nik' | 'google' = 'siswa') => {
    clearAuthError();
    setLoginTab(tab);
    setActiveModal('login');
  };

  const handleGoogleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleNisnLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    try {
      const ok = await signInWithNisn(nisnInput, passwordInput);
      if (ok) {
        setActiveModal(null);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleNikLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    try {
      const ok = await signInWithNik(nikInput, passwordInput);
      if (ok) {
        setActiveModal(null);
      }
    } finally {
      setSigningIn(false);
    }
  };

  // Drive-aware hero photo resolution with fallback
  const heroCandidates = useMemo(
    () => resolveMadrasahLogoCandidates(madrasahIdentity?.heroPhotoUrl),
    [madrasahIdentity?.heroPhotoUrl]
  );
  const [heroCandidateIdx, setHeroCandidateIdx] = useState(0);

  useEffect(() => {
    setHeroCandidateIdx(0);
  }, [madrasahIdentity?.heroPhotoUrl]);

  const activeHeroSrc = heroCandidates[heroCandidateIdx] || DEFAULT_HERO_PHOTO;

  const handleSelectMenu = (target: 'beranda' | Exclude<PublicModalType, null>) => {
    setMobileMenuOpen(false);
    setSocialNotice(null);
    if (target === 'beranda') {
      setActiveModal(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveModal(target);
  };

  const madrasahName = madrasahIdentity?.namaMadrasah || 'MI Nurul Islam Gedangmas';
  const yayasanName = madrasahIdentity?.namaYayasan || "Lembaga Pendidikan Ma'arif NU";
  const alamat =
    madrasahIdentity?.alamat || 'Jl. Raya Gedangmas Tengah, RT.013/ RW.004 Desa Gedangmas';
  const kontakPhone = madrasahIdentity?.kontakPhone || '0857 1234 5678';
  const kontakEmail = madrasahIdentity?.kontakEmail || 'mi.nurulislam@gmail.com';
  const headmaster = madrasahIdentity?.namaKepalaMadrasah || 'H. Ahmad Fauzi, S.Pd.I., M.Pd.';
  const heroBadge = madrasahIdentity?.heroBadge?.trim() || 'Selamat Datang di Portal Madrasah';
  const heroTitle = madrasahIdentity?.heroTitle?.trim() || 'Pusat Informasi dan Layanan';
  const heroSlogan =
    madrasahIdentity?.heroSlogan?.trim() || 'Berilmu, Berakhlak Mulia, dan Berprestasi';
  const heroDescription =
    madrasahIdentity?.heroDescription?.trim() ||
    "Membangun generasi berilmu, berakhlak mulia, dan berprestasi melalui pendidikan berkualitas berlandaskan Islam ahlussunnah wal jama'ah.";
  const heroPhotoCaption =
    madrasahIdentity?.heroPhotoCaption?.trim() || 'Madrasah Ibtidaiyah Unggulan';
  const telHref = `tel:${kontakPhone.replace(/[^0-9+]/g, '')}`;

  const youtubeUrl = sanitizeExternalHttpUrl(madrasahIdentity?.youtubeUrl);
  const instagramUrl = sanitizeExternalHttpUrl(madrasahIdentity?.instagramUrl);
  const whatsappHref =
    sanitizeExternalHttpUrl(madrasahIdentity?.whatsappUrl) || normalizeWhatsAppUrl(kontakPhone);
  const spmbHref = sanitizeExternalHttpUrl(madrasahIdentity?.spmbUrl);
  const googleMapsHref = sanitizeExternalHttpUrl(madrasahIdentity?.googleMapsUrl);

  const scheduledAnnouncements = useMemo(
    () => announcements.filter((a) => Boolean(a.eventDate)),
    [announcements]
  );

  const galleryUrls = useMemo(() => {
    const raw = madrasahIdentity?.galeriDriveUrl || '';
    const parts = raw
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (parts.length > 0) return parts;
    return DEFAULT_GALLERY_PHOTOS;
  }, [madrasahIdentity?.galeriDriveUrl]);

  return (
    <div className="min-h-screen bg-[#F1F0EA] text-slate-900 flex flex-col font-sans">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#FAF9F5]/95 backdrop-blur-md border-b border-[#DDD9CE] shadow-xs">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => handleSelectMenu('beranda')}
            className="group inline-flex items-center gap-3 font-display text-base sm:text-lg font-bold tracking-tight text-[#062C21] min-w-0 text-left cursor-pointer click-scale"
          >
            <MadrasahLogo
              logoUrl={madrasahIdentity?.logoUrl}
              alt={madrasahName}
              className="w-10 h-10 shrink-0 transition-transform duration-200 group-hover:scale-125"
            />
            <div className="min-w-0">
              <span className="block truncate leading-tight text-slate-900">
                {madrasahName}
              </span>
              <span className="block text-[11px] font-medium text-emerald-800 truncate">
                {yayasanName}
              </span>
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-4 text-sm font-semibold text-slate-700">
            <button
              type="button"
              data-active={activeModal === null}
              onClick={() => handleSelectMenu('beranda')}
              className={`nav-link-motion flex items-center gap-1.5 cursor-pointer ${
                activeModal === null ? 'text-emerald-800' : 'hover:text-emerald-800'
              }`}
            >
              <Landmark className="w-4 h-4" />
              <span>Beranda</span>
            </button>
            <button
              type="button"
              data-active={activeModal === 'profil'}
              onClick={() => handleSelectMenu('profil')}
              className={`nav-link-motion flex items-center gap-1.5 cursor-pointer ${
                activeModal === 'profil' ? 'text-emerald-800' : 'hover:text-emerald-800'
              }`}
            >
              <Building2 className="w-4 h-4" />
              <span>Profil</span>
            </button>
            <button
              type="button"
              data-active={activeModal === 'pengumuman'}
              onClick={() => handleSelectMenu('pengumuman')}
              className={`nav-link-motion flex items-center gap-1.5 cursor-pointer ${
                activeModal === 'pengumuman' ? 'text-emerald-800' : 'hover:text-emerald-800'
              }`}
            >
              <Megaphone className="w-4 h-4" />
              <span>Informasi</span>
            </button>
            <button
              type="button"
              data-active={activeModal === 'agenda'}
              onClick={() => handleSelectMenu('agenda')}
              className={`nav-link-motion flex items-center gap-1.5 cursor-pointer ${
                activeModal === 'agenda' ? 'text-emerald-800' : 'hover:text-emerald-800'
              }`}
            >
              <Calendar className="w-4 h-4" />
              <span>Agenda</span>
            </button>
            <button
              type="button"
              data-active={activeModal === 'galeri'}
              onClick={() => handleSelectMenu('galeri')}
              className={`nav-link-motion flex items-center gap-1.5 cursor-pointer ${
                activeModal === 'galeri' ? 'text-emerald-800' : 'hover:text-emerald-800'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>Galeri</span>
            </button>
            <button
              type="button"
              data-active={activeModal === 'spmb'}
              onClick={() => handleSelectMenu('spmb')}
              className={`spmb-nav-spotlight inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeModal === 'spmb'
                  ? 'bg-[#04392B] border-[#F3D88B] text-[#F3D88B] shadow-sm'
                  : 'bg-[#062C21] border-[#D4A74A]/70 text-[#F3D88B] hover:bg-[#064E3B] shadow-xs'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>SPMB</span>
            </button>
            <button
              type="button"
              data-active={activeModal === 'kontak'}
              onClick={() => handleSelectMenu('kontak')}
              className={`nav-link-motion flex items-center gap-1.5 cursor-pointer ${
                activeModal === 'kontak' ? 'text-emerald-800' : 'hover:text-emerald-800'
              }`}
            >
              <MapPin className="w-4 h-4" />
              <span>Kontak</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <motion.button
              type="button"
              whileHover={{ scale: 1.1, y: -2 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => handleOpenLoginModal('siswa')}
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap shadow-sm cursor-pointer"
            >
              <LogIn className="w-4 h-4 text-[#F3D88B]" />
              <span>Masuk Portal</span>
            </motion.button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-700 hover:bg-[#EFECE2] transition-colors cursor-pointer click-scale"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Dropdown */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="lg:hidden overflow-hidden border-t border-[#EAE6DB] bg-[#FAF9F5]"
            >
              <div className="px-4 py-3 grid grid-cols-2 gap-2 text-xs font-semibold text-slate-700">
                <button
                  type="button"
                  onClick={() => handleSelectMenu('beranda')}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-[#E5E1D6] hover:border-emerald-700 text-left cursor-pointer click-scale"
                >
                  <Landmark className="w-4 h-4 text-[#064E3B]" />
                  <span>Beranda</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('profil')}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-[#E5E1D6] hover:border-emerald-700 text-left cursor-pointer click-scale"
                >
                  <Building2 className="w-4 h-4 text-[#064E3B]" />
                  <span>Profil Madrasah</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('pengumuman')}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-[#E5E1D6] hover:border-emerald-700 text-left cursor-pointer click-scale"
                >
                  <Megaphone className="w-4 h-4 text-[#064E3B]" />
                  <span>Pengumuman</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('agenda')}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-[#E5E1D6] hover:border-emerald-700 text-left cursor-pointer click-scale"
                >
                  <Calendar className="w-4 h-4 text-[#064E3B]" />
                  <span>Agenda Madrasah</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('galeri')}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-[#E5E1D6] hover:border-emerald-700 text-left cursor-pointer click-scale"
                >
                  <Compass className="w-4 h-4 text-[#064E3B]" />
                  <span>Galeri &amp; Foto</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('kontak')}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white border border-[#E5E1D6] hover:border-emerald-700 text-left cursor-pointer click-scale"
                >
                  <MapPin className="w-4 h-4 text-[#064E3B]" />
                  <span>Kontak Madrasah</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('spmb')}
                  className="spmb-nav-spotlight col-span-2 flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl bg-gradient-to-r from-[#062C21] to-[#064E3B] border border-[#D4A74A]/70 text-[#FAF8F2] text-left cursor-pointer shadow-sm"
                >
                  <span className="flex items-center gap-2 font-bold text-[#F3D88B]">
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>SPMB · Pendaftaran Murid Baru</span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#F3D88B] shrink-0" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] relative overflow-hidden">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-7 space-y-5"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.24, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#D4A74A]/20 border border-[#D4A74A]/40 text-[#F3D88B] text-xs font-semibold tracking-wide"
                >
                  <span>{heroBadge}</span>
                </motion.div>
                <h1
                  className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#FAF8F2] leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  <InteractiveKineticText text={heroTitle} delayOffset={0.05} />{' '}
                  <br className="hidden sm:inline" />
                  <InteractiveKineticText
                    text={madrasahName}
                    delayOffset={0.14}
                    wordClassName="text-[#F3D88B] hover:text-[#FFF5D6] transition-colors"
                  />
                </h1>

                {/* Prominent Slogan Spotlight with Interactive Text & Hover Zoom */}
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="border border-[#D4A74A]/35 hover:border-[#D4A74A]/65 bg-[#04231A]/75 px-5 sm:px-6 py-4 rounded-2xl shadow-md hover-zoom-card"
                >
                  <p
                    className="font-display text-2xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight leading-snug py-0.5"
                    style={{ textWrap: 'balance' }}
                  >
                    <InteractiveKineticText
                      text={`“${heroSlogan}”`}
                      delayOffset={0.22}
                      wordClassName="interactive-text-shimmer bg-gradient-to-r from-[#FFF5D6] via-[#F3D88B] to-[#D4A74A] bg-clip-text text-transparent drop-shadow-[0_2px_10px_rgba(212,167,74,0.35)]"
                    />
                  </p>
                </motion.div>

                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.3, delay: 0.24 }}
                  className="text-sm sm:text-base text-[#D3E3DC] leading-relaxed max-w-xl whitespace-pre-line"
                >
                  {heroDescription}
                </motion.p>

                {/* Primary Focal Highlight: Animated, Pulsing & Zooming SPMB Spotlight */}
                <div className="pt-2 space-y-3.5">
                  <div className="relative inline-block w-full sm:w-auto max-w-full">
                    <span
                      aria-hidden="true"
                      className="spmb-pulse-ring pointer-events-none absolute -inset-1 rounded-2xl border-2 border-[#F3D88B]/75"
                    />
                    <span
                      aria-hidden="true"
                      className="spmb-pulse-ring-delayed pointer-events-none absolute -inset-1 rounded-2xl border-2 border-[#D4A74A]/65"
                    />
                    <button
                      type="button"
                      onClick={() => handleSelectMenu('spmb')}
                      className="spmb-spotlight-card group relative overflow-hidden w-full sm:w-auto min-w-[290px] inline-flex items-center justify-between gap-4 px-5 py-3.5 rounded-2xl bg-gradient-to-r from-[#F3D88B] via-[#FCE6A6] to-[#DFAC46] text-[#062C21] border border-[#FFF5D6]/80 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFF5D6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#062C21]"
                    >
                      <span
                        aria-hidden="true"
                        className="spmb-gold-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/60 to-transparent"
                      />
                      <span className="relative z-10 flex items-center gap-3.5 min-w-0">
                        <span className="w-11 h-11 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center shrink-0 shadow-sm transition-transform duration-200 group-hover:scale-110">
                          <UserPlus className="w-5 h-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11px] font-bold tracking-wide text-[#064E3B] whitespace-nowrap truncate">
                            SPMB 2026/2027 · Penerimaan Murid Baru
                          </span>
                          <span className="block font-display text-base sm:text-lg font-extrabold text-[#062C21] leading-snug whitespace-nowrap truncate">
                            Menu Utama SPMB Madrasah
                          </span>
                          <span className="block text-xs font-semibold text-[#0B3A2C]/90 tabular-nums whitespace-nowrap truncate">
                            {publicSpmbRegistrants.length > 0
                              ? `${publicSpmbRegistrants.length} Calon Siswa Terdaftar · Buka Laporan & Info`
                              : 'Lihat Info Pendaftaran & Laporan Pendaftar'}
                          </span>
                        </span>
                      </span>
                      <motion.span
                        aria-hidden="true"
                        animate={{ x: [0, 5, 0] }}
                        transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                        className="relative z-10 w-9 h-9 rounded-xl bg-[#062C21]/10 text-[#062C21] flex items-center justify-center shrink-0 group-hover:bg-[#062C21] group-hover:text-[#F3D88B] transition-colors"
                      >
                        <ArrowRight className="w-4 h-4" />
                      </motion.span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.05, y: -1 }}
                      whileTap={{ scale: 0.94 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      onClick={() => handleSelectMenu('pengumuman')}
                      className="group inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#2C6B57] bg-[#0B3A2C]/85 text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#104A39] hover:border-[#D4A74A]/50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Megaphone className="w-4 h-4 text-[#F3D88B] transition-transform duration-200 group-hover:-rotate-12 group-hover:scale-110" />
                      <span>Lihat Pengumuman</span>
                    </motion.button>
                  </div>
                </div>

                {authError && (
                  <div className="p-3.5 rounded-lg bg-red-950/80 border border-red-400/40 text-sm text-red-100 flex items-center justify-between gap-3">
                    <span>{authError}</span>
                    <button
                      type="button"
                      onClick={clearAuthError}
                      className="text-red-300 hover:text-white font-bold text-xs px-2.5 py-1 rounded bg-red-900/60 hover:bg-red-800 transition-colors whitespace-nowrap cursor-pointer click-scale"
                    >
                      Tutup
                    </button>
                  </div>
                )}
              </motion.div>

              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.34, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-5"
              >
                <div className="group hover-zoom-card relative rounded-2xl overflow-hidden shadow-2xl border-4 border-[#144D3C] hover:border-[#D4A74A]/50 bg-[#04231A] aspect-[4/3] transition-colors duration-200">
                  <img
                    src={activeHeroSrc}
                    alt={madrasahName}
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (heroCandidateIdx < heroCandidates.length) {
                        setHeroCandidateIdx((prev) => prev + 1);
                      }
                    }}
                    className="w-full h-full object-cover hover-zoom-media"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#062C21]/85 via-transparent to-transparent flex items-end p-6">
                    <div className="text-white transition-transform duration-300 group-hover:-translate-y-1">
                      <p className="text-xs font-semibold text-[#F3D88B]">{heroPhotoCaption}</p>
                      <p className="font-display text-lg font-bold mt-0.5">{madrasahName}</p>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>
      </main>

      {/* Interactive Modal: Login Portal (Siswa NISN & Guru/Admin Google) */}
      <AnimatePresence>
      {activeModal === 'login' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] px-6 py-5 flex items-start justify-between gap-4 border-b border-[#144D3C]">
              <div className="flex items-center gap-3 min-w-0">
                <MadrasahLogo
                  logoUrl={madrasahIdentity?.logoUrl}
                  alt={madrasahName}
                  className="w-10 h-10 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F3D88B]">Masuk Portal Madrasah</p>
                  <h2 className="font-display text-lg font-bold text-white truncate">
                    {madrasahName}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0 click-scale"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Role Auth Switcher with sliding Motion pill */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => {
                    clearAuthError();
                    setLoginTab('siswa');
                  }}
                  className={`relative flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                    loginTab === 'siswa' ? 'text-white' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {loginTab === 'siswa' && (
                    <motion.span
                      layoutId="landingLoginTabPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-[#064E3B] shadow-xs"
                    />
                  )}
                  <GraduationCap className="w-3.5 h-3.5 shrink-0 relative z-10" />
                  <span className="truncate relative z-10">Siswa (NISN)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearAuthError();
                    setLoginTab('guru_nik');
                  }}
                  className={`relative flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                    loginTab === 'guru_nik' ? 'text-white' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {loginTab === 'guru_nik' && (
                    <motion.span
                      layoutId="landingLoginTabPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-[#064E3B] shadow-xs"
                    />
                  )}
                  <UserCheck className="w-3.5 h-3.5 shrink-0 relative z-10" />
                  <span className="truncate relative z-10">Guru (NIK)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearAuthError();
                    setLoginTab('google');
                  }}
                  className={`relative flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                    loginTab === 'google' ? 'text-white' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {loginTab === 'google' && (
                    <motion.span
                      layoutId="landingLoginTabPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-[#064E3B] shadow-xs"
                    />
                  )}
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 relative z-10" />
                  <span className="truncate relative z-10">Admin / Google</span>
                </button>
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                  {authError}
                </div>
              )}

              {loginTab === 'siswa' ? (
                <form onSubmit={handleNisnLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Username (NISN Siswa)
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={nisnInput}
                      onChange={(e) => setNisnInput(e.target.value)}
                      placeholder="Masukkan NISN Anda (contoh: 3154129001)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4CFC2] bg-white font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Masukkan password"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        aria-label="Tampilkan atau sembunyikan password"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-sm font-bold hover:bg-[#04392B] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#F3D88B]" />
                    ) : (
                      <KeyRound className="w-4 h-4 text-[#F3D88B]" />
                    )}
                    <span>{signingIn ? 'Memeriksa Akun...' : 'Masuk sebagai Siswa'}</span>
                  </button>

                  <p className="text-[11px] text-slate-600 text-center leading-relaxed">
                    Belum tahu password? Hubungi Admin Madrasah atau Wali Kelas untuk mendapatkan Kartu Login NISN Anda.
                  </p>
                </form>
              ) : loginTab === 'guru_nik' ? (
                <form onSubmit={handleNikLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Username (NIK Guru / Pegawai)
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={nikInput}
                      onChange={(e) => setNikInput(e.target.value)}
                      placeholder="Masukkan NIK Anda (contoh: 3508123456780001)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#D4CFC2] bg-white font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Masukkan password"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        aria-label="Tampilkan atau sembunyikan password"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-sm font-bold hover:bg-[#04392B] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#F3D88B]" />
                    ) : (
                      <KeyRound className="w-4 h-4 text-[#F3D88B]" />
                    )}
                    <span>{signingIn ? 'Memeriksa Akun...' : 'Masuk sebagai Guru'}</span>
                  </button>

                  <p className="text-[11px] text-slate-600 text-center leading-relaxed">
                    Akun NIK Guru dibuat oleh Admin Madrasah pada menu Data Guru → Akun Guru (NIK). Guru hanya mengakses kelas yang diampu.
                  </p>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="bg-white border border-[#E5E1D6] rounded-xl p-4 text-xs text-slate-700 leading-relaxed">
                    Khusus <span className="font-semibold text-slate-900">Administrator Madrasah, Guru (Undangan Google), dan Orang Tua / Wali Murid</span> yang terdaftar menggunakan akun Google resmi.
                  </div>

                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleGoogleLogin()}
                    className="w-full inline-flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-sm font-bold hover:bg-[#04392B] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#F3D88B]" />
                    ) : (
                      <LogIn className="w-4 h-4 text-[#F3D88B]" />
                    )}
                    <span>{signingIn ? 'Membuka Google...' : 'Masuk dengan Akun Google'}</span>
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Interactive Modal: Profil Madrasah (Identitas Madrasah) */}
      <AnimatePresence>
      {activeModal === 'profil' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] px-6 py-5 flex items-start justify-between gap-4 border-b border-[#144D3C]">
              <div className="flex items-start gap-4 min-w-0">
                <MadrasahLogo
                  logoUrl={madrasahIdentity?.logoUrl}
                  alt={madrasahName}
                  className="w-14 h-14 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F3D88B]">{yayasanName}</p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-0.5">
                    {madrasahName}
                  </h2>
                  {madrasahIdentity && (
                    <p className="text-xs text-[#C6DDD4] mt-1 font-mono tabular-nums">
                      NSM {madrasahIdentity.nsm} · NPSN {madrasahIdentity.npsn} · Berdiri {madrasahIdentity.tahunBerdiri}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-lg text-[#C6DDD4] hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Nama Yayasan Penyelenggara</p>
                  <p className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#064E3B] shrink-0" />
                    <span>{yayasanName}</span>
                  </p>
                </div>
                <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Kepala Madrasah</p>
                  <p className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#064E3B] shrink-0" />
                    <span>{headmaster}</span>
                  </p>
                </div>
                <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">NSM &amp; NPSN</p>
                  <p className="font-mono text-sm font-bold text-slate-900 tabular-nums mt-1">
                    {madrasahIdentity
                      ? `NSM ${madrasahIdentity.nsm} · NPSN ${madrasahIdentity.npsn}`
                      : 'Belum dilengkapi admin'}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Akreditasi &amp; Tahun Berdiri</p>
                  <p className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#064E3B] shrink-0" />
                    <span>
                      {madrasahIdentity
                        ? `${
                            madrasahIdentity.statusAkreditasi === 'Belum Terakreditasi'
                              ? 'Belum Terakreditasi'
                              : `Akreditasi ${madrasahIdentity.statusAkreditasi}`
                          } · Tahun ${madrasahIdentity.tahunBerdiri}`
                        : 'Akreditasi A'}
                    </span>
                  </p>
                </div>
              </div>

              <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Alamat Resmi Madrasah</p>
                <p className="text-sm text-slate-800 mt-1 flex items-start gap-2 leading-relaxed">
                  <MapPin className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
                  <span>{alamat}</span>
                </p>
              </div>

              {(madrasahIdentity?.programContent || madrasahIdentity?.prestasiContent) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {madrasahIdentity?.programContent && (
                    <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                      <h3 className="text-xs font-bold text-[#064E3B] flex items-center gap-1.5 mb-2">
                        <BookOpen className="w-4 h-4" />
                        <span>Program Pendidikan</span>
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {madrasahIdentity.programContent}
                      </p>
                    </div>
                  )}
                  {madrasahIdentity?.prestasiContent && (
                    <div className="bg-white border border-[#E5E1D6] rounded-xl p-4">
                      <h3 className="text-xs font-bold text-[#064E3B] flex items-center gap-1.5 mb-2">
                        <Trophy className="w-4 h-4" />
                        <span>Prestasi Madrasah</span>
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {madrasahIdentity.prestasiContent}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Interactive Modal: Pengumuman Kegiatan */}
      <AnimatePresence>
      {activeModal === 'pengumuman' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#EAE6DB] mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Pengumuman Kegiatan Madrasah
                  </h3>
                  <p className="text-xs text-slate-600">
                    Informasi resmi kegiatan, ujian, dan pemberitahuan untuk wali murid.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <AnnouncementsView
              announcements={announcements}
              canManage={false}
              madrasahName={madrasahName}
              jadwalPelajaranUrl={madrasahIdentity?.jadwalPelajaranUrl}
              isPublicBoard={true}
              loading={announcementsLoading}
            />
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Interactive Modal: Agenda Madrasah */}
      <AnimatePresence>
      {activeModal === 'agenda' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#EAE6DB] mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">Agenda Madrasah</h3>
                  <p className="text-xs text-slate-600">
                    Jadwal kegiatan dan agenda penting {madrasahName}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {madrasahIdentity?.agendaContent ? (
                <div className="bg-white border border-[#E5E1D6] rounded-xl p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#064E3B] mb-2.5">
                    Agenda Resmi Madrasah
                  </p>
                  <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                    {madrasahIdentity.agendaContent}
                  </p>
                </div>
              ) : null}

              {scheduledAnnouncements.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Agenda Kegiatan Terjadwal
                  </p>
                  {scheduledAnnouncements.map((item) => (
                    <div
                      key={item.id}
                      className="bg-white border border-[#E5E1D6] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <span className="text-[11px] font-semibold text-[#064E3B] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          {item.category}
                        </span>
                        <h4 className="font-display text-sm font-bold text-slate-900 mt-1.5">
                          {item.title}
                        </h4>
                        {item.location && (
                          <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#064E3B]" />
                            <span>{item.location}</span>
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-800 bg-[#F5F3EC] border border-[#DDD9CE] px-3 py-1.5 rounded-lg shrink-0 tabular-nums">
                        {item.eventDate}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {!madrasahIdentity?.agendaContent && scheduledAnnouncements.length === 0 && (
                <div className="bg-white border border-[#E5E1D6] rounded-xl p-8 text-center">
                  <Calendar className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                  <p className="text-sm font-semibold text-slate-900">Agenda Madrasah Belum Diisi</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Administrator dapat mengisi daftar agenda melalui menu Identitas Madrasah atau menerbitkan pengumuman bertanggal kegiatan.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Interactive Modal: Galeri & Dokumentasi */}
      <AnimatePresence>
      {activeModal === 'galeri' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#EAE6DB] mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Galeri &amp; Dokumentasi Kegiatan
                  </h3>
                  <p className="text-xs text-slate-600">
                    Dokumentasi foto kegiatan resmi {madrasahName}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {galleryUrls.length > 0 ? (
              <div
                className={
                  galleryUrls.length === 1
                    ? 'max-w-lg mx-auto'
                    : 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                }
              >
                {galleryUrls.map((url, idx) => (
                  <SquareGalleryItem
                    key={`${url}_${idx}`}
                    rawUrl={url}
                    alt={`Galeri ${madrasahName} ${idx + 1}`}
                    index={idx}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white border border-[#E5E1D6] rounded-xl p-8 text-center">
                <ImageIcon className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                <p className="text-sm font-semibold text-slate-900">
                  Belum Ada Foto Galeri
                </p>
                <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                  Foto dokumentasi kegiatan madrasah akan tampil di sini setelah ditambahkan oleh administrator.
                </p>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Interactive Modal: SPMB */}
      <AnimatePresence>
      {activeModal === 'spmb' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-5xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#EAE6DB] mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    SPMB {madrasahName}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Informasi &amp; Laporan Siswa Terdaftar Seleksi Penerimaan Murid Baru Tahun Ajaran 2026/2027.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-5">
              <div className="bg-white border border-[#E5E1D6] rounded-xl p-5">
                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                  {madrasahIdentity?.spmbContent ||
                    `Pendaftaran Peserta Didik Baru ${madrasahName} terbuka untuk calon siswa kelas I serta siswa pindahan. Silakan hubungi panitia SPMB madrasah melalui WhatsApp atau datang langsung ke kantor madrasah pada jam kerja.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {spmbHref && (
                  <a
                    href={spmbHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs sm:text-sm font-semibold hover:bg-[#04392B] transition-colors"
                  >
                    <ExternalLink className="w-4 h-4 text-[#F3D88B]" />
                    <span>Buka Formulir Pendaftaran SPMB</span>
                  </a>
                )}
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-emerald-700/30 bg-emerald-50 text-[#064E3B] text-xs sm:text-sm font-semibold hover:bg-emerald-100 transition-colors"
                  >
                    <Phone className="w-4 h-4" />
                    <span>Konsultasi SPMB via WhatsApp</span>
                  </a>
                )}
              </div>

              {/* Laporan Siswa yang Sudah Mendaftar (Publik - Tanggal Lahir, NIK & NISN Tersamar) */}
              <div className="bg-white border border-[#E5E1D6] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#EAE6DB] bg-[#F5F3EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="font-display text-base font-bold text-slate-900">
                      Laporan Siswa yang Sudah Mendaftar ({publicSpmbRegistrants.length})
                    </h4>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Demi keamanan data pribadi, kolom Tanggal Lahir, NIK, dan NISN hanya menampilkan 3 angka awal diikuti tanda bintang (*).
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64 shrink-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={spmbSearch}
                      onChange={(e) => setSpmbSearch(e.target.value)}
                      placeholder="Cari nama siswa / asal TK / orang tua..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                    />
                  </div>
                </div>

                {publicSpmbLoading ? (
                  <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#064E3B]" />
                    <span>Memuat daftar pendaftar SPMB...</span>
                  </div>
                ) : filteredPublicSpmb.length === 0 ? (
                  <div className="p-8 text-center">
                    <Users className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-800">
                      {publicSpmbRegistrants.length === 0
                        ? 'Belum ada data calon siswa pendaftar SPMB yang dipublikasikan.'
                        : 'Tidak ada pendaftar yang sesuai dengan kata kunci pencarian.'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[420px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[#FAF8F2] border-b border-[#E5E1D6] text-slate-800 sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">No.</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">Nama</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">Tempat Lahir</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">Tanggal Lahir</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">NIK</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">NISN</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">Nama Ayah</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">Nama Ibu</th>
                          <th className="py-2.5 px-3 font-bold min-w-[160px]">Alamat</th>
                          <th className="py-2.5 px-3 font-bold whitespace-nowrap">Asal TK/RA/PAUD</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAE6DB]">
                        {filteredPublicSpmb.map((item, idx) => (
                          <tr key={item.id} className="hover:bg-[#FAF9F5]">
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                              {item.fullName}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                              {item.birthPlace || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {item.maskedBirthDate || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {item.maskedNik || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {item.maskedNisn || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                              {item.fatherName || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                              {item.motherName || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {item.address || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                              {item.previousSchool || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Interactive Modal: Kontak Madrasah */}
      <AnimatePresence>
      {activeModal === 'kontak' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#EAE6DB] mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#062C21] text-[#F3D88B] flex items-center justify-center">
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">Kontak Madrasah</h3>
                  <p className="text-xs text-slate-600">{madrasahName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="bg-white border border-[#E5E1D6] rounded-xl p-4 space-y-3 text-sm">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#064E3B] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs font-medium text-slate-500">Alamat Madrasah</p>
                    <p className="text-slate-900 mt-0.5">{alamat}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-[#064E3B] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs font-medium text-slate-500">Telepon / WhatsApp</p>
                    <a href={telHref} className="text-emerald-800 font-semibold hover:underline">
                      {kontakPhone}
                    </a>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-[#064E3B] shrink-0 mt-1" />
                  <div>
                    <p className="text-xs font-medium text-slate-500">Email Resmi</p>
                    <a
                      href={`mailto:${kontakEmail}`}
                      className="text-emerald-800 font-semibold hover:underline break-all"
                    >
                      {kontakEmail}
                    </a>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {googleMapsHref && (
                  <a
                    href={googleMapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#F3D88B]" />
                    <span>Buka di Google Maps</span>
                  </a>
                )}
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-700/30 bg-emerald-50 text-[#064E3B] text-xs font-semibold hover:bg-emerald-100 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Chat WhatsApp</span>
                  </a>
                )}
                {youtubeUrl && (
                  <a
                    href={youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-slate-800 text-xs font-semibold hover:bg-[#F5F3EC] transition-colors"
                  >
                    <span>YouTube</span>
                  </a>
                )}
                {instagramUrl && (
                  <a
                    href={instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-slate-800 text-xs font-semibold hover:bg-[#F5F3EC] transition-colors"
                  >
                    <span>Instagram</span>
                  </a>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Footer */}
      <footer id="kontak" className="border-t border-[#1D5744] bg-[#062C21] text-[#C8DDD4] py-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <MadrasahLogo
                logoUrl={madrasahIdentity?.logoUrl}
                alt={madrasahName}
                className="w-10 h-10 shrink-0"
              />
              <div>
                <span className="block font-display text-base font-bold text-white leading-tight">
                  {madrasahName}
                </span>
                <span className="block text-xs text-[#F3D88B]">{yayasanName}</span>
              </div>
            </div>
            <p className="text-xs text-[#A8C6BB] leading-relaxed">
              Berilmu, Berakhlak Mulia, dan Berprestasi untuk Masyarakat dan Bangsa.
            </p>
          </div>

          <div>
            <h3 className="font-display text-sm font-bold text-white mb-4">Tautan Cepat</h3>
            <ul className="space-y-2 text-xs">
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('beranda')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · Beranda
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('profil')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · Profil Madrasah
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('pengumuman')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · Pengumuman Kegiatan
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('agenda')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · Agenda Madrasah
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('galeri')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · Galeri &amp; Dokumentasi
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('spmb')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · SPMB
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSelectMenu('kontak')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  · Kontak Madrasah
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-display text-sm font-bold text-white mb-4">Hubungi Kami</h3>
            <ul className="space-y-3 text-xs">
              <li className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#F3D88B] shrink-0 mt-0.5" />
                <span>{alamat}</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#F3D88B] shrink-0" />
                <a href={telHref} className="hover:text-white transition-colors">
                  {kontakPhone}
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#F3D88B] shrink-0" />
                <a href={`mailto:${kontakEmail}`} className="hover:text-white transition-colors break-all">
                  {kontakEmail}
                </a>
              </li>
            </ul>
            {googleMapsHref && (
              <div className="mt-3">
                <a
                  href={googleMapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#F3D88B] hover:underline"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Buka di Google Maps</span>
                </a>
              </div>
            )}
          </div>

          <div>
            <h3 className="font-display text-sm font-bold text-white mb-4">Ikuti Kami</h3>
            <p className="text-xs text-[#A8C6BB] mb-3">
              Dapatkan informasi terbaru seputar kegiatan madrasah melalui media sosial resmi kami.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              {youtubeUrl ? (
                <a
                  href={youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#0A3A2B] border border-[#22624E] text-[#F3D88B] font-medium hover:bg-[#11503C] transition-colors"
                >
                  YouTube
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setSocialNotice('Tautan YouTube belum diatur oleh admin madrasah.')}
                  className="px-3 py-1.5 rounded-lg bg-[#0A3A2B]/60 border border-[#22624E]/60 text-[#A8C6BB] font-medium hover:text-[#F3D88B] transition-colors cursor-pointer"
                >
                  YouTube
                </button>
              )}

              {instagramUrl ? (
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#0A3A2B] border border-[#22624E] text-[#F3D88B] font-medium hover:bg-[#11503C] transition-colors"
                >
                  Instagram
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setSocialNotice('Tautan Instagram belum diatur oleh admin madrasah.')}
                  className="px-3 py-1.5 rounded-lg bg-[#0A3A2B]/60 border border-[#22624E]/60 text-[#A8C6BB] font-medium hover:text-[#F3D88B] transition-colors cursor-pointer"
                >
                  Instagram
                </button>
              )}

              {whatsappHref ? (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#0A3A2B] border border-[#22624E] text-[#F3D88B] font-medium hover:bg-[#11503C] transition-colors"
                >
                  WhatsApp
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setSocialNotice('Nomor WhatsApp belum diatur oleh admin madrasah.')}
                  className="px-3 py-1.5 rounded-lg bg-[#0A3A2B]/60 border border-[#22624E]/60 text-[#A8C6BB] font-medium hover:text-[#F3D88B] transition-colors cursor-pointer"
                >
                  WhatsApp
                </button>
              )}
            </div>
            {socialNotice && (
              <p className="text-[11px] text-[#F3D88B] mt-2">{socialNotice}</p>
            )}
          </div>
        </div>

        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-10 pt-6 border-t border-[#144D3C] text-center text-xs text-[#8BB7A7]">
          © {new Date().getFullYear()} {madrasahName}. Semua Hak Dilindungi.
        </div>
      </footer>
    </div>
  );
}
