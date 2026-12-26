import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  FileText,
  MessageSquare,
  Send,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { todayIsoDate } from '../lib/validation';
import { AttendancePermitRequestRecord, ClassChatMessageRecord } from '../types/chatAndPermit';
import { PublicProfile, SchoolClass, StudentRecord } from '../types/school';
import { StudentChatGroupsView } from './StudentChatGroupsView';
import {
  getBrowserNotificationPermission,
  isExternalNotifEnabled,
  isExternalSoundEnabled,
  playNotificationChime,
  requestBrowserNotificationPermission,
  setExternalNotifEnabled,
  setExternalSoundEnabled,
  showExternalSystemNotification,
} from '../utils/externalNotifications';
import { detectIndonesiaHoliday } from '../utils/indonesiaHolidays';
import {
  clearClassChatMessages,
  deleteClassChatMessage,
  reviewParentPermitRequest,
  sendClassChatMessage,
  submitParentPermitRequest,
} from '../services/chatAndPermitService';

export function ClassChatAndPermitView({
  classes,
  students,
  publicProfiles = [],
  canTeach,
  isAdmin,
  isParentOrStudent,
  initialSubtab = 'chat',
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  publicProfiles?: PublicProfile[];
  canTeach: boolean;
  isAdmin: boolean;
  isParentOrStudent: boolean;
  initialSubtab?: 'chat' | 'permits' | 'student_groups';
}) {
  const { firebaseUser, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<'chat' | 'permits' | 'student_groups'>(initialSubtab);

  useEffect(() => {
    setActiveTab(initialSubtab);
  }, [initialSubtab]);

  // Chat state
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [messages, setMessages] = useState<ClassChatMessageRecord[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // External notification quick state
  const [notifPerm, setNotifPerm] = useState(() => getBrowserNotificationPermission());
  const [externalEnabled, setExternalEnabled] = useState(() => isExternalNotifEnabled());
  const [soundEnabled, setSoundEnabled] = useState(() => isExternalSoundEnabled());

  // Permit state
  const [permits, setPermits] = useState<AttendancePermitRequestRecord[]>([]);
  const [showPermitModal, setShowPermitModal] = useState(false);
  const [permitStudentId, setPermitStudentId] = useState<string>('');
  const [permitDate, setPermitDate] = useState<string>(() => todayIsoDate());
  const [permitStatus, setPermitStatus] = useState<'Izin' | 'Sakit'>('Izin');
  const [permitReason, setPermitReason] = useState('');
  const [submittingPermit, setSubmittingPermit] = useState(false);
  const [permitFeedback, setPermitFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sync classes
  useEffect(() => {
    if (classes.length > 0 && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  useEffect(() => {
    setConfirmDeleteMsgId(null);
    setConfirmClearChat(false);
  }, [selectedClassId]);

  // For parent/student, determine linked student class
  const linkedStudents = useMemo(() => {
    if (!profile) return [];
    if (isAdmin || canTeach) return students;
    return students.filter((s) => s.studentUid === profile.uid || (profile.linkedStudentIds || []).includes(s.id));
  }, [students, profile, isAdmin, canTeach]);

  useEffect(() => {
    if (!permitStudentId && linkedStudents.length > 0) {
      setPermitStudentId(linkedStudents[0].id);
    }
  }, [linkedStudents, permitStudentId]);

  // Subscribe to class chat messages scoped to selectedClassId (avoids full collection scan & composite index)
  useEffect(() => {
    if (!selectedClassId) {
      setMessages([]);
      return;
    }

    const q = query(
      collection(db, 'classChatMessages'),
      where('classId', '==', selectedClassId),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...(d.data() as ClassChatMessageRecord), id: d.id }))
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
            if (ta !== tb) return ta - tb;
            return a.id.localeCompare(b.id);
          });
        setMessages(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'classChatMessages')
    );

    return () => unsub();
  }, [selectedClassId]);

  // Subscribe to attendance permit requests (scoped by role to satisfy security rules)
  useEffect(() => {
    if (!firebaseUser || !profile) {
      setPermits([]);
      return;
    }
    const uid = firebaseUser.uid;
    const queries =
      isAdmin || canTeach
        ? [collection(db, 'attendancePermitRequests')]
        : [
            query(collection(db, 'attendancePermitRequests'), where('parentUid', '==', uid)),
            query(collection(db, 'attendancePermitRequests'), where('studentUid', '==', uid)),
          ];

    const buckets = new Map<number, AttendancePermitRequestRecord[]>();
    const sortDesc = (rows: AttendancePermitRequestRecord[]) =>
      [...rows].sort((a, b) => {
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        if (tb !== ta) return tb - ta;
        return (b.date || '').localeCompare(a.date || '');
      });

    const unsubs = queries.map((qRef, idx) =>
      onSnapshot(
        qRef,
        (snap) => {
          buckets.set(
            idx,
            snap.docs.map((d) => ({ ...(d.data() as AttendancePermitRequestRecord), id: d.id }))
          );
          const merged = new Map<string, AttendancePermitRequestRecord>();
          for (const rows of buckets.values()) {
            for (const row of rows) {
              merged.set(row.id, row);
            }
          }
          setPermits(sortDesc(Array.from(merged.values())));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'attendancePermitRequests')
      )
    );

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [firebaseUser, isAdmin, canTeach, profile]);

  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeTab]);

  const allowedClassIdsSet = useMemo(() => new Set(classes.map((c) => c.id)), [classes]);

  const visiblePermits = useMemo(() => {
    if (isAdmin || isParentOrStudent) return permits;
    if (canTeach) {
      return permits.filter((p) => allowedClassIdsSet.has(p.classId));
    }
    return permits;
  }, [permits, isAdmin, isParentOrStudent, canTeach, allowedClassIdsSet]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const canModerateActiveClass = useMemo(() => {
    if (isAdmin) return true;
    if (!canTeach || !activeClass || !firebaseUser) return false;
    return (
      activeClass.homeroomTeacherUid === firebaseUser.uid ||
      (profile?.classIds || []).includes(activeClass.id)
    );
  }, [isAdmin, canTeach, activeClass, firebaseUser, profile?.classIds]);

  const permitHolidayInfo = useMemo(
    () => detectIndonesiaHoliday(permitDate),
    [permitDate]
  );

  const handleEnableChatNotif = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      setExternalEnabled(true);
      await showExternalSystemNotification({
        title: '💬 Notifikasi Obrolan Grup Aktif',
        message: 'Pesan baru di Grup Ruang Guru & perizinan akan muncul di luar aplikasi.',
        url: '/?tab=ruang_guru_chat',
        soundKind: 'default',
      });
      setPermitFeedback({
        type: 'success',
        text: 'Notifikasi luar aplikasi aktif! Pesan grup & pengajuan izin baru akan muncul di perangkat Anda.',
      });
    } else if (res === 'denied') {
      setPermitFeedback({
        type: 'error',
        text: 'Izin notifikasi ditolak browser. Aktifkan melalui setelan izin situs di browser Anda.',
      });
    }
  };

  const handleToggleExternalChatNotif = () => {
    const next = !externalEnabled;
    setExternalEnabled(next);
    setExternalNotifEnabled(next);
    setPermitFeedback({
      type: 'success',
      text: next
        ? 'Notifikasi luar aplikasi untuk pesan grup & info diaktifkan.'
        : 'Popup notifikasi luar aplikasi dijeda sementara.',
    });
  };

  const handleToggleChatSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setExternalSoundEnabled(next);
    if (next) playNotificationChime('default');
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMsg = chatInput.trim();
    if (!cleanMsg || !firebaseUser || !profile || !activeClass) return;

    setSendingChat(true);
    setPermitFeedback(null);
    try {
      await sendClassChatMessage({
        classId: activeClass.id,
        className: activeClass.name,
        senderUid: firebaseUser.uid,
        senderName: profile.displayName || 'Pengguna',
        senderRole: (['admin', 'guru', 'siswa', 'orangtua'].includes(profile.role) ? profile.role : 'orangtua') as 'admin' | 'guru' | 'siswa' | 'orangtua',
        message: cleanMsg,
      });
      setChatInput('');
    } catch (err) {
      setPermitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pesan obrolan kelas.',
      });
    } finally {
      setSendingChat(false);
    }
  };

  const handleDeleteMessage = async (msg: ClassChatMessageRecord) => {
    if (!firebaseUser) return;
    const canDelete = isAdmin || msg.senderUid === firebaseUser.uid || canModerateActiveClass;
    if (!canDelete) return;

    setDeletingMsgId(msg.id);
    setPermitFeedback(null);
    try {
      await deleteClassChatMessage(msg.id);
      setConfirmDeleteMsgId(null);
    } catch (err) {
      setPermitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus pesan obrolan.',
      });
    } finally {
      setDeletingMsgId(null);
    }
  };

  const handleClearActiveChat = async () => {
    if (!canModerateActiveClass || messages.length === 0) return;
    setClearingChat(true);
    setPermitFeedback(null);
    try {
      const deletableIds = messages
        .filter((m) => isAdmin || canModerateActiveClass || m.senderUid === firebaseUser?.uid)
        .map((m) => m.id);
      const count = await clearClassChatMessages(deletableIds);
      setConfirmClearChat(false);
      setPermitFeedback({
        type: 'success',
        text: `${count} pesan pada obrolan Kelas ${activeClass?.name || ''} berhasil dihapus.`,
      });
    } catch (err) {
      setPermitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membersihkan obrolan kelas.',
      });
    } finally {
      setClearingChat(false);
    }
  };

  const handleSubmitPermit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    const targetStudent = students.find((s) => s.id === permitStudentId);
    if (!targetStudent) {
      setPermitFeedback({ type: 'error', text: 'Pilih siswa yang akan diajukan izin.' });
      return;
    }
    if (!permitReason.trim() || permitReason.trim().length < 3) {
      setPermitFeedback({ type: 'error', text: 'Kolom alasan izin atau sakit wajib diisi (minimal 3 karakter).' });
      return;
    }

    setSubmittingPermit(true);
    setPermitFeedback(null);
    try {
      await submitParentPermitRequest({
        student: targetStudent,
        studentUid: targetStudent.studentUid || (profile.role === 'siswa' ? firebaseUser.uid : ''),
        parentUid: firebaseUser.uid,
        parentName: profile.displayName || 'Orang Tua / Wali',
        date: permitDate,
        status: permitStatus,
        reason: permitReason,
      });
      setPermitFeedback({
        type: 'success',
        text: `Pengajuan ${permitStatus} untuk ${targetStudent.fullName} berhasil dikirim ke Wali Kelas.`,
      });
      setPermitReason('');
      setShowPermitModal(false);
    } catch (err) {
      setPermitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengajuan izin.',
      });
    } finally {
      setSubmittingPermit(false);
    }
  };

  const handleReviewPermit = async (permit: AttendancePermitRequestRecord, approvalStatus: 'Disetujui' | 'Ditolak') => {
    if (!firebaseUser || !profile || (!isAdmin && !canTeach)) return;
    setPermitFeedback(null);
    try {
      await reviewParentPermitRequest({
        permit,
        approvalStatus,
        reviewerUid: firebaseUser.uid,
        reviewerName: profile.displayName || 'Guru / Admin',
      });
      setPermitFeedback({
        type: 'success',
        text:
          approvalStatus === 'Disetujui'
            ? `Pengajuan ${permit.status} ${permit.studentName} disetujui, disinkronkan ke absensi, dan notifikasi dikirim ke siswa/orang tua.`
            : `Pengajuan ${permit.status} ${permit.studentName} ditolak dan notifikasi dikirim ke siswa/orang tua.`,
      });
    } catch (err) {
      setPermitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses verifikasi pengajuan izin.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EAE6DB] pb-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#111C18]">
            Ruang Guru &amp; Perizinan Kelas
          </h1>
          <p className="text-sm text-[#4A5550] mt-1">
            Grup chat khusus per rombongan belajar (Ruang Guru 1 Kelas) dan pengajuan izin/sakit otomatis dari orang tua siswa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#064E3B] text-[#FAF8F2]'
                : 'bg-[#FCFBF8] text-[#4A5550] border border-[#DDD9CE] hover:bg-[#F5F3EC]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Grup Chat Ruang Guru</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('permits')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'permits'
                ? 'bg-[#064E3B] text-[#FAF8F2]'
                : 'bg-[#FCFBF8] text-[#4A5550] border border-[#DDD9CE] hover:bg-[#F5F3EC]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Pengajuan Izin / Sakit ({visiblePermits.length})</span>
          </button>

          {(isAdmin || canTeach) && (
            <button
              type="button"
              onClick={() => setActiveTab('student_groups')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'student_groups'
                  ? 'bg-[#064E3B] text-[#FAF8F2]'
                  : 'bg-[#FCFBF8] text-[#4A5550] border border-[#DDD9CE] hover:bg-[#F5F3EC]'
              }`}
            >
              <Crown className="w-3.5 h-3.5 text-[#D4A74A]" />
              <span>Grup Siswa &amp; Ketua Kelas</span>
            </button>
          )}
        </div>
      </div>

      {permitFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start justify-between gap-2.5 ${
            permitFeedback.type === 'success'
              ? 'bg-[#E4EFE9] border-[#B8D5C6] text-[#064E3B]'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {permitFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{permitFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setPermitFeedback(null)}
            aria-label="Tutup pesan"
            className="text-current/70 hover:text-current cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeTab === 'student_groups' && (isAdmin || canTeach) && (
        <StudentChatGroupsView
          classes={classes}
          students={students}
          publicProfiles={publicProfiles}
          isAdmin={isAdmin}
          canTeach={canTeach}
          canManageClassLeader={isAdmin || canTeach}
        />
      )}

      {activeTab === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Class Room Selector Sidebar */}
          <div className="lg:col-span-4 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-semibold text-[#3A4540] uppercase tracking-wider">
              Pilih Grup Ruang Guru Kelas
            </h2>
            <div className="space-y-1.5 max-h-[480px] overflow-y-auto pr-1">
              {classes.length === 0 ? (
                <div className="py-6 px-3 text-center space-y-1.5">
                  <p className="text-xs font-semibold text-[#111C18]">Belum ada kelas yang ditugaskan.</p>
                  <p className="text-[11px] text-[#5C6660]">
                    Hubungi Administrator Madrasah untuk menautkan kelas ampu atau status Wali Kelas pada akun Anda.
                  </p>
                </div>
              ) : (
                classes.map((c) => {
                  const isSelected = c.id === selectedClassId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedClassId(c.id)}
                      className={`w-full text-left px-3.5 py-3 rounded-xl border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        isSelected
                          ? 'bg-[#064E3B] text-[#FAF8F2] border-[#064E3B]'
                          : 'bg-white text-[#111C18] border-[#D4CFC2] hover:bg-[#F5F3EC]'
                      }`}
                    >
                      <div>
                        <p className="font-semibold text-sm">Kelas {c.name}</p>
                        <p className={`text-xs mt-0.5 ${isSelected ? 'text-[#C6DDD4]' : 'text-[#5C6660]'}`}>
                          Wali Kelas: {c.homeroomTeacherName || 'Belum diatur'}
                        </p>
                      </div>
                      <Users className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#F3D88B]' : 'text-[#064E3B]'}`} />
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Chat Room Main Area */}
          <div className="lg:col-span-8 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden flex flex-col h-[580px]">
            {/* Chat Room Header */}
            <div className="px-5 py-3.5 bg-[#F5F3EC] border-b border-[#EAE6DB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-[#111C18]">
                  Grup Diskusi Ruang Guru &amp; Wali Kelas — Kelas {activeClass?.name || '-'}
                </h3>
                <p className="text-xs text-[#5C6660]">
                  Obrolan koordinasi antar Guru, Wali Kelas, dan Admin Madrasah Kelas {activeClass?.name || '-'}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleChatSound}
                  title={soundEnabled ? 'Suara notifikasi aktif' : 'Suara notifikasi senyap'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                    soundEnabled
                      ? 'bg-white border-[#D4CFC2] text-[#064E3B] hover:bg-[#FAF8F2]'
                      : 'bg-[#EAE6DB] border-[#D4CFC2] text-[#5C6660]'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span>{soundEnabled ? 'Suara' : 'Senyap'}</span>
                </button>

                {notifPerm === 'default' ? (
                  <button
                    type="button"
                    onClick={() => void handleEnableChatNotif()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                  >
                    <BellRing className="w-3.5 h-3.5 text-[#F3D88B]" />
                    <span>Aktifkan Notif Luar</span>
                  </button>
                ) : notifPerm === 'granted' ? (
                  <button
                    type="button"
                    onClick={handleToggleExternalChatNotif}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                      externalEnabled
                        ? 'bg-emerald-50 border-emerald-200 text-[#064E3B]'
                        : 'bg-[#EAE6DB] border-[#D4CFC2] text-[#5C6660]'
                    }`}
                  >
                    {externalEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                    <span>{externalEnabled ? 'Notif Luar Aktif' : 'Notif Dijeda'}</span>
                  </button>
                ) : null}

                {canModerateActiveClass && messages.length > 0 && !confirmClearChat && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Bersihkan</span>
                  </button>
                )}

                {confirmClearChat && (
                  <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 px-2 py-1 rounded-lg">
                    <span className="text-[11px] font-semibold text-red-800">Hapus semua?</span>
                    <button
                      type="button"
                      disabled={clearingChat}
                      onClick={() => void handleClearActiveChat()}
                      className="px-2 py-0.5 rounded bg-red-700 text-white text-[11px] font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-50"
                    >
                      {clearingChat ? '...' : 'Ya'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearChat(false)}
                      className="px-1.5 py-0.5 rounded bg-white border border-red-200 text-red-800 text-[11px] font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                )}

                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#064E3B] text-xs font-semibold">
                  <span className="w-2 h-2 rounded-full bg-[#064E3B] animate-pulse" />
                  Live Chat
                </span>
              </div>
            </div>

            {/* Messages Scroll Area */}
            <div className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-[#FAFAF7]">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#5C6660]">
                  <MessageSquare className="w-10 h-10 text-[#D4A74A] mb-2" />
                  <p className="text-sm font-semibold text-[#111C18]">Belum ada pesan di grup Kelas {activeClass?.name || '-'}</p>
                  <p className="text-xs text-[#6B7280] mt-1 max-w-sm">
                    Mulai diskusi atau koordinasi pembelajaran bersama guru dan wali kelas di rombel ini.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMe = msg.senderUid === firebaseUser?.uid;
                  const canDelete = isAdmin || isMe || canModerateActiveClass;
                  const isConfirming = confirmDeleteMsgId === msg.id;
                  const isDeleting = deletingMsgId === msg.id;
                  const timeLabel = msg.createdAt?.toDate
                    ? msg.createdAt.toDate().toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Baru saja';

                  return (
                    <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#5C6660] mb-1 px-1">
                        <span className="font-semibold text-[#111C18]">{msg.senderName}</span>
                        <span className="px-1.5 py-0.2 rounded bg-[#EAE6DB] text-[10px] font-medium capitalize text-[#3A4540]">
                          {msg.senderRole}
                        </span>
                        <span className="font-mono text-[10px] text-[#7A847E] tabular-nums">
                          {timeLabel}
                        </span>
                      </div>

                      <div className={`flex items-end gap-1.5 max-w-[88%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                        <div
                          className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-xs break-words ${
                            isMe
                              ? 'bg-[#064E3B] text-[#FAF8F2] rounded-tr-xs'
                              : 'bg-white text-[#111C18] border border-[#D4CFC2] rounded-tl-xs'
                          }`}
                        >
                          {msg.message}
                        </div>

                        {canDelete && (
                          <div className="shrink-0 flex items-center">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-1.5 py-1">
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => void handleDeleteMessage(msg)}
                                  title="Konfirmasi hapus pesan"
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-700 text-white text-[10px] font-semibold hover:bg-red-800 cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{isDeleting ? '...' : 'Hapus'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteMsgId(null)}
                                  title="Batal hapus"
                                  className="px-1.5 py-0.5 rounded bg-white border border-red-200 text-red-800 text-[10px] font-semibold hover:bg-red-100 cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMsgId(msg.id)}
                                title="Hapus pesan ini"
                                aria-label="Hapus pesan"
                                className="p-1.5 rounded-lg text-[#7A847E] hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Chat Input Bar */}
            <form onSubmit={handleSendChat} className="p-3 bg-white border-t border-[#EAE6DB] flex items-center gap-2">
              <input
                type="text"
                maxLength={1000}
                disabled={!activeClass || sendingChat}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Tulis pesan di Grup Kelas ${activeClass?.name || ''}...`}
                className="flex-1 px-4 py-2.5 rounded-xl border border-[#D4CFC2] bg-[#FCFBF8] text-sm text-[#111C18] focus:outline-none focus:ring-2 focus:ring-[#064E3B]/25 focus:border-[#064E3B]"
              />
              <button
                type="submit"
                disabled={!activeClass || !chatInput.trim() || sendingChat}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-sm font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>Kirim</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {activeTab === 'permits' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#111C18]">
                Daftar Pengajuan Izin &amp; Sakit Siswa
              </h2>
              <p className="text-xs text-[#5C6660]">
                Orang tua dapat mengajukan izin/sakit secara online; setelah disetujui wali kelas, pantau absensi siswa akan otomatis terupdate.
              </p>
            </div>

            {isParentOrStudent && linkedStudents.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPermitModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Ajukan Izin / Sakit Baru</span>
              </button>
            )}
          </div>

          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC] text-xs font-semibold text-[#4A5550]">
                    <th className="py-3 px-4 w-12">No</th>
                    <th className="py-3 px-4">Nama Siswa &amp; Kelas</th>
                    <th className="py-3 px-4">Tanggal &amp; Status</th>
                    <th className="py-3 px-4">Alasan / Keterangan</th>
                    <th className="py-3 px-4">Status Persetujuan</th>
                    <th className="py-3 px-4 text-right">Aksi Guru / Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {visiblePermits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-[#5C6660]">
                        Belum ada pengajuan izin atau sakit tercatat.
                      </td>
                    </tr>
                  ) : (
                    visiblePermits.map((p, idx) => (
                      <tr key={p.id} className="hover:bg-[#F5F3EC]/50 transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-[#5C6660] tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#111C18]">{p.studentName}</p>
                          <p className="text-xs font-mono text-[#5C6660] tabular-nums">
                            Kelas {p.className} · Oleh: {p.parentName}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-xs font-semibold text-[#111C18] tabular-nums">
                            {p.date}
                          </span>
                          <span
                            className={`ml-2 px-2 py-0.5 rounded text-xs font-bold ${
                              p.status === 'Izin' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#3A4540] max-w-xs truncate">
                          {p.reason}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold">
                          {p.approvalStatus === 'Disetujui' ? (
                            <span className="inline-flex items-center gap-1 text-[#064E3B]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Disetujui ({p.reviewedByName || 'Guru'})
                            </span>
                          ) : p.approvalStatus === 'Ditolak' ? (
                            <span className="inline-flex items-center gap-1 text-red-700">
                              <XCircle className="w-3.5 h-3.5" /> Ditolak
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700">
                              <Clock className="w-3.5 h-3.5" /> Menunggu Review
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {(isAdmin || canTeach) && p.approvalStatus === 'Menunggu' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleReviewPermit(p, 'Disetujui')}
                                className="px-2.5 py-1 rounded bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                              >
                                Setujui &amp; Catat Absen
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReviewPermit(p, 'Ditolak')}
                                className="px-2.5 py-1 rounded bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#6B7280]">—</span>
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
      )}

      {/* Permit Submission Modal for Parents */}
      {showPermitModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl w-full max-w-lg p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#EAE6DB] pb-3">
              <h3 className="font-display text-lg font-bold text-[#111C18]">
                Form Pengajuan Izin / Sakit Siswa
              </h3>
              <button
                type="button"
                onClick={() => setShowPermitModal(false)}
                className="text-[#5C6660] hover:text-[#111C18] text-sm font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleSubmitPermit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Pilih Anak / Siswa
                </label>
                <select
                  value={permitStudentId}
                  onChange={(e) => setPermitStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                >
                  {linkedStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} (Kelas {s.className})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Tanggal Tidak Masuk
                  </label>
                  <input
                    type="date"
                    value={permitDate}
                    onChange={(e) => setPermitDate(e.target.value || todayIsoDate())}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] font-mono tabular-nums"
                  />
                  {permitHolidayInfo.isHoliday && (
                    <p className="text-[11px] text-amber-800 font-medium mt-1">
                      Tanggal ini terdeteksi libur ({permitHolidayInfo.title}).
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                    Keterangan
                  </label>
                  <select
                    value={permitStatus}
                    onChange={(e) => setPermitStatus(e.target.value as 'Izin' | 'Sakit')}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                  >
                    <option value="Izin">Izin (Keperluan Lain)</option>
                    <option value="Sakit">Sakit</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3A4540] mb-1">
                  Alasan / Keterangan Lengkap
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={permitReason}
                  onChange={(e) => setPermitReason(e.target.value)}
                  placeholder="Tuliskan alasan izin atau sakit secara jelas..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18]"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setShowPermitModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingPermit || !permitReason.trim()}
                  className="px-4 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                >
                  {submittingPermit ? 'Mengirim...' : 'Kirim Pengajuan Izin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
