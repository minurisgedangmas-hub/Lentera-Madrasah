import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  FlaskConical,
  Layers,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  LIMITS,
  formatIndonesianDate,
  todayIsoDate,
} from '../lib/validation';
import {
  DEFAULT_LAB_SESSIONS,
  cancelLabVisitRequest,
  deleteLabSession,
  deleteLabVisitRequest,
  formatLabSessionTimeRange,
  reviewLabVisitRequest,
  saveLabSession,
  seedDefaultLabSessions,
  submitLabVisitRequest,
} from '../services/labVisitService';
import {
  LabSessionRecord,
  LabSlotReservationRecord,
  LabVisitRecord,
  LabVisitStatus,
  StudentRecord,
} from '../types/school';

export interface LabVisitViewProps {
  mode: 'siswa' | 'admin';
  activeStudent?: StudentRecord | null;
  labSessions: LabSessionRecord[];
  labVisits: LabVisitRecord[];
  labSlotReservations: LabSlotReservationRecord[];
}

function StatusBadge({ status }: { status: LabVisitStatus }) {
  if (status === 'Diterima') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        <span>Diterima</span>
      </span>
    );
  }
  if (status === 'Ditolak') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-red-50 text-red-800 border border-red-200">
        <XCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
        <span>Ditolak</span>
      </span>
    );
  }
  if (status === 'Dibatalkan') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300">
        <X className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <span>Dibatalkan</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-50 text-amber-900 border border-amber-300">
      <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
      <span>Menunggu Persetujuan</span>
    </span>
  );
}

export function LabVisitView({
  mode,
  activeStudent = null,
  labSessions,
  labVisits,
  labSlotReservations,
}: LabVisitViewProps) {
  const { firebaseUser, profile } = useAuth();
  const todayIso = todayIsoDate();

  // Fallback to 3 default sessions if Admin has not created custom labSessions yet
  const effectiveSessions = useMemo<LabSessionRecord[]>(() => {
    if (labSessions.length > 0) {
      return [...labSessions].sort((a, b) => {
        const diff = (a.orderNo || 0) - (b.orderNo || 0);
        return diff !== 0 ? diff : (a.startTime || '').localeCompare(b.startTime || '');
      });
    }
    return DEFAULT_LAB_SESSIONS.map((s) => ({
      ...s,
      createdBy: 'system',
    })) as LabSessionRecord[];
  }, [labSessions]);

  const activeSessions = useMemo(
    () => effectiveSessions.filter((s) => s.isActive),
    [effectiveSessions]
  );

  // Compute quota helper for any given YYYY-MM-DD date
  const getQuotaSummaryForDate = (targetDate: string) => {
    const activeOnDate = labSlotReservations.filter(
      (r) => r.visitDate === targetDate && r.isActiveSlot
    );
    const bySession = activeSessions.map((session) => {
      const occupied = activeOnDate.filter((r) => r.sessionId === session.id).length;
      const quota = Math.max(1, session.quota || 15);
      const remaining = Math.max(0, quota - occupied);
      return {
        session,
        occupied,
        quota,
        remaining,
        isFull: remaining <= 0,
      };
    });
    const totalQuota = bySession.reduce((sum, item) => sum + item.quota, 0);
    const totalOccupied = bySession.reduce((sum, item) => sum + item.occupied, 0);
    const totalRemaining = Math.max(0, totalQuota - totalOccupied);
    const isAllFull = activeSessions.length > 0 && bySession.every((item) => item.isFull);

    return {
      activeOnDate,
      bySession,
      totalQuota,
      totalOccupied,
      totalRemaining,
      isAllFull,
    };
  };

  // ===========================================================================
  // STUDENT MODE STATE & HANDLERS
  // ===========================================================================
  const [visitDate, setVisitDate] = useState<string>(() => todayIsoDate());
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [purpose, setPurpose] = useState('');
  const [notes, setNotes] = useState('');
  const [submittingVisit, setSubmittingVisit] = useState(false);
  const [cancelingVisitId, setCancelingVisitId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [studentFeedback, setStudentFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const studentQuotaSummary = useMemo(
    () => getQuotaSummaryForDate(visitDate),
    [visitDate, activeSessions, labSlotReservations]
  );

  const studentVisits = useMemo(() => {
    const uid = firebaseUser?.uid || '';
    const rows = labVisits.filter((v) =>
      activeStudent ? v.studentId === activeStudent.id || v.studentUid === uid : v.studentUid === uid
    );
    return [...rows].sort((a, b) => {
      const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      if (tb !== ta) return tb - ta;
      return (b.visitDate || '').localeCompare(a.visitDate || '');
    });
  }, [labVisits, activeStudent, firebaseUser?.uid]);

  const acceptedVisits = useMemo(() => {
    const approved = studentVisits.filter((v) => v.status === 'Diterima');
    return [...approved].sort((a, b) => {
      const aUpcoming = a.visitDate >= todayIso ? 1 : 0;
      const bUpcoming = b.visitDate >= todayIso ? 1 : 0;
      if (aUpcoming !== bUpcoming) return bUpcoming - aUpcoming;
      if (aUpcoming === 1) return a.visitDate.localeCompare(b.visitDate);
      return b.visitDate.localeCompare(a.visitDate);
    });
  }, [studentVisits, todayIso]);

  // Auto-select first available session for chosen visitDate
  useEffect(() => {
    if (mode !== 'siswa') return;
    const currentStillValid = studentQuotaSummary.bySession.find(
      (item) => item.session.id === selectedSessionId && !item.isFull
    );
    if (currentStillValid) return;
    const firstOpen = studentQuotaSummary.bySession.find((item) => !item.isFull);
    setSelectedSessionId(firstOpen ? firstOpen.session.id : '');
  }, [mode, studentQuotaSummary, selectedSessionId]);

  const selectedSessionInfo = useMemo(
    () =>
      studentQuotaSummary.bySession.find((item) => item.session.id === selectedSessionId) || null,
    [studentQuotaSummary, selectedSessionId]
  );

  const hasDuplicateInSelectedSession = useMemo(() => {
    if (!selectedSessionInfo || !activeStudent) return false;
    return studentVisits.some(
      (v) =>
        v.studentId === activeStudent.id &&
        v.visitDate === visitDate &&
        v.sessionId === selectedSessionInfo.session.id &&
        (v.status === 'Menunggu' || v.status === 'Diterima')
    );
  }, [studentVisits, activeStudent, visitDate, selectedSessionInfo]);

  const handleSubmitLabVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !activeStudent) {
      setStudentFeedback({
        type: 'error',
        text: 'Profil siswa belum terhubung ke akun Anda.',
      });
      return;
    }
    if (studentQuotaSummary.isAllFull) {
      setStudentFeedback({
        type: 'error',
        text:
          visitDate === todayIso
            ? 'Kuota Penuh Hari Ini! Silakan pilih tanggal kunjungan lain.'
            : `Kuota pada tanggal ${formatIndonesianDate(visitDate)} sudah penuh.`,
      });
      return;
    }
    if (!selectedSessionInfo || selectedSessionInfo.isFull) {
      setStudentFeedback({
        type: 'error',
        text: 'Pilih sesi laboratorium yang masih memiliki sisa kuota.',
      });
      return;
    }

    setSubmittingVisit(true);
    setStudentFeedback(null);
    try {
      await submitLabVisitRequest({
        student: activeStudent,
        submitterUid: firebaseUser.uid,
        visitDate,
        session: selectedSessionInfo.session,
        purpose,
        notes,
        activeReservationsOnDate: studentQuotaSummary.activeOnDate,
        activeSessions,
        studentExistingVisits: studentVisits,
      });
      setPurpose('');
      setNotes('');
      setStudentFeedback({
        type: 'success',
        text: `Pendaftaran kunjungan Lab untuk ${selectedSessionInfo.session.sessionName} tanggal ${formatIndonesianDate(
          visitDate
        )} berhasil dikirim dan menunggu persetujuan Admin.`,
      });
    } catch (err) {
      setStudentFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pendaftaran kunjungan Lab.',
      });
    } finally {
      setSubmittingVisit(false);
    }
  };

  const handleConfirmCancelVisit = async (visit: LabVisitRecord) => {
    setCancelingVisitId(visit.id);
    setStudentFeedback(null);
    try {
      await cancelLabVisitRequest(visit);
      setConfirmCancelId(null);
      setStudentFeedback({
        type: 'success',
        text: `Pendaftaran kunjungan Lab tanggal ${formatIndonesianDate(visit.visitDate)} telah dibatalkan.`,
      });
    } catch (err) {
      setStudentFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membatalkan pendaftaran.',
      });
    } finally {
      setCancelingVisitId(null);
    }
  };

  // ===========================================================================
  // ADMIN MODE STATE & HANDLERS
  // ===========================================================================
  const [adminSubtab, setAdminSubtab] = useState<'approval' | 'sessions'>('approval');
  const [adminDateFilter, setAdminDateFilter] = useState<string>(() => todayIsoDate());
  const [adminShowAllDates, setAdminShowAllDates] = useState<boolean>(true);
  const [adminStatusFilter, setAdminStatusFilter] = useState<'semua' | LabVisitStatus>('semua');
  const [adminSessionFilter, setAdminSessionFilter] = useState<string>('semua');
  const [adminSearch, setAdminSearch] = useState('');

  const [reviewingVisitId, setReviewingVisitId] = useState<string | null>(null);
  const [reviewSessionId, setReviewSessionId] = useState<string>('');
  const [reviewAdminNote, setReviewAdminNote] = useState<string>('');
  const [processingReview, setProcessingReview] = useState<boolean>(false);
  const [confirmDeleteVisitId, setConfirmDeleteVisitId] = useState<string | null>(null);
  const [deletingVisitId, setDeletingVisitId] = useState<string | null>(null);
  const [adminFeedback, setAdminFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Admin Session Configurator state
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sessionFormOpen, setSessionFormOpen] = useState(false);
  const [sessionNameInput, setSessionNameInput] = useState('');
  const [labRoomInput, setLabRoomInput] = useState('Lab Komputer & Sains MI');
  const [startTimeInput, setStartTimeInput] = useState('08:00');
  const [endTimeInput, setEndTimeInput] = useState('09:30');
  const [quotaInput, setQuotaInput] = useState('15');
  const [orderNoInput, setOrderNoInput] = useState('1');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [savingSession, setSavingSession] = useState(false);
  const [seedingSessions, setSeedingSessions] = useState(false);
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  const todayQuotaSummary = useMemo(
    () => getQuotaSummaryForDate(todayIso),
    [todayIso, activeSessions, labSlotReservations]
  );

  const adminSelectedDateQuota = useMemo(
    () => getQuotaSummaryForDate(adminShowAllDates ? todayIso : adminDateFilter || todayIso),
    [adminShowAllDates, adminDateFilter, todayIso, activeSessions, labSlotReservations]
  );

  const adminKpis = useMemo(() => {
    const waitingCount = labVisits.filter((v) => v.status === 'Menunggu').length;
    const acceptedTodayCount = labVisits.filter(
      (v) => v.visitDate === todayIso && v.status === 'Diterima'
    ).length;
    return {
      waitingCount,
      acceptedTodayCount,
      todayOccupied: todayQuotaSummary.totalOccupied,
      todayQuota: todayQuotaSummary.totalQuota,
      todayIsFull: todayQuotaSummary.isAllFull,
      activeSessionCount: activeSessions.length,
    };
  }, [labVisits, todayIso, todayQuotaSummary, activeSessions.length]);

  const filteredAdminVisits = useMemo(() => {
    const q = adminSearch.trim().toLowerCase();
    return labVisits.filter((v) => {
      if (!adminShowAllDates && adminDateFilter && v.visitDate !== adminDateFilter) return false;
      if (adminStatusFilter !== 'semua' && v.status !== adminStatusFilter) return false;
      if (adminSessionFilter !== 'semua' && v.sessionId !== adminSessionFilter) return false;
      if (q) {
        const hay =
          `${v.studentName} ${v.nisn} ${v.className} ${v.purpose} ${v.sessionName} ${v.labRoom}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [labVisits, adminShowAllDates, adminDateFilter, adminStatusFilter, adminSessionFilter, adminSearch]);

  const startReviewVisit = (visit: LabVisitRecord) => {
    setReviewingVisitId(visit.id);
    setReviewSessionId(visit.sessionId);
    setReviewAdminNote(visit.adminNote || '');
    setAdminFeedback(null);
  };

  const handleReviewDecision = async (
    visit: LabVisitRecord,
    decision: 'Diterima' | 'Ditolak'
  ) => {
    if (!firebaseUser || !profile) return;
    const pickedSession =
      effectiveSessions.find((s) => s.id === reviewSessionId) || undefined;

    setProcessingReview(true);
    setAdminFeedback(null);
    try {
      await reviewLabVisitRequest({
        visit,
        status: decision,
        assignedSession: pickedSession,
        adminNote: reviewAdminNote,
        reviewerUid: firebaseUser.uid,
        reviewerName: profile.displayName || 'Admin Madrasah',
      });
      setReviewingVisitId(null);
      setReviewAdminNote('');
      setAdminFeedback({
        type: 'success',
        text:
          decision === 'Diterima'
            ? `Kunjungan Lab ${visit.studentName} (${formatIndonesianDate(visit.visitDate)}) disetujui dengan status Diterima.`
            : `Permohonan kunjungan Lab ${visit.studentName} telah ditolak.`,
      });
    } catch (err) {
      setAdminFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses persetujuan Admin.',
      });
    } finally {
      setProcessingReview(false);
    }
  };

  const handleDeleteVisit = async (visitId: string) => {
    setDeletingVisitId(visitId);
    setAdminFeedback(null);
    try {
      await deleteLabVisitRequest(visitId);
      setConfirmDeleteVisitId(null);
      setAdminFeedback({ type: 'success', text: 'Data pendaftaran kunjungan Lab telah dihapus.' });
    } catch (err) {
      setAdminFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus data pendaftaran.',
      });
    } finally {
      setDeletingVisitId(null);
    }
  };

  const openNewSessionForm = () => {
    setEditingSessionId(null);
    setSessionNameInput('');
    setLabRoomInput('Lab Komputer & Sains MI');
    setStartTimeInput('08:00');
    setEndTimeInput('09:30');
    setQuotaInput('15');
    setOrderNoInput(String(effectiveSessions.length + 1));
    setDescriptionInput('');
    setIsActiveInput(true);
    setSessionFormOpen(true);
    setAdminFeedback(null);
  };

  const openEditSessionForm = (session: LabSessionRecord) => {
    setEditingSessionId(session.id);
    setSessionNameInput(session.sessionName);
    setLabRoomInput(session.labRoom);
    setStartTimeInput(session.startTime);
    setEndTimeInput(session.endTime);
    setQuotaInput(String(session.quota));
    setOrderNoInput(String(session.orderNo));
    setDescriptionInput(session.description || '');
    setIsActiveInput(session.isActive);
    setSessionFormOpen(true);
    setAdminFeedback(null);
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSavingSession(true);
    setAdminFeedback(null);
    try {
      await saveLabSession(
        {
          id: editingSessionId || undefined,
          sessionName: sessionNameInput,
          labRoom: labRoomInput,
          startTime: startTimeInput,
          endTime: endTimeInput,
          quota: Number(quotaInput) || 15,
          orderNo: Number(orderNoInput) || 1,
          description: descriptionInput,
          isActive: isActiveInput,
        },
        firebaseUser.uid
      );
      setSessionFormOpen(false);
      setEditingSessionId(null);
      setAdminFeedback({
        type: 'success',
        text: editingSessionId ? 'Sesi laboratorium berhasil diperbarui.' : 'Sesi laboratorium baru berhasil ditambahkan.',
      });
    } catch (err) {
      setAdminFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan sesi laboratorium.',
      });
    } finally {
      setSavingSession(false);
    }
  };

  const handleToggleSessionActive = async (session: LabSessionRecord) => {
    if (!firebaseUser) return;
    setAdminFeedback(null);
    try {
      await saveLabSession(
        {
          id: session.id,
          sessionName: session.sessionName,
          labRoom: session.labRoom,
          startTime: session.startTime,
          endTime: session.endTime,
          quota: session.quota,
          orderNo: session.orderNo,
          description: session.description,
          isActive: !session.isActive,
        },
        firebaseUser.uid
      );
    } catch (err) {
      setAdminFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status sesi.',
      });
    }
  };

  const handleSeedDefaultSessions = async () => {
    if (!firebaseUser) return;
    setSeedingSessions(true);
    setAdminFeedback(null);
    try {
      await seedDefaultLabSessions(firebaseUser.uid);
      setAdminFeedback({
        type: 'success',
        text: '3 Sesi Default (Sesi 1 Pagi, Sesi 2 Siang Awal, Sesi 3 Siang) berhasil disimpan.',
      });
    } catch (err) {
      setAdminFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat sesi default.',
      });
    } finally {
      setSeedingSessions(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    setDeletingSessionId(sessionId);
    setAdminFeedback(null);
    try {
      await deleteLabSession(sessionId);
      setConfirmDeleteSessionId(null);
      setAdminFeedback({ type: 'success', text: 'Sesi laboratorium berhasil dihapus.' });
    } catch (err) {
      setAdminFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus sesi laboratorium.',
      });
    } finally {
      setDeletingSessionId(null);
    }
  };

  // ===========================================================================
  // RENDER: STUDENT VIEW
  // ===========================================================================
  if (mode === 'siswa') {
    const latestAccepted = acceptedVisits[0] || null;
    const isSelectedToday = visitDate === todayIso;

    return (
      <div className="space-y-6">
        {/* Header Card */}
        <div className="bg-[#062C21] bg-madrasah-lattice-dark border border-[#144D3C] rounded-xl p-6 text-[#FAF8F2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0B3A2C] text-[#F3D88B] text-xs font-semibold mb-2">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Layanan Laboratorium Madrasah</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#FAF8F2]">
              Pendaftaran Kunjungan Lab
            </h2>
            <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
              Pilih tanggal dan pembagian sesi laboratorium yang masih tersedia. Pengajuan akan diverifikasi dan disetujui oleh Admin Madrasah.
            </p>
          </div>

          {activeStudent && (
            <div className="bg-[#0B3A2C] border border-[#22624E] rounded-lg px-4 py-2.5 text-xs shrink-0">
              <p className="text-[#A8C6BB]">Pemohon Terdaftar</p>
              <p className="font-semibold text-[#FAF8F2] mt-0.5">{activeStudent.fullName}</p>
              <p className="font-mono tabular-nums text-[#F3D88B] mt-0.5">
                Kelas {activeStudent.className} · NISN {activeStudent.nisn}
              </p>
            </div>
          )}
        </div>

        {/* Status DITERIMA Banner (Highlighted when student has accepted visit) */}
        {latestAccepted && (
          <div className="bg-emerald-50 border-2 border-emerald-500 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-700 text-white text-xs font-bold uppercase tracking-wide">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Diterima</span>
                  </span>
                  <span className="text-xs font-semibold text-emerald-900">
                    Disetujui oleh Admin ({latestAccepted.reviewedByName || 'Admin Madrasah'})
                  </span>
                </div>
                <h3 className="font-display text-base sm:text-lg font-bold text-emerald-950">
                  Pendaftaran Kunjungan Lab Anda Diterima
                </h3>
                <p className="text-xs sm:text-sm text-emerald-900">
                  Jadwal: <strong className="font-mono tabular-nums">{formatIndonesianDate(latestAccepted.visitDate)}</strong> ·{' '}
                  <strong>{latestAccepted.sessionName}</strong> ({latestAccepted.sessionTime}) · Ruang{' '}
                  <strong>{latestAccepted.labRoom}</strong>
                </p>
                {latestAccepted.adminNote && (
                  <p className="text-xs text-emerald-800 bg-white/80 border border-emerald-200 rounded-lg px-3 py-1.5 mt-1.5">
                    <strong>Catatan Admin:</strong> {latestAccepted.adminNote}
                  </p>
                )}
              </div>
            </div>

            {acceptedVisits.length > 1 && (
              <div className="shrink-0 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-lg px-3.5 py-2 font-mono tabular-nums">
                {acceptedVisits.length} Kunjungan Diterima
              </div>
            )}
          </div>
        )}

        {/* Date Picker + Daily Quota Summary */}
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#EAE6DB] pb-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#111C18]">
                Jadwal &amp; Pembagian Sesi Laboratorium
              </h3>
              <p className="text-xs text-[#5C6660] mt-0.5">
                Cek kuota sesi sebelum mengisi formulir pendaftaran kunjungan Lab.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label htmlFor="lab-visit-date" className="text-xs font-semibold text-[#111C18]">
                Tanggal Kunjungan:
              </label>
              <input
                id="lab-visit-date"
                type="date"
                value={visitDate}
                min={todayIso}
                onChange={(e) => setVisitDate(e.target.value || todayIso)}
                className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono tabular-nums"
              />
              {!isSelectedToday && (
                <button
                  type="button"
                  onClick={() => setVisitDate(todayIso)}
                  className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#064E3B] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  Hari Ini
                </button>
              )}
            </div>
          </div>

          {/* 3-Column Daily Status Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="p-4 rounded-xl border border-[#DDD9CE] bg-white">
              <p className="text-xs text-[#5C6660] font-medium">Tanggal Dipilih</p>
              <p className="font-mono tabular-nums text-lg font-bold text-[#111C18] mt-1">
                {formatIndonesianDate(visitDate)}
              </p>
              <p className="text-xs text-[#064E3B] font-semibold mt-0.5">
                {isSelectedToday ? 'Jadwal Hari Ini' : 'Jadwal Terencana'}
              </p>
            </div>

            <div className="p-4 rounded-xl border border-[#DDD9CE] bg-white">
              <p className="text-xs text-[#5C6660] font-medium">Total Sisa Kuota</p>
              <p className="font-mono tabular-nums text-lg font-bold text-[#064E3B] mt-1">
                {studentQuotaSummary.totalRemaining} / {studentQuotaSummary.totalQuota} Slot
              </p>
              <p className="text-xs text-[#5C6660] mt-0.5">
                {studentQuotaSummary.totalOccupied} pendaftar aktif tercatat
              </p>
            </div>

            <div
              className={`p-4 rounded-xl border ${
                studentQuotaSummary.isAllFull
                  ? 'border-red-300 bg-red-50'
                  : 'border-emerald-200 bg-emerald-50/70'
              }`}
            >
              <p className="text-xs text-[#5C6660] font-medium">Keterangan Kuota</p>
              <div className="mt-1.5">
                {studentQuotaSummary.isAllFull ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-red-800">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {isSelectedToday ? 'Kuota Penuh Hari Ini' : 'Kuota Penuh Tanggal Ini'}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Kuota Masih Tersedia</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#4A5550] mt-1">
                {studentQuotaSummary.isAllFull
                  ? 'Silakan pilih tanggal kunjungan lain.'
                  : `${studentQuotaSummary.bySession.filter((s) => !s.isFull).length} sesi dapat dipilih`}
              </p>
            </div>
          </div>

          {/* Full Day Warning Banner */}
          {studentQuotaSummary.isAllFull && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-red-900">
                  {isSelectedToday
                    ? 'Kuota Penuh Hari Ini'
                    : `Kuota Penuh pada ${formatIndonesianDate(visitDate)}`}
                </h4>
                <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                  Seluruh pembagian sesi kunjungan Lab ({studentQuotaSummary.totalQuota} kuota) untuk tanggal{' '}
                  <span className="font-mono font-semibold">{formatIndonesianDate(visitDate)}</span> telah terisi penuh. Silakan pilih tanggal lain di kalender di atas untuk mendaftar.
                </p>
              </div>
            </div>
          )}

          {/* Session Division Grid */}
          {activeSessions.length === 0 ? (
            <div className="p-8 text-center rounded-xl border border-dashed border-[#D4CFC2] bg-[#FAF8F2]">
              <FlaskConical className="w-8 h-8 text-[#8A928C] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#111C18]">
                Belum Ada Sesi Kunjungan Lab yang Dibuka
              </p>
              <p className="text-xs text-[#5C6660] mt-1">
                Admin Madrasah sedang menutup sementara atau belum mengaktifkan jadwal sesi laboratorium.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {studentQuotaSummary.bySession.map(({ session, occupied, quota, remaining, isFull }) => {
                const isSelected = selectedSessionId === session.id;
                const alreadyBookedHere = Boolean(
                  activeStudent &&
                    studentVisits.some(
                      (v) =>
                        v.studentId === activeStudent.id &&
                        v.visitDate === visitDate &&
                        v.sessionId === session.id &&
                        (v.status === 'Menunggu' || v.status === 'Diterima')
                    )
                );
                const percent = Math.min(100, Math.round((occupied / quota) * 100));
                const disabled = isFull || alreadyBookedHere;

                return (
                  <button
                    key={session.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setSelectedSessionId(session.id)}
                    className={`text-left p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 ${
                      disabled
                        ? 'bg-[#F3F1EA] border-[#DDD9CE] opacity-80 cursor-not-allowed'
                        : isSelected
                        ? 'bg-[#EEF5F1] border-[#064E3B] ring-2 ring-[#064E3B]/20 cursor-pointer'
                        : 'bg-white border-[#DDD9CE] hover:border-[#064E3B]/50 cursor-pointer'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-display text-sm font-bold text-[#111C18]">
                          {session.sessionName}
                        </span>
                        {alreadyBookedHere ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-sky-100 text-sky-900 border border-sky-200 shrink-0">
                            <Check className="w-3 h-3" />
                            <span>Terdaftar</span>
                          </span>
                        ) : isFull ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-red-100 text-red-800 border border-red-200 shrink-0">
                            <AlertTriangle className="w-3 h-3" />
                            <span>{isSelectedToday ? 'Kuota Penuh Hari Ini' : 'Kuota Penuh'}</span>
                          </span>
                        ) : isSelected ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-[#064E3B] text-[#FAF8F2] shrink-0">
                            <CheckCircle2 className="w-3 h-3 text-[#F3D88B]" />
                            <span>Dipilih</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                            <span>Tersedia</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs font-mono tabular-nums font-semibold text-[#064E3B] flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{formatLabSessionTimeRange(session.startTime, session.endTime)}</span>
                      </p>

                      <p className="text-xs text-[#4A5550] flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-[#5C6660]" />
                        <span>{session.labRoom}</span>
                      </p>

                      {session.description && (
                        <p className="text-[11px] text-[#5C6660] leading-relaxed pt-0.5">
                          {session.description}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-[#EAE6DB]">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="text-[#5C6660]">
                          Terisi {occupied} / {quota}
                        </span>
                        <span className={isFull ? 'font-bold text-red-700' : 'font-bold text-[#064E3B]'}>
                          {isFull ? 'Penuh' : `Sisa ${remaining} slot`}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#E5E2D7] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isFull ? 'bg-red-600' : 'bg-[#064E3B]'
                          }`}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Student Submission Form */}
          <form onSubmit={handleSubmitLabVisit} className="pt-4 border-t border-[#EAE6DB] space-y-4">
            <h4 className="font-display text-sm font-bold text-[#111C18]">
              Formulir Pendaftaran Kunjungan Lab
            </h4>

            {studentFeedback && (
              <div
                className={`p-3.5 rounded-lg text-xs font-medium border flex items-start gap-2 ${
                  studentFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {studentFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{studentFeedback.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#111C18] mb-1">
                  Sesi Laboratorium Dipilih
                </label>
                <div className="px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-[#F5F3EC] text-xs font-medium text-[#111C18]">
                  {selectedSessionInfo ? (
                    <span>
                      <strong>{selectedSessionInfo.session.sessionName}</strong> ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatLabSessionTimeRange(
                          selectedSessionInfo.session.startTime,
                          selectedSessionInfo.session.endTime
                        )}
                      </span>{' '}
                      ({selectedSessionInfo.session.labRoom})
                    </span>
                  ) : (
                    <span className="text-red-700 font-semibold">
                      {studentQuotaSummary.isAllFull
                        ? isSelectedToday
                          ? 'Kuota Penuh Hari Ini — pilih tanggal lain'
                          : 'Semua sesi penuh pada tanggal ini'
                        : 'Pilih salah satu sesi di atas'}
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="lab-purpose" className="block text-xs font-semibold text-[#111C18] mb-1">
                  Keperluan / Materi Kunjungan <span className="text-red-600">*</span>
                </label>
                <input
                  id="lab-purpose"
                  type="text"
                  required
                  minLength={3}
                  maxLength={LIMITS.LAB_VISIT_PURPOSE_MAX}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Contoh: Praktik mengetik, mengerjakan tugas IPAS, atau membaca materi digital"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="lab-notes" className="block text-xs font-semibold text-[#111C18] mb-1">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  id="lab-notes"
                  type="text"
                  maxLength={LIMITS.LAB_VISIT_NOTES_MAX}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Misal: Bersama kelompok 3 atau membutuhkan komputer dengan headset"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#5C6660]">
                Status awal pendaftaran adalah <strong>Menunggu Persetujuan</strong> sampai disetujui (<strong>Diterima</strong>) oleh Admin.
              </p>
              <button
                type="submit"
                disabled={
                  submittingVisit ||
                  studentQuotaSummary.isAllFull ||
                  !selectedSessionInfo ||
                  selectedSessionInfo.isFull ||
                  hasDuplicateInSelectedSession ||
                  !activeStudent
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CalendarCheck className="w-4 h-4 text-[#F3D88B]" />
                <span>
                  {submittingVisit
                    ? 'Mengirim Pendaftaran...'
                    : studentQuotaSummary.isAllFull && isSelectedToday
                    ? 'Kuota Penuh Hari Ini'
                    : 'Daftar Kunjungan Lab'}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Student History Table */}
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
          <div className="px-5 py-4 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#064E3B]" />
              <h3 className="font-display text-base font-bold text-[#111C18]">
                Riwayat &amp; Status Pendaftaran Lab Saya ({studentVisits.length})
              </h3>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/60 text-xs font-semibold text-[#5C6660]">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Pembagian Sesi &amp; Ruang</th>
                  <th className="py-3 px-4">Keperluan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Keterangan Admin</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2] text-sm">
                {studentVisits.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-[#5C6660]">
                      Anda belum memiliki pendaftaran kunjungan Lab. Pilih sesi di atas untuk mendaftar.
                    </td>
                  </tr>
                ) : (
                  studentVisits.map((v) => (
                    <tr key={v.id} className="hover:bg-[#FAF8F2]">
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums font-semibold text-[#111C18] whitespace-nowrap">
                        {formatIndonesianDate(v.visitDate)}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <p className="font-semibold text-[#111C18]">{v.sessionName}</p>
                        <p className="font-mono tabular-nums text-[#064E3B] mt-0.5">{v.sessionTime}</p>
                        <p className="text-[#5C6660]">{v.labRoom}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#4A5550] max-w-xs">
                        <p className="font-medium text-[#111C18]">{v.purpose}</p>
                        {v.notes && <p className="text-[#5C6660] mt-0.5">Catatan: {v.notes}</p>}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge status={v.status} />
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#4A5550] max-w-xs">
                        {v.status === 'Menunggu' ? (
                          <span className="text-[#5C6660]">Menunggu persetujuan Admin Madrasah</span>
                        ) : (
                          <div>
                            {v.reviewedByName && (
                              <p className="font-semibold text-[#111C18]">Oleh: {v.reviewedByName}</p>
                            )}
                            <p className="mt-0.5">
                              {v.adminNote || (v.status === 'Diterima' ? 'Siap digunakan sesuai jadwal sesi.' : '-')}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {v.status === 'Menunggu' ? (
                          confirmCancelId === v.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={cancelingVisitId === v.id}
                                onClick={() => void handleConfirmCancelVisit(v)}
                                className="px-2.5 py-1 rounded bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer disabled:opacity-50"
                              >
                                {cancelingVisitId === v.id ? 'Membatalkan...' : 'Ya, Batalkan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(null)}
                                className="px-2.5 py-1 rounded border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] cursor-pointer"
                              >
                                Tidak
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(v.id)}
                              className="px-2.5 py-1 rounded border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                            >
                              Batalkan
                            </button>
                          )
                        ) : (
                          <span className="text-xs text-[#8A928C]">-</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // RENDER: ADMIN VIEW
  // ===========================================================================
  return (
    <div className="space-y-6">
      {/* Admin Header */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark border border-[#144D3C] rounded-xl p-6 text-[#FAF8F2] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0B3A2C] text-[#F3D88B] text-xs font-semibold mb-2">
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Manajemen Kunjungan Laboratorium</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2]">
            Persetujuan Kunjungan Lab &amp; Pembagian Sesi
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Tinjau pengajuan kunjungan siswa, setujui dengan status <strong>Diterima</strong>, atur pembagian sesi, serta kelola kuota harian laboratorium.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 p-1 rounded-lg bg-[#0B3A2C] border border-[#22624E] shrink-0">
          <button
            type="button"
            onClick={() => setAdminSubtab('approval')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              adminSubtab === 'approval'
                ? 'bg-[#D4A74A] text-[#062C21]'
                : 'text-[#C6DDD4] hover:text-white'
            }`}
          >
            Persetujuan Kunjungan ({labVisits.length})
          </button>
          <button
            type="button"
            onClick={() => setAdminSubtab('sessions')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              adminSubtab === 'sessions'
                ? 'bg-[#D4A74A] text-[#062C21]'
                : 'text-[#C6DDD4] hover:text-white'
            }`}
          >
            Pembagian Sesi &amp; Kuota ({effectiveSessions.length})
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-medium text-[#5C6660]">Menunggu Persetujuan</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-1.5">
            {adminKpis.waitingCount}
          </p>
          <p className="text-xs text-[#5C6660] mt-0.5">Perlu ditinjau Admin</p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-medium text-[#5C6660]">Diterima Hari Ini</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1.5">
            {adminKpis.acceptedTodayCount}
          </p>
          <p className="text-xs text-[#5C6660] mt-0.5">{formatIndonesianDate(todayIso)}</p>
        </div>

        <div
          className={`rounded-xl p-4 border ${
            adminKpis.todayIsFull
              ? 'bg-red-50 border-red-300'
              : 'bg-[#FCFBF8] border-[#DDD9CE]'
          }`}
        >
          <p className="text-xs font-medium text-[#5C6660]">Kuota Lab Hari Ini</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1.5">
            {adminKpis.todayOccupied} / {adminKpis.todayQuota}
          </p>
          <p
            className={`text-xs font-semibold mt-0.5 ${
              adminKpis.todayIsFull ? 'text-red-800' : 'text-[#064E3B]'
            }`}
          >
            {adminKpis.todayIsFull
              ? 'Kuota Penuh Hari Ini'
              : `Tersisa ${Math.max(0, adminKpis.todayQuota - adminKpis.todayOccupied)} slot`}
          </p>
        </div>

        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-medium text-[#5C6660]">Sesi Lab Aktif</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1.5">
            {adminKpis.activeSessionCount}
          </p>
          <p className="text-xs text-[#5C6660] mt-0.5">
            {labSessions.length === 0 ? 'Memakai 3 sesi default' : 'Tersimpan di database'}
          </p>
        </div>
      </div>

      {adminFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            adminFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{adminFeedback.text}</span>
          <button
            type="button"
            onClick={() => setAdminFeedback(null)}
            className="p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* SUBTAB 1: APPROVALS */}
      {adminSubtab === 'approval' && (
        <div className="space-y-5">
          {/* Session Occupancy Strip for Selected/Today Date */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#111C18]">
                <Layers className="w-4 h-4 text-[#064E3B]" />
                <span>
                  Okupansi Pembagian Sesi —{' '}
                  {formatIndonesianDate(adminShowAllDates ? todayIso : adminDateFilter || todayIso)}
                </span>
              </div>
              {adminSelectedDateQuota.isAllFull && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-200 text-xs font-bold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>
                    {adminShowAllDates || adminDateFilter === todayIso
                      ? 'Kuota Penuh Hari Ini'
                      : 'Kuota Penuh Tanggal Ini'}
                  </span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {adminSelectedDateQuota.bySession.map(({ session, occupied, quota, remaining, isFull }) => (
                <div
                  key={session.id}
                  className="p-3 rounded-lg border border-[#EAE6DB] bg-white flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#111C18] truncate">{session.sessionName}</p>
                    <p className="text-[11px] font-mono tabular-nums text-[#5C6660]">
                      {formatLabSessionTimeRange(session.startTime, session.endTime)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono tabular-nums text-sm font-bold text-[#111C18]">
                      {occupied} / {quota}
                    </p>
                    <p className={`text-[11px] font-semibold ${isFull ? 'text-red-700' : 'text-[#064E3B]'}`}>
                      {isFull
                        ? adminShowAllDates || adminDateFilter === todayIso
                          ? 'Kuota Penuh Hari Ini'
                          : 'Kuota Penuh'
                        : `Sisa ${remaining}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['semua', 'Menunggu', 'Diterima', 'Ditolak', 'Dibatalkan'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAdminStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    adminStatusFilter === st
                      ? 'bg-[#064E3B] text-white'
                      : 'bg-white border border-[#D4CFC2] text-[#4A5550] hover:bg-[#F5F3EC]'
                  }`}
                >
                  {st === 'semua' ? 'Semua Status' : st}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAdminShowAllDates((prev) => !prev)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  adminShowAllDates
                    ? 'bg-[#064E3B] text-white border-[#064E3B]'
                    : 'bg-white text-[#111C18] border-[#D4CFC2]'
                }`}
              >
                Semua Tanggal
              </button>

              <input
                type="date"
                value={adminDateFilter}
                onChange={(e) => {
                  setAdminDateFilter(e.target.value || todayIso);
                  setAdminShowAllDates(false);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-mono tabular-nums"
              />

              <select
                value={adminSessionFilter}
                onChange={(e) => setAdminSessionFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium"
              >
                <option value="semua">Semua Sesi</option>
                {effectiveSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sessionName}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A928C] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={adminSearch}
                  onChange={(e) => setAdminSearch(e.target.value)}
                  placeholder="Cari nama siswa / NISN / keperluan..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs w-56"
                />
              </div>
            </div>
          </div>

          {/* Requests Table */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC] text-xs font-semibold text-[#5C6660]">
                    <th className="py-3 px-4">Siswa</th>
                    <th className="py-3 px-4">Tanggal &amp; Sesi</th>
                    <th className="py-3 px-4">Keperluan Kunjungan</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Tindakan Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {filteredAdminVisits.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-xs text-[#5C6660]">
                        Tidak ada pengajuan kunjungan Lab yang cocok dengan filter ini.
                      </td>
                    </tr>
                  ) : (
                    filteredAdminVisits.map((v) => {
                      const isReviewing = reviewingVisitId === v.id;
                      return (
                        <React.Fragment key={v.id}>
                          <tr className="hover:bg-[#FAF8F2]">
                            <td className="py-3.5 px-4 text-xs">
                              <p className="font-bold text-[#111C18]">{v.studentName}</p>
                              <p className="text-[#5C6660] font-mono tabular-nums mt-0.5">
                                Kelas {v.className} · NISN {v.nisn || '-'}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-xs">
                              <p className="font-mono tabular-nums font-bold text-[#111C18]">
                                {formatIndonesianDate(v.visitDate)}
                              </p>
                              <p className="font-semibold text-[#064E3B] mt-0.5">{v.sessionName}</p>
                              <p className="text-[#5C6660] font-mono tabular-nums">
                                {v.sessionTime} · {v.labRoom}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-[#4A5550] max-w-xs">
                              <p className="font-medium text-[#111C18]">{v.purpose}</p>
                              {v.notes && <p className="text-[#5C6660] mt-0.5">Catatan siswa: {v.notes}</p>}
                              {v.adminNote && (
                                <p className="text-[#064E3B] mt-0.5">Catatan Admin: {v.adminNote}</p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <StatusBadge status={v.status} />
                              {v.reviewedByName && (
                                <p className="text-[11px] text-[#5C6660] mt-1">
                                  Oleh {v.reviewedByName}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    isReviewing ? setReviewingVisitId(null) : startReviewVisit(v)
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                                >
                                  {isReviewing
                                    ? 'Tutup'
                                    : v.status === 'Menunggu'
                                    ? 'Setujui / Tinjau'
                                    : 'Ubah Status'}
                                </button>

                                {confirmDeleteVisitId === v.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={deletingVisitId === v.id}
                                      onClick={() => void handleDeleteVisit(v.id)}
                                      className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer disabled:opacity-50"
                                    >
                                      {deletingVisitId === v.id ? '...' : 'Hapus'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteVisitId(null)}
                                      className="px-2 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteVisitId(v.id)}
                                    title="Hapus pendaftaran"
                                    className="p-1.5 rounded-lg border border-[#DDD9CE] bg-white text-[#5C6660] hover:text-red-700 hover:border-red-200 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {isReviewing && (
                            <tr className="bg-[#EEF5F1]/70">
                              <td colSpan={5} className="p-4">
                                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                  <div className="md:col-span-4">
                                    <label className="block text-xs font-semibold text-[#111C18] mb-1">
                                      Pembagian Sesi Lab (Dapat Disesuaikan Admin)
                                    </label>
                                    <select
                                      value={reviewSessionId}
                                      onChange={(e) => setReviewSessionId(e.target.value)}
                                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium"
                                    >
                                      {effectiveSessions.map((s) => (
                                        <option key={s.id} value={s.id}>
                                          {s.sessionName} ({formatLabSessionTimeRange(s.startTime, s.endTime)} · Kuota {s.quota})
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="md:col-span-4">
                                    <label className="block text-xs font-semibold text-[#111C18] mb-1">
                                      Catatan Admin untuk Siswa (Opsional)
                                    </label>
                                    <input
                                      type="text"
                                      maxLength={LIMITS.LAB_ADMIN_NOTE_MAX}
                                      value={reviewAdminNote}
                                      onChange={(e) => setReviewAdminNote(e.target.value)}
                                      placeholder="Contoh: Silakan masuk Lab 5 menit sebelum sesi dimulai"
                                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs"
                                    />
                                  </div>

                                  <div className="md:col-span-4 flex flex-wrap items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      disabled={processingReview}
                                      onClick={() => void handleReviewDecision(v, 'Ditolak')}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-white text-red-700 text-xs font-bold hover:bg-red-50 cursor-pointer disabled:opacity-50"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Tolak</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={processingReview}
                                      onClick={() => void handleReviewDecision(v, 'Diterima')}
                                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-bold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#F3D88B]" />
                                      <span>{processingReview ? 'Menyimpan...' : 'Setujui (Diterima)'}</span>
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: SESSIONS & QUOTA SETTINGS */}
      {adminSubtab === 'sessions' && (
        <div className="space-y-5">
          {labSessions.length === 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-amber-950">
                  Menggunakan 3 Sesi Default Sistem
                </p>
                <p className="text-xs text-amber-900 mt-0.5">
                  Siswa sudah dapat memilih Sesi 1–3 dengan kuota 15 per sesi. Klik tombol di kanan jika Anda ingin menyimpan sesi default ke database agar mudah disesuaikan.
                </p>
              </div>
              <button
                type="button"
                disabled={seedingSessions}
                onClick={() => void handleSeedDefaultSessions()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-bold hover:bg-[#04392B] cursor-pointer shrink-0 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F3D88B]" />
                <span>{seedingSessions ? 'Menyimpan...' : 'Simpan 3 Sesi Default'}</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-bold text-[#111C18]">
              Daftar Pembagian Sesi &amp; Kuota Harian Lab
            </h3>
            <button
              type="button"
              onClick={openNewSessionForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#F3D88B]" />
              <span>Tambah Sesi Baru</span>
            </button>
          </div>

          {sessionFormOpen && (
            <form
              onSubmit={handleSaveSession}
              className="bg-[#FCFBF8] border border-[#064E3B]/40 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#EAE6DB] pb-3">
                <h4 className="font-display text-sm font-bold text-[#111C18]">
                  {editingSessionId ? 'Edit Sesi Laboratorium' : 'Tambah Sesi Laboratorium Baru'}
                </h4>
                <button
                  type="button"
                  onClick={() => setSessionFormOpen(false)}
                  className="p-1 text-[#5C6660] hover:text-[#111C18] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Nama Sesi <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={LIMITS.LAB_SESSION_NAME_MAX}
                    value={sessionNameInput}
                    onChange={(e) => setSessionNameInput(e.target.value)}
                    placeholder="Sesi 1 · Pagi"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Ruang Laboratorium <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={LIMITS.LAB_ROOM_MAX}
                    value={labRoomInput}
                    onChange={(e) => setLabRoomInput(e.target.value)}
                    placeholder="Lab Komputer & Sains MI"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Jam Mulai <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={startTimeInput}
                    onChange={(e) => setStartTimeInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Jam Selesai <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={endTimeInput}
                    onChange={(e) => setEndTimeInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Kuota Per Hari (Siswa)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={LIMITS.LAB_SESSION_QUOTA_MAX}
                    required
                    value={quotaInput}
                    onChange={(e) => setQuotaInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Urutan Tampil
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    required
                    value={orderNoInput}
                    onChange={(e) => setOrderNoInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#111C18] mb-1">
                    Keterangan Sesi
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.LAB_SESSION_DESC_MAX}
                    value={descriptionInput}
                    onChange={(e) => setDescriptionInput(e.target.value)}
                    placeholder="Keterangan peruntukan praktikum sesi ini"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#111C18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActiveInput}
                    onChange={(e) => setIsActiveInput(e.target.checked)}
                    className="rounded border-[#D4CFC2]"
                  />
                  <span>Sesi Aktif (Dapat dipilih oleh siswa)</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSessionFormOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingSession}
                    className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                  >
                    {savingSession ? 'Menyimpan...' : 'Simpan Sesi'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {effectiveSessions.map((session) => {
              const occupiedToday = todayQuotaSummary.activeOnDate.filter(
                (r) => r.sessionId === session.id
              ).length;
              const isPersisted = labSessions.some((s) => s.id === session.id);

              return (
                <div
                  key={session.id}
                  className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono text-[#5C6660]">
                          Urutan #{session.orderNo}
                        </span>
                        <h4 className="font-display text-base font-bold text-[#111C18]">
                          {session.sessionName}
                        </h4>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                          session.isActive
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-300'
                        }`}
                      >
                        {session.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>

                    <p className="text-xs font-mono tabular-nums font-semibold text-[#064E3B] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatLabSessionTimeRange(session.startTime, session.endTime)}</span>
                    </p>
                    <p className="text-xs text-[#4A5550] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#5C6660]" />
                      <span>{session.labRoom}</span>
                    </p>
                    <p className="text-xs text-[#4A5550] flex items-center gap-1.5 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5 text-[#5C6660]" />
                      <span>
                        Kuota: <strong>{session.quota}</strong>/hari · Terisi hari ini: {occupiedToday}
                      </span>
                    </p>
                    {session.description && (
                      <p className="text-xs text-[#5C6660] pt-1">{session.description}</p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#EAE6DB] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditSessionForm(session)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#064E3B]" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSessionActive(session)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
                      >
                        {session.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </div>

                    {isPersisted &&
                      (confirmDeleteSessionId === session.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingSessionId === session.id}
                            onClick={() => void handleDeleteSession(session.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            {deletingSessionId === session.id ? '...' : 'Hapus'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSessionId(null)}
                            className="px-2 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSessionId(session.id)}
                          title="Hapus sesi"
                          className="p-1.5 rounded-lg border border-[#DDD9CE] bg-white text-[#5C6660] hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
