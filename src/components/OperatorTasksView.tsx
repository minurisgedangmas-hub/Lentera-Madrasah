import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Edit3,
  Music,
  Plus,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { LIMITS, todayIsoDate } from '../lib/validation';
import {
  deleteOperatorTask,
  saveOperatorTask,
  updateOperatorTaskReminder,
  updateOperatorTaskStatus,
} from '../services/operatorTaskService';
import { OperatorTaskRecord, OperatorTaskStatus } from '../types/school';
import {
  getBrowserNotificationPermission,
  isExternalSoundEnabled,
  requestBrowserNotificationPermission,
  setExternalSoundEnabled,
} from '../utils/externalNotifications';
import { triggerTestOperatorAlarm } from './OperatorTaskAlarmMonitor';

interface OperatorTasksViewProps {
  tasks: OperatorTaskRecord[];
  madrasahName?: string;
  onOpenRingtoneSettings?: () => void;
}

type StatusFilter = 'semua' | OperatorTaskStatus | 'pengingat';
type SortOption = 'deadline_asc' | 'terbaru' | 'status' | 'nama';

const STATUS_OPTIONS: OperatorTaskStatus[] = [
  'Belum',
  'Sedang Dikerjakan',
  'Selesai',
];

const STATUS_ORDER: Record<OperatorTaskStatus, number> = {
  Belum: 0,
  'Sedang Dikerjakan': 1,
  Selesai: 2,
};

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const SHORT_DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function parseIsoDateLocal(dateStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(dateStr: string, deltaDays: number): string {
  const base = parseIsoDateLocal(dateStr) || new Date();
  base.setDate(base.getDate() + deltaDays);
  return formatIsoDateLocal(base);
}

function formatDisplayDate(dateStr: string): string {
  const dt = parseIsoDateLocal(dateStr);
  if (!dt) return dateStr || '-';
  return `${SHORT_DAYS_ID[dt.getDay()]}, ${dt.getDate()} ${SHORT_MONTHS_ID[dt.getMonth()]} ${dt.getFullYear()}`;
}

function getDeadlineDaysDiff(deadlineDate: string, todayStr: string): number | null {
  const target = parseIsoDateLocal(deadlineDate);
  const today = parseIsoDateLocal(todayStr);
  if (!target || !today) return null;
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((target.getTime() - today.getTime()) / msPerDay);
}

function getNowMinutes(): { date: string; time: string } {
  const now = new Date();
  const date = formatIsoDateLocal(now);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return { date, time: `${hh}:${mm}` };
}

function isReminderDue(task: OperatorTaskRecord, nowInfo: { date: string; time: string }): boolean {
  if (!task.reminderEnabled || task.status === 'Selesai') return false;
  const effectiveDate = task.reminderDate || task.deadlineDate;
  const effectiveTime = task.reminderTime || '08:00';
  if (!effectiveDate) return false;
  if (effectiveDate < nowInfo.date) return true;
  if (effectiveDate === nowInfo.date && effectiveTime <= nowInfo.time) return true;
  return false;
}

function isDeadlineUrgent(task: OperatorTaskRecord, todayStr: string): boolean {
  if (task.status === 'Selesai') return false;
  const diff = getDeadlineDaysDiff(task.deadlineDate, todayStr);
  return diff !== null && diff <= 1;
}

function getStatusSelectClass(status: OperatorTaskStatus): string {
  if (status === 'Selesai') {
    return 'bg-[#ECF6F1] border-[#B7DEC9] text-[#064E3B] focus:ring-[#064E3B]/20';
  }
  if (status === 'Sedang Dikerjakan') {
    return 'bg-[#FEF7E8] border-[#ECCE8A] text-[#8A5A0A] focus:ring-amber-500/20';
  }
  return 'bg-[#FDF1F1] border-[#EBC0C0] text-[#9A2525] focus:ring-rose-500/20';
}

function getDeadlineBadge(
  task: OperatorTaskRecord,
  todayStr: string
): { label: string; className: string } | null {
  if (task.status === 'Selesai') {
    return {
      label: 'Tuntas',
      className: 'text-[#064E3B] font-semibold',
    };
  }
  const diff = getDeadlineDaysDiff(task.deadlineDate, todayStr);
  if (diff === null) return null;
  if (diff < 0) {
    return {
      label: `Terlewat ${Math.abs(diff)} hr`,
      className: 'text-rose-700 font-semibold',
    };
  }
  if (diff === 0) {
    return {
      label: 'Hari Ini',
      className: 'text-amber-800 font-semibold',
    };
  }
  if (diff <= 3) {
    return {
      label: `H-${diff}`,
      className: 'text-orange-700 font-semibold',
    };
  }
  return {
    label: `${diff} hr lagi`,
    className: 'text-slate-500 font-medium',
  };
}

interface TaskFormState {
  id?: string;
  title: string;
  notes: string;
  deadlineDate: string;
  status: OperatorTaskStatus;
  reminderEnabled: boolean;
  reminderDate: string;
  reminderTime: string;
}

function createDefaultForm(): TaskFormState {
  const today = todayIsoDate();
  const defaultDeadline = addDaysIso(today, 3);
  return {
    title: '',
    notes: '',
    deadlineDate: defaultDeadline,
    status: 'Belum',
    reminderEnabled: true,
    reminderDate: addDaysIso(defaultDeadline, -1),
    reminderTime: '08:00',
  };
}

export function OperatorTasksView({
  tasks,
  madrasahName,
  onOpenRingtoneSettings,
}: OperatorTasksViewProps) {
  const { firebaseUser, profile } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('semua');
  const [sortBy, setSortBy] = useState<SortOption>('deadline_asc');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TaskFormState>(createDefaultForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [busyTaskIds, setBusyTaskIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedTaskId, setCopiedTaskId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const [nowInfo, setNowInfo] = useState(getNowMinutes);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationPermission()
  );
  const [alarmSoundOn, setAlarmSoundOn] = useState<boolean>(() => isExternalSoundEnabled());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowInfo(getNowMinutes());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const dueTasks = useMemo(
    () => tasks.filter((task) => isReminderDue(task, nowInfo)),
    [tasks, nowInfo]
  );

  const handleToggleAlarmSound = () => {
    const next = !alarmSoundOn;
    setAlarmSoundOn(next);
    setExternalSoundEnabled(next);
    setFeedback({
      type: 'success',
      message: next
        ? 'Nada dering alarm pengingat diaktifkan.'
        : 'Nada dering alarm pengingat dimatikan.',
    });
  };

  const stats = useMemo(() => {
    let belum = 0;
    let dikerjakan = 0;
    let selesai = 0;
    let pengingatAktif = 0;
    for (const task of tasks) {
      if (task.status === 'Belum') belum += 1;
      else if (task.status === 'Sedang Dikerjakan') dikerjakan += 1;
      else if (task.status === 'Selesai') selesai += 1;
      if (task.reminderEnabled && task.status !== 'Selesai') pengingatAktif += 1;
    }
    return {
      total: tasks.length,
      belum,
      dikerjakan,
      selesai,
      pengingatAktif,
      jatuhTempo: dueTasks.length,
    };
  }, [tasks, dueTasks.length]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((task) => {
      if (statusFilter === 'pengingat') {
        if (task.status === 'Selesai') return false;
        if (!task.reminderEnabled && !isDeadlineUrgent(task, nowInfo.date)) return false;
      } else if (statusFilter !== 'semua' && task.status !== statusFilter) {
        return false;
      }

      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        (task.notes || '').toLowerCase().includes(q) ||
        task.deadlineDate.includes(q) ||
        task.status.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'nama') {
        return a.title.localeCompare(b.title, 'id');
      }
      if (sortBy === 'status') {
        const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        if (diff !== 0) return diff;
        return a.deadlineDate.localeCompare(b.deadlineDate);
      }
      if (sortBy === 'terbaru') {
        const aMs = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const bMs = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return bMs - aMs;
      }
      // Default: deadline_asc, with completed tasks pushed below incomplete ones
      const aDone = a.status === 'Selesai' ? 1 : 0;
      const bDone = b.status === 'Selesai' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const dDiff = a.deadlineDate.localeCompare(b.deadlineDate);
      if (dDiff !== 0) return dDiff;
      return a.title.localeCompare(b.title, 'id');
    });
    return sorted;
  }, [tasks, searchQuery, statusFilter, sortBy, nowInfo.date]);

  const openCreateModal = () => {
    setForm(createDefaultForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (task: OperatorTaskRecord) => {
    setForm({
      id: task.id,
      title: task.title,
      notes: task.notes || '',
      deadlineDate: task.deadlineDate,
      status: task.status,
      reminderEnabled: task.reminderEnabled,
      reminderDate: task.reminderDate || task.deadlineDate,
      reminderTime: task.reminderTime || '08:00',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const applyReminderPreset = (daysBefore: number) => {
    const base = form.deadlineDate || todayIsoDate();
    setForm((prev) => ({
      ...prev,
      reminderEnabled: true,
      reminderDate: addDaysIso(base, -daysBefore),
      reminderTime: prev.reminderTime || '08:00',
    }));
  };

  const handleSaveTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (form.title.trim().length < 2) {
      setFormError('Nama tugas wajib diisi (minimal 2 karakter).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.deadlineDate)) {
      setFormError('Tanggal deadline tidak valid.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await saveOperatorTask(
        {
          id: form.id,
          title: form.title,
          notes: form.notes,
          deadlineDate: form.deadlineDate,
          status: form.status,
          reminderEnabled: form.reminderEnabled,
          reminderDate: form.reminderEnabled ? form.reminderDate || form.deadlineDate : '',
          reminderTime: form.reminderEnabled ? form.reminderTime || '08:00' : '',
        },
        firebaseUser.uid,
        profile?.displayName || firebaseUser.displayName || 'Admin'
      );
      setModalOpen(false);
      setFeedback({
        type: 'success',
        message: form.id ? 'Tugas operator berhasil diperbarui.' : 'Tugas operator baru berhasil ditambahkan.',
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan tugas operator.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (task: OperatorTaskRecord, nextStatus: OperatorTaskStatus) => {
    if (task.status === nextStatus) return;
    setBusyTaskIds((prev) => ({ ...prev, [task.id]: true }));
    try {
      await updateOperatorTaskStatus(task.id, nextStatus);
      setFeedback({
        type: 'success',
        message: `Status "${task.title}" diubah menjadi ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memperbarui status tugas.',
      });
    } finally {
      setBusyTaskIds((prev) => ({ ...prev, [task.id]: false }));
    }
  };

  const handleToggleReminder = async (task: OperatorTaskRecord) => {
    setBusyTaskIds((prev) => ({ ...prev, [task.id]: true }));
    try {
      const nextEnabled = !task.reminderEnabled;
      await updateOperatorTaskReminder(task.id, {
        reminderEnabled: nextEnabled,
        reminderDate: task.reminderDate || task.deadlineDate,
        reminderTime: task.reminderTime || '08:00',
        fallbackDeadlineDate: task.deadlineDate,
      });
      setFeedback({
        type: 'success',
        message: nextEnabled
          ? `Pengingat untuk "${task.title}" diaktifkan.`
          : `Pengingat untuk "${task.title}" dinonaktifkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengubah pengingat tugas.',
      });
    } finally {
      setBusyTaskIds((prev) => ({ ...prev, [task.id]: false }));
    }
  };

  const handleDeleteTask = async (task: OperatorTaskRecord) => {
    setBusyTaskIds((prev) => ({ ...prev, [task.id]: true }));
    try {
      await deleteOperatorTask(task.id);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        message: `Tugas "${task.title}" berhasil dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menghapus tugas.',
      });
    } finally {
      setBusyTaskIds((prev) => ({ ...prev, [task.id]: false }));
    }
  };

  const handleCopyReminder = async (task: OperatorTaskRecord) => {
    const reminderInfo = task.reminderEnabled
      ? `${formatDisplayDate(task.reminderDate || task.deadlineDate)} pukul ${task.reminderTime || '08:00'}`
      : 'Tidak aktif';
    const text = [
      `*Pengingat Tugas Operator*`,
      madrasahName ? `Madrasah: ${madrasahName}` : '',
      `Tugas: ${task.title}`,
      task.notes ? `Catatan: ${task.notes}` : '',
      `Deadline: ${formatDisplayDate(task.deadlineDate)}`,
      `Status: ${task.status}`,
      `Pengingat: ${reminderInfo}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedTaskId(task.id);
      setFeedback({
        type: 'success',
        message: 'Teks pengingat disalin. Siap ditempel ke WhatsApp.',
      });
      window.setTimeout(() => {
        setCopiedTaskId((curr) => (curr === task.id ? null : curr));
      }, 2000);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Tidak dapat menyalin teks ke clipboard di peramban ini.',
      });
    }
  };

  const handleEnableBrowserNotif = async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      setFeedback({
        type: 'success',
        message: 'Notifikasi pengingat peramban berhasil diaktifkan.',
      });
    } else if (perm === 'denied') {
      setFeedback({
        type: 'error',
        message: 'Izin notifikasi ditolak di peramban. Pengingat tetap tampil di halaman ini.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Executive Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-[#062C21] bg-madrasah-lattice-dark border border-[#144D3C] text-[#F8F6F0] p-5 sm:p-6 shadow-sm">
        <div className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-[#F3D88B] text-xs font-semibold tracking-wide uppercase">
              <ClipboardCheck className="w-4 h-4" />
              <span>Tata Usaha &amp; Operator Madrasah</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              List Kerjaan Operator
            </h1>
            <p className="text-sm text-[#CDE4DB]">
              Kelola daftar tugas operator lengkap dengan tanggal deadline, status pengerjaan
              (Belum, Sedang Dikerjakan, Selesai), dan pengingat otomatis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleAlarmSound}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                alarmSoundOn
                  ? 'border-[#2B6E59] bg-[#0B4333]/90 text-[#E6F1EC] hover:bg-[#105340]'
                  : 'border-rose-400/50 bg-rose-950/50 text-rose-200 hover:bg-rose-900/50'
              }`}
              title="Aktifkan/matikan nada dering alarm"
            >
              {alarmSoundOn ? (
                <Volume2 className="w-4 h-4 text-[#F3D88B]" />
              ) : (
                <VolumeX className="w-4 h-4 text-rose-300" />
              )}
              <span>{alarmSoundOn ? 'Dering' : 'Senyap'}</span>
            </button>
            <button
              type="button"
              onClick={() => triggerTestOperatorAlarm()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-[#2B6E59] bg-[#0B4333]/90 text-[#E6F1EC] hover:bg-[#105340] text-xs font-semibold transition-colors cursor-pointer"
            >
              <BellRing className="w-4 h-4 text-[#F3D88B]" />
              <span>Tes Alarm</span>
            </button>
            {onOpenRingtoneSettings && (
              <button
                type="button"
                onClick={onOpenRingtoneSettings}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-[#2B6E59] bg-[#0B4333]/90 text-[#F3D88B] hover:bg-[#105340] text-xs font-semibold transition-colors cursor-pointer"
                title="Pilih nada dering alarm dari penyimpanan HP atau Laptop"
              >
                <Music className="w-4 h-4" />
                <span>Nada Dering</span>
              </button>
            )}
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnableBrowserNotif}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-amber-300/70 bg-amber-500/20 text-[#F3D88B] hover:bg-amber-500/30 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                <span>Popup HP</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#D4A74A] hover:bg-[#E0B65C] text-[#062C21] text-xs sm:text-sm font-bold transition-colors shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Tugas</span>
            </button>
          </div>
        </div>
        {notifPermission === 'denied' && (
          <p className="relative mt-3 pt-3 border-t border-white/10 text-xs text-amber-200/95 leading-relaxed">
            Izin popup notifikasi di browser HP sedang diblokir. Aktifkan izin Notifikasi pada
            pengaturan situs browser agar popup juga muncul di bilah atas layar. Popup &amp; nada
            dering di dalam aplikasi tetap aktif.
          </p>
        )}
      </div>

      {/* Inline Feedback Toast */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
            aria-label="Tutup pesan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Due / Overdue Reminder Alert Strip */}
      {dueTasks.length > 0 && (
        <div className="rounded-2xl border border-[#ECCE8A] bg-[#FEF9EC] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#6B4605] font-semibold text-sm">
              <BellRing className="w-4 h-4 text-[#B4770E] shrink-0" />
              <span>{dueTasks.length} pengingat tugas telah jatuh tempo</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusFilter('pengingat')}
              className="text-xs font-semibold text-[#8A5A0A] underline underline-offset-2 hover:text-[#5B3A04] cursor-pointer"
            >
              Filter pengingat
            </button>
          </div>
          <div className="divide-y divide-[#F1DFAF]">
            {dueTasks.slice(0, 4).map((task) => {
              const badge = getDeadlineBadge(task, nowInfo.date);
              return (
                <div
                  key={task.id}
                  className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{task.title}</p>
                    <p className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                      {formatDisplayDate(task.deadlineDate)}
                      {badge ? ` · ${badge.label}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyTaskIds[task.id])}
                    onClick={() => handleStatusChange(task, 'Selesai')}
                    className="shrink-0 inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Selesai</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Unified Executive Summary Sheet */}
      {(() => {
        const completionPct =
          stats.total > 0 ? Math.round((stats.selesai / stats.total) * 100) : 0;
        return (
          <section className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl overflow-hidden">
            {/* Completion Progress Header */}
            <div className="px-4 sm:px-5 pt-4 pb-3.5 space-y-2.5">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-500">Progres penyelesaian</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {stats.total === 0
                      ? 'Belum ada tugas tercatat'
                      : `${stats.selesai} dari ${stats.total} tugas tuntas`}
                    <span aria-hidden="true" className="mx-1.5 text-slate-300">
                      ·
                    </span>
                    <span
                      className={`font-medium ${
                        stats.jatuhTempo > 0 ? 'text-amber-800' : 'text-slate-500'
                      }`}
                    >
                      {stats.jatuhTempo > 0
                        ? `${stats.jatuhTempo} jatuh tempo`
                        : `${stats.pengingatAktif} pengingat aktif`}
                    </span>
                  </p>
                </div>
                <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight text-[#064E3B] leading-none shrink-0">
                  {completionPct}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#EAE6DB] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#064E3B] transition-all duration-500 ease-out"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>

            {/* Balanced 4-Column Hairline Metrics (2x2 Mobile, 4x1 Desktop) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-[#EAE6DB] bg-[#FAF8F3]/70">
              <button
                type="button"
                onClick={() => setStatusFilter('semua')}
                className={`text-left px-4 sm:px-5 py-3 border-r border-b sm:border-b-0 border-[#EAE6DB] transition-colors cursor-pointer ${
                  statusFilter === 'semua' ? 'bg-[#F2EFE6]' : 'hover:bg-[#F5F2EA]'
                }`}
              >
                <p className="text-xs font-medium text-slate-500">Total tugas</p>
                <p className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-bold text-slate-900">
                  {stats.total}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('Belum')}
                className={`text-left px-4 sm:px-5 py-3 border-b sm:border-b-0 sm:border-r border-[#EAE6DB] transition-colors cursor-pointer ${
                  statusFilter === 'Belum' ? 'bg-[#FCF0F0]' : 'hover:bg-[#F5F2EA]'
                }`}
              >
                <p className="text-xs font-medium text-[#9A2525]">Belum</p>
                <p className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-bold text-[#9A2525]">
                  {stats.belum}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('Sedang Dikerjakan')}
                className={`text-left px-4 sm:px-5 py-3 border-r border-[#EAE6DB] transition-colors cursor-pointer ${
                  statusFilter === 'Sedang Dikerjakan' ? 'bg-[#FEF6E4]' : 'hover:bg-[#F5F2EA]'
                }`}
              >
                <p className="text-xs font-medium text-[#8A5A0A]">Dikerjakan</p>
                <p className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-bold text-[#8A5A0A]">
                  {stats.dikerjakan}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('Selesai')}
                className={`text-left px-4 sm:px-5 py-3 transition-colors cursor-pointer ${
                  statusFilter === 'Selesai' ? 'bg-[#ECF6F1]' : 'hover:bg-[#F5F2EA]'
                }`}
              >
                <p className="text-xs font-medium text-[#064E3B]">Selesai</p>
                <p className="mt-1 font-mono tabular-nums text-xl sm:text-2xl font-bold text-[#064E3B]">
                  {stats.selesai}
                </p>
              </button>
            </div>
          </section>
        );
      })()}

      {/* Main Task Register Card */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl overflow-hidden">
        {/* Compact Toolbar */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#EAE6DB] space-y-3">
          {/* Single-row Search + Sort */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari tugas atau catatan..."
                className="w-full h-10 pl-9 pr-8 rounded-xl border border-[#DDD9CE] bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/15 focus:border-[#064E3B]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <select
              id="operator-task-sort"
              aria-label="Urutkan daftar tugas"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-10 shrink-0 max-w-[145px] sm:max-w-none px-2.5 sm:px-3 rounded-xl border border-[#DDD9CE] bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/15 cursor-pointer"
            >
              <option value="deadline_asc">Deadline terdekat</option>
              <option value="terbaru">Terbaru</option>
              <option value="status">Status</option>
              <option value="nama">Nama (A–Z)</option>
            </select>
          </div>

          {/* Single-row Segmented Filter Tabs (horizontally scrollable on mobile) */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F2EFE8] overflow-x-auto">
            {(
              [
                { id: 'semua', label: 'Semua', count: stats.total },
                { id: 'Belum', label: 'Belum', count: stats.belum },
                { id: 'Sedang Dikerjakan', label: 'Dikerjakan', count: stats.dikerjakan },
                { id: 'Selesai', label: 'Selesai', count: stats.selesai },
                { id: 'pengingat', label: 'Pengingat', count: stats.jatuhTempo },
              ] as Array<{ id: StatusFilter; label: string; count: number }>
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-[#064E3B] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-[#064E3B]/80' : 'text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Empty State */}
        {filteredTasks.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F5F3EC] border border-[#DDD9CE] flex items-center justify-center text-[#064E3B]">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {tasks.length === 0
                ? 'Belum ada daftar kerjaan operator'
                : 'Tidak ada tugas yang sesuai filter'}
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              {tasks.length === 0
                ? 'Tambahkan pekerjaan operator lengkap dengan tanggal deadline dan pengingat otomatis.'
                : 'Ubah kata kunci pencarian atau pilih tab filter lain untuk melihat daftar tugas.'}
            </p>
            {tasks.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Tugas Pertama</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAF8F3] border-b border-[#EAE6DB] text-xs font-semibold text-slate-600">
                    <th className="py-3 px-5 w-14 text-center">No</th>
                    <th className="py-3 px-4 min-w-[240px]">Nama Tugas</th>
                    <th className="py-3 px-4 w-52">Tanggal Deadline</th>
                    <th className="py-3 px-4 w-48">Keterangan</th>
                    <th className="py-3 px-4 w-60">Pengingat</th>
                    <th className="py-3 px-5 w-32 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6DB]">
                  {filteredTasks.map((task, idx) => {
                    const isBusy = Boolean(busyTaskIds[task.id]);
                    const badge = getDeadlineBadge(task, nowInfo.date);
                    const dueNow = isReminderDue(task, nowInfo);
                    const isDeleting = confirmDeleteId === task.id;
                    const rowNo = String(idx + 1).padStart(2, '0');
                    return (
                      <tr
                        key={task.id}
                        className={`transition-colors ${
                          task.status === 'Selesai'
                            ? 'bg-[#F8FBF9]/60 hover:bg-[#F2F8F5]'
                            : dueNow
                            ? 'bg-[#FEF9EC]/60 hover:bg-[#FDF4DE]/80'
                            : 'bg-[#FCFBF8] hover:bg-[#F7F4EC]'
                        }`}
                      >
                        <td className="py-4 px-5 text-center font-mono tabular-nums text-xs font-semibold text-slate-400 align-top">
                          {rowNo}
                        </td>
                        <td className="py-4 px-4 align-top">
                          <p
                            className={`text-sm font-semibold leading-snug ${
                              task.status === 'Selesai'
                                ? 'line-through decoration-slate-300 text-slate-500'
                                : 'text-slate-900'
                            }`}
                          >
                            {task.title}
                          </p>
                          {task.notes && (
                            <p className="mt-1 text-xs text-slate-500 whitespace-pre-line line-clamp-2 leading-relaxed">
                              {task.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-4 px-4 align-top">
                          <p className="text-xs font-semibold text-slate-800 font-mono tabular-nums">
                            {formatDisplayDate(task.deadlineDate)}
                          </p>
                          {badge && (
                            <p className={`mt-0.5 text-xs ${badge.className}`}>{badge.label}</p>
                          )}
                        </td>
                        <td className="py-4 px-4 align-top">
                          <select
                            aria-label={`Keterangan untuk ${task.title}`}
                            value={task.status}
                            disabled={isBusy}
                            onChange={(e) =>
                              handleStatusChange(task, e.target.value as OperatorTaskStatus)
                            }
                            className={`w-full h-9 px-2.5 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-2 cursor-pointer disabled:opacity-60 ${getStatusSelectClass(
                              task.status
                            )}`}
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-4 px-4 align-top">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleReminder(task)}
                                className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                                  task.reminderEnabled
                                    ? dueNow
                                      ? 'text-amber-800'
                                      : 'text-[#064E3B]'
                                    : 'text-slate-400 hover:text-slate-600'
                                }`}
                                title={
                                  task.reminderEnabled
                                    ? 'Klik untuk menonaktifkan pengingat'
                                    : 'Klik untuk mengaktifkan pengingat'
                                }
                              >
                                {task.reminderEnabled ? (
                                  dueNow ? (
                                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                                  ) : (
                                    <Bell className="w-3.5 h-3.5 shrink-0" />
                                  )
                                ) : (
                                  <BellOff className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>
                                  {task.reminderEnabled
                                    ? task.status === 'Selesai'
                                      ? 'Selesai'
                                      : dueNow
                                      ? 'Jatuh tempo'
                                      : 'Aktif'
                                    : 'Nonaktif'}
                                </span>
                              </button>
                              {task.reminderEnabled && (
                                <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                                  {formatDisplayDate(task.reminderDate || task.deadlineDate)} ·{' '}
                                  {task.reminderTime || '08:00'}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyReminder(task)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-[#EAE6DB]/70 hover:text-[#064E3B] cursor-pointer shrink-0 transition-colors"
                              title="Salin teks pengingat (WhatsApp)"
                              aria-label="Salin teks pengingat"
                            >
                              {copiedTaskId === task.id ? (
                                <Check className="w-4 h-4 text-emerald-600" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-4 px-5 align-top text-right">
                          {isDeleting ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteTask(task)}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(task)}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-[#EAE6DB]/70 hover:text-[#064E3B] cursor-pointer transition-colors"
                                title="Edit tugas"
                                aria-label="Edit tugas"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(task.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer transition-colors"
                                title="Hapus tugas"
                                aria-label="Hapus tugas"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Editorial List (Zero Nested Boxes) */}
            <div className="md:hidden divide-y divide-[#EAE6DB]">
              {filteredTasks.map((task, idx) => {
                const isBusy = Boolean(busyTaskIds[task.id]);
                const badge = getDeadlineBadge(task, nowInfo.date);
                const dueNow = isReminderDue(task, nowInfo);
                const isDeleting = confirmDeleteId === task.id;
                const rowNo = String(idx + 1).padStart(2, '0');
                return (
                  <article
                    key={task.id}
                    className={`px-4 py-4 space-y-3 transition-colors ${
                      task.status === 'Selesai'
                        ? 'bg-[#F8FBF9]/70'
                        : dueNow
                        ? 'bg-[#FEF9EC]/75'
                        : 'bg-[#FCFBF8]'
                    }`}
                  >
                    {/* Header: Number + Title + Unboxed Deadline Meta */}
                    <div className="flex items-start gap-3">
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-400 pt-0.5 shrink-0">
                        {rowNo}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3
                          className={`text-[15px] font-semibold leading-snug ${
                            task.status === 'Selesai'
                              ? 'line-through decoration-slate-300 text-slate-500'
                              : 'text-slate-900'
                          }`}
                        >
                          {task.title}
                        </h3>
                        {task.notes && (
                          <p className="text-xs text-slate-500 whitespace-pre-line leading-relaxed">
                            {task.notes}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-0.5 text-xs">
                          <span className="font-mono tabular-nums text-slate-700 font-medium">
                            {formatDisplayDate(task.deadlineDate)}
                          </span>
                          {badge && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className={badge.className}>{badge.label}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Inline Status Select + Actions Bar */}
                    <div className="pl-7 flex items-center justify-between gap-2">
                      <select
                        id={`mobile-status-${task.id}`}
                        aria-label={`Keterangan untuk ${task.title}`}
                        value={task.status}
                        disabled={isBusy}
                        onChange={(e) =>
                          handleStatusChange(task, e.target.value as OperatorTaskStatus)
                        }
                        className={`h-9 min-w-[148px] max-w-[190px] flex-1 px-3 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-2 cursor-pointer disabled:opacity-60 ${getStatusSelectClass(
                          task.status
                        )}`}
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyReminder(task)}
                          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-[#EAE6DB]/70 hover:text-[#064E3B] cursor-pointer"
                          aria-label="Salin teks pengingat"
                        >
                          {copiedTaskId === task.id ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(task)}
                          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-[#EAE6DB]/70 hover:text-[#064E3B] cursor-pointer"
                          aria-label="Edit tugas"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {isDeleting ? (
                          <div className="inline-flex items-center gap-1 ml-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteTask(task)}
                              className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-8 px-2 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(task.id)}
                            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            aria-label="Hapus tugas"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Subtle Reminder Row */}
                    <div className="pl-7 pt-2 border-t border-[#EAE6DB]/70 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleReminder(task)}
                        className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer disabled:opacity-50 ${
                          task.reminderEnabled
                            ? dueNow
                              ? 'text-amber-800'
                              : 'text-[#064E3B]'
                            : 'text-slate-400 hover:text-slate-600'
                        }`}
                      >
                        {task.reminderEnabled ? (
                          dueNow ? (
                            <BellRing className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Bell className="w-3.5 h-3.5 shrink-0" />
                          )
                        ) : (
                          <BellOff className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="font-mono tabular-nums">
                          {task.reminderEnabled
                            ? `${formatDisplayDate(task.reminderDate || task.deadlineDate)} · ${task.reminderTime || '08:00'}`
                            : 'Pengingat nonaktif · Ketuk untuk aktifkan'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="operator-task-modal-title"
        >
          <div className="w-full max-w-lg bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 bg-[#062C21] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#F3D88B]" />
                <h2 id="operator-task-modal-title" className="text-base font-semibold">
                  {form.id ? 'Edit Tugas Operator' : 'Tambah Tugas Operator'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-white/75 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="task-title"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nama Tugas <span className="text-rose-600">*</span>
                </label>
                <input
                  id="task-title"
                  type="text"
                  required
                  maxLength={LIMITS.OPERATOR_TASK_TITLE_MAX}
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Contoh: Sinkronisasi EMIS semester genap"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                />
              </div>

              <div>
                <label
                  htmlFor="task-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Catatan / Rincian (Opsional)
                </label>
                <textarea
                  id="task-notes"
                  rows={2}
                  maxLength={LIMITS.OPERATOR_TASK_NOTES_MAX}
                  value={form.notes}
                  onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Contoh: Cek kembali NISN kelas 6 sebelum dikirim"
                  className="w-full px-3 py-2 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="task-deadline"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Tanggal Deadline <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="task-deadline"
                    type="date"
                    required
                    value={form.deadlineDate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        deadlineDate: e.target.value,
                        reminderDate: prev.reminderDate || e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#D4CFC2] bg-white text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="task-status"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Keterangan
                  </label>
                  <select
                    id="task-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        status: e.target.value as OperatorTaskStatus,
                      }))
                    }
                    className={`w-full px-3 py-2 rounded-xl border text-sm font-semibold focus:outline-none focus:ring-2 ${getStatusSelectClass(
                      form.status
                    )}`}
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Reminder Section */}
              <div className="rounded-xl border border-[#DDD9CE] bg-[#F5F3EC] p-3.5 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#064E3B]" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900">Aktifkan Pengingat</p>
                      <p className="text-[11px] text-slate-500">
                        Tampilkan peringatan otomatis &amp; suara saat waktu tiba
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.reminderEnabled}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        reminderEnabled: e.target.checked,
                        reminderDate: prev.reminderDate || prev.deadlineDate || todayIsoDate(),
                        reminderTime: prev.reminderTime || '08:00',
                      }))
                    }
                    className="w-4 h-4 accent-[#064E3B] cursor-pointer"
                  />
                </label>

                {form.reminderEnabled && (
                  <div className="space-y-2.5 pt-2 border-t border-[#DDD9CE]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-600 mr-1">
                        Pilih cepat:
                      </span>
                      {[
                        { label: 'Hari H', days: 0 },
                        { label: 'H-1', days: 1 },
                        { label: 'H-3', days: 3 },
                        { label: 'H-7', days: 7 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyReminderPreset(preset.days)}
                          className="px-2.5 py-1 rounded-lg border border-[#D4CFC2] bg-white hover:bg-[#064E3B] hover:text-white hover:border-[#064E3B] text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="task-reminder-date"
                          className="block text-[11px] font-semibold text-slate-600 mb-1"
                        >
                          Tanggal Pengingat
                        </label>
                        <input
                          id="task-reminder-date"
                          type="date"
                          value={form.reminderDate}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, reminderDate: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="task-reminder-time"
                          className="block text-[11px] font-semibold text-slate-600 mb-1"
                        >
                          Jam Pengingat
                        </label>
                        <input
                          id="task-reminder-time"
                          type="time"
                          value={form.reminderTime}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, reminderTime: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#D4CFC2] bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Menyimpan...' : form.id ? 'Simpan Perubahan' : 'Simpan Tugas'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
