import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { MessageSquare, Send, CheckCircle2, Clock, XCircle, FileText, Users, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { todayIsoDate } from '../lib/validation';
import { AttendancePermitRequestRecord, ClassChatMessageRecord } from '../types/chatAndPermit';
import { SchoolClass, StudentRecord } from '../types/school';
import { reviewParentPermitRequest, sendClassChatMessage, submitParentPermitRequest } from '../services/chatAndPermitService';

export function ClassChatAndPermitView({
  classes,
  students,
  canTeach,
  isAdmin,
  isParentOrStudent,
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  canTeach: boolean;
  isAdmin: boolean;
  isParentOrStudent: boolean;
}) {
  const { firebaseUser, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<'chat' | 'permits'>('chat');

  // Chat state
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [messages, setMessages] = useState<ClassChatMessageRecord[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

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

  // Subscribe to class chat messages for selectedClassId
  useEffect(() => {
    if (!selectedClassId) {
      setMessages([]);
      return;
    }

    const q = query(collection(db, 'classChatMessages'), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...(d.data() as ClassChatMessageRecord), id: d.id }))
          .filter((m) => m.classId === selectedClassId);
        setMessages(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'classChatMessages')
    );

    return () => unsub();
  }, [selectedClassId]);

  // Subscribe to attendance permit requests
  useEffect(() => {
    const q = query(collection(db, 'attendancePermitRequests'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => ({ ...(d.data() as AttendancePermitRequestRecord), id: d.id }));
        if (isAdmin || canTeach) {
          setPermits(rows);
        } else if (profile) {
          setPermits(rows.filter((p) => p.parentUid === profile.uid));
        } else {
          setPermits([]);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'attendancePermitRequests')
    );

    return () => unsub();
  }, [isAdmin, canTeach, profile]);

  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeTab]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMsg = chatInput.trim();
    if (!cleanMsg || !firebaseUser || !profile || !activeClass) return;

    setSendingChat(true);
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
    } catch {
      // ignore
    } finally {
      setSendingChat(false);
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
    if (!permitReason.trim()) {
      setPermitFeedback({ type: 'error', text: 'Sertakan alasan izin atau sakit.' });
      return;
    }

    setSubmittingPermit(true);
    setPermitFeedback(null);
    try {
      await submitParentPermitRequest({
        student: targetStudent,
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
    try {
      await reviewParentPermitRequest({
        permit,
        approvalStatus,
        reviewerUid: firebaseUser.uid,
        reviewerName: profile.displayName || 'Guru / Admin',
      });
    } catch {
      // ignore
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

        <div className="flex items-center gap-2">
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
            <span>Pengajuan Izin / Sakit ({permits.length})</span>
          </button>
        </div>
      </div>

      {permitFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
            permitFeedback.type === 'success'
              ? 'bg-[#E4EFE9] border-[#B8D5C6] text-[#064E3B]'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {permitFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{permitFeedback.text}</span>
        </div>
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
                <p className="text-xs text-[#5C6660] py-6 text-center">Belum ada kelas terdaftar.</p>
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
          <div className="lg:col-span-8 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden flex flex-col h-[560px]">
            {/* Chat Room Header */}
            <div className="px-5 py-3.5 bg-[#F5F3EC] border-b border-[#EAE6DB] flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-[#111C18]">
                  Grup Diskusi Ruang Guru &amp; Wali Kelas — Kelas {activeClass?.name || '-'}
                </h3>
                <p className="text-xs text-[#5C6660]">
                  Obrolan terpadu antara Guru, Wali Kelas, dan Orang Tua Siswa Kelas {activeClass?.name || '-'}.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#064E3B] text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-[#064E3B] animate-pulse" />
                Live Chat
              </span>
            </div>

            {/* Messages Scroll Area */}
            <div className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-[#FAFAF7]">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#5C6660]">
                  <MessageSquare className="w-10 h-10 text-[#D4A74A] mb-2" />
                  <p className="text-sm font-semibold text-[#111C18]">Belum ada pesan di grup Kelas {activeClass?.name || '-'}</p>
                  <p className="text-xs text-[#6B7280] mt-1 max-w-sm">
                    Mulai diskusi atau koordinasi pembelajaran bersama guru dan wali murid kelas ini.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMe = msg.senderUid === firebaseUser?.uid;
                  return (
                    <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#5C6660] mb-1 px-1">
                        <span className="font-semibold text-[#111C18]">{msg.senderName}</span>
                        <span className="px-1.5 py-0.2 rounded bg-[#EAE6DB] text-[10px] font-medium capitalize text-[#3A4540]">
                          {msg.senderRole}
                        </span>
                      </div>
                      <div
                        className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-xs ${
                          isMe
                            ? 'bg-[#064E3B] text-[#FAF8F2] rounded-tr-xs'
                            : 'bg-white text-[#111C18] border border-[#D4CFC2] rounded-tl-xs'
                        }`}
                      >
                        {msg.message}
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
                Orang tua dapat mengajukan izin/sakit secara online; setelah disetujui wali kelas, absensi harian akan otomatis terupdate.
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
                  {permits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-[#5C6660]">
                        Belum ada pengajuan izin atau sakit tercatat.
                      </td>
                    </tr>
                  ) : (
                    permits.map((p, idx) => (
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
