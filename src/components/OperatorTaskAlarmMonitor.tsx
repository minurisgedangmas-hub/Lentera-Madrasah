import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { updateOperatorTaskStatus } from '../services/operatorTaskService';
import { OperatorTaskRecord } from '../types/school';
import {
  getBrowserNotificationPermission,
  isExternalSoundEnabled,
  requestBrowserNotificationPermission,
  showExternalSystemNotification,
  startReminderRingtone,
  stopReminderRingtone,
} from '../utils/externalNotifications';
import {
  snoozeServerOperatorTask,
  syncSwAndServerOperatorTasks,
} from '../utils/webPushClient';

interface OperatorTaskAlarmMonitorProps {
  tasks: OperatorTaskRecord[];
  onOpenTasks: () => void;
}

const DISMISSED_STORAGE_KEY = 'lentera_operator_alarm_dismissed_v1';
const SNOOZE_STORAGE_KEY = 'lentera_operator_alarm_snooze_v1';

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

function getNowLocal(): { date: string; time: string; ms: number } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}`, ms: now.getTime() };
}

function formatDateId(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '-';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return `${SHORT_DAYS_ID[dt.getDay()]}, ${dt.getDate()} ${SHORT_MONTHS_ID[dt.getMonth()]} ${dt.getFullYear()}`;
}

function buildReminderKey(task: OperatorTaskRecord): string {
  return `${task.id}::${task.reminderDate || task.deadlineDate}::${task.reminderTime || '08:00'}`;
}

function readJsonMap<T>(storage: Storage, key: string): Record<string, T> {
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(storage: Storage, key: string, map: Record<string, T>): void {
  try {
    const entries = Object.entries(map).slice(-200);
    storage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage failures
  }
}

function isTaskReminderDue(
  task: OperatorTaskRecord,
  nowInfo: { date: string; time: string }
): boolean {
  if (!task.reminderEnabled || task.status === 'Selesai') return false;
  const effectiveDate = task.reminderDate || task.deadlineDate;
  const effectiveTime = task.reminderTime || '08:00';
  if (!effectiveDate) return false;
  if (effectiveDate < nowInfo.date) return true;
  if (effectiveDate === nowInfo.date && effectiveTime <= nowInfo.time) return true;
  return false;
}

export function triggerTestOperatorAlarm(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('lentera:test-operator-alarm'));
}

interface ActiveAlarmState {
  isTest: boolean;
  tasks: OperatorTaskRecord[];
}

export function OperatorTaskAlarmMonitor({
  tasks,
  onOpenTasks,
}: OperatorTaskAlarmMonitorProps) {
  const [alarm, setAlarm] = useState<ActiveAlarmState | null>(null);
  const [ringing, setRinging] = useState(false);
  const [markingDoneId, setMarkingDoneId] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationPermission()
  );
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  const alarmOpenRef = useRef(false);
  alarmOpenRef.current = Boolean(alarm);

  const stopSound = useCallback(() => {
    stopReminderRingtone();
    setRinging(false);
  }, []);

  const triggerAlarm = useCallback((dueList: OperatorTaskRecord[], isTest: boolean) => {
    if (dueList.length === 0) return;

    setAlarm({ isTest, tasks: dueList });

    const soundAllowed = isTest || isExternalSoundEnabled();
    if (soundAllowed) {
      setRinging(true);
      startReminderRingtone({
        force: isTest,
        ...(isTest ? { maxDurationMs: 18000 } : {}),
        onAutoStop: () => setRinging(false),
      });
    } else {
      setRinging(false);
    }

    const first = dueList[0];
    const body = isTest
      ? 'Tes nada dering & popup pengingat di HP berhasil aktif.'
      : dueList.length === 1
      ? `${first.title} — Deadline: ${formatDateId(first.deadlineDate)}`
      : `${dueList.length} tugas operator sudah masuk waktu pengingat.`;

    void showExternalSystemNotification({
      id: isTest ? `operator-alarm-test-${Date.now()}` : `operator-alarm-${first.id}`,
      title: isTest ? 'Tes Pengingat Kerjaan Operator' : 'Alarm Pengingat Operator!',
      message: body,
      url: '/?tab=list_kerjaan_operator',
      soundKind: 'alarm',
      requireInteraction: true,
      skipChime: true,
      vibrate: [400, 150, 400, 150, 600],
      actions: [
        { action: 'open', title: 'Buka Tugas' },
        { action: 'dismiss', title: 'Tutup' },
      ],
    });
  }, []);

  const checkDueReminders = useCallback(() => {
    if (alarmOpenRef.current) return;
    const nowInfo = getNowLocal();
    const dismissedMap = readJsonMap<boolean>(window.sessionStorage, DISMISSED_STORAGE_KEY);
    const snoozeMap = readJsonMap<number>(window.localStorage, SNOOZE_STORAGE_KEY);

    const dueList = tasksRef.current.filter((task) => {
      if (!isTaskReminderDue(task, nowInfo)) return false;
      const key = buildReminderKey(task);
      const snoozeUntil = snoozeMap[key];
      if (typeof snoozeUntil === 'number' && snoozeUntil > nowInfo.ms) return false;
      if (dismissedMap[key]) return false;
      return true;
    });

    if (dueList.length > 0) {
      triggerAlarm(dueList, false);
    }
  }, [triggerAlarm]);

  useEffect(() => {
    void syncSwAndServerOperatorTasks(tasks);
    checkDueReminders();
    const timer = window.setInterval(checkDueReminders, 15000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNotifPermission(getBrowserNotificationPermission());
        checkDueReminders();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkDueReminders, tasks]);

  useEffect(() => {
    const handleTest = () => {
      const nowInfo = getNowLocal();
      const sampleTask: OperatorTaskRecord = tasksRef.current.find((t) => t.status !== 'Selesai') || {
        id: 'test_alarm_sample',
        title: 'Contoh: Sinkronisasi Data EMIS / Laporan Bulanan',
        notes: 'Ini adalah simulasi pengingat nada dering dan popup di HP Anda.',
        deadlineDate: nowInfo.date,
        status: 'Belum',
        reminderEnabled: true,
        reminderDate: nowInfo.date,
        reminderTime: nowInfo.time,
        createdBy: 'test',
        createdByName: 'Admin',
        createdAt: { toMillis: () => nowInfo.ms } as OperatorTaskRecord['createdAt'],
        updatedAt: { toMillis: () => nowInfo.ms } as OperatorTaskRecord['updatedAt'],
      };
      triggerAlarm([sampleTask], true);
    };
    window.addEventListener('lentera:test-operator-alarm', handleTest);
    return () => {
      window.removeEventListener('lentera:test-operator-alarm', handleTest);
      stopReminderRingtone();
    };
  }, [triggerAlarm]);

  const handleDismiss = () => {
    if (alarm && !alarm.isTest) {
      const dismissedMap = readJsonMap<boolean>(window.sessionStorage, DISMISSED_STORAGE_KEY);
      alarm.tasks.forEach((task) => {
        dismissedMap[buildReminderKey(task)] = true;
      });
      writeJsonMap(window.sessionStorage, DISMISSED_STORAGE_KEY, dismissedMap);
    }
    stopSound();
    setAlarm(null);
  };

  const handleSnooze = (minutes: number) => {
    if (alarm && !alarm.isTest) {
      const snoozeMap = readJsonMap<number>(window.localStorage, SNOOZE_STORAGE_KEY);
      const untilMs = Date.now() + minutes * 60 * 1000;
      alarm.tasks.forEach((task) => {
        snoozeMap[buildReminderKey(task)] = untilMs;
        void snoozeServerOperatorTask(task, minutes);
      });
      writeJsonMap(window.localStorage, SNOOZE_STORAGE_KEY, snoozeMap);
    }
    stopSound();
    setAlarm(null);
  };

  const handleMarkDone = async (task: OperatorTaskRecord) => {
    if (alarm?.isTest) {
      stopSound();
      setAlarm(null);
      return;
    }
    setMarkingDoneId(task.id);
    try {
      await updateOperatorTaskStatus(task.id, 'Selesai');
      setAlarm((prev) => {
        if (!prev) return null;
        const remaining = prev.tasks.filter((t) => t.id !== task.id);
        if (remaining.length === 0) {
          stopSound();
          return null;
        }
        return { ...prev, tasks: remaining };
      });
    } finally {
      setMarkingDoneId(null);
    }
  };

  const handleOpenAndClose = () => {
    handleDismiss();
    onOpenTasks();
  };

  const handleReplayRingtone = () => {
    setRinging(true);
    startReminderRingtone({
      force: true,
      onAutoStop: () => setRinging(false),
    });
  };

  const handleRequestPhonePopup = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
  };

  if (!alarm) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="operator-alarm-title"
    >
      <div className="w-full max-w-md rounded-2xl overflow-hidden bg-[#FCFBF8] border-2 border-[#D4A74A] shadow-2xl">
        {/* Top Alarm Header */}
        <div className="bg-[#062C21] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl bg-[#D4A74A] text-[#062C21] flex items-center justify-center shrink-0 ${
                ringing ? 'animate-bounce' : ''
              }`}
            >
              <BellRing className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F3D88B]">
                {alarm.isTest ? 'Simulasi Pengingat' : 'Pengingat Jatuh Tempo'}
              </p>
              <h2 id="operator-alarm-title" className="text-base sm:text-lg font-bold leading-tight">
                {alarm.isTest ? 'Tes Nada Dering & Popup' : 'Waktunya Mengerjakan Tugas!'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Tutup popup pengingat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body: Tasks */}
        <div className="p-4 sm:p-5 space-y-3 max-h-[55vh] overflow-y-auto">
          {alarm.tasks.map((task) => (
            <div
              key={task.id}
              className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-bold text-slate-900">{task.title}</p>
                <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-200 text-amber-950">
                  {task.status}
                </span>
              </div>
              {task.notes && (
                <p className="text-xs text-slate-700 whitespace-pre-line">{task.notes}</p>
              )}
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-600 pt-1">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5 text-[#064E3B]" />
                  Deadline: {formatDateId(task.deadlineDate)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-amber-700" />
                  {task.reminderTime || '08:00'}
                </span>
              </div>
              {!alarm.isTest && (
                <button
                  type="button"
                  disabled={markingDoneId === task.id}
                  onClick={() => handleMarkDone(task)}
                  className="mt-1 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{markingDoneId === task.id ? 'Menyimpan...' : 'Tandai Selesai'}</span>
                </button>
              )}
            </div>
          ))}

          {/* Sound Control Row */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DDD9CE] bg-[#F5F3EC] px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              {ringing ? (
                <>
                  <Volume2 className="w-4 h-4 text-[#064E3B] animate-pulse" />
                  <span>Nada dering berbunyi...</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-slate-500" />
                  <span>Nada dering berhenti</span>
                </>
              )}
            </div>
            {ringing ? (
              <button
                type="button"
                onClick={stopSound}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                Matikan Suara
              </button>
            ) : (
              <button
                type="button"
                onClick={handleReplayRingtone}
                className="px-2.5 py-1 rounded-lg border border-[#064E3B] bg-white text-[#064E3B] hover:bg-emerald-50 text-[11px] font-semibold cursor-pointer"
              >
                Bunyikan Lagi
              </button>
            )}
          </div>

          {notifPermission === 'default' && (
            <button
              type="button"
              onClick={handleRequestPhonePopup}
              className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold hover:bg-amber-100 cursor-pointer"
            >
              Izinkan Popup Notifikasi HP agar muncul di bilah atas layar
            </button>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#F5F3EC] border-t border-[#DDD9CE] grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleSnooze(10)}
            className="px-3 py-2.5 rounded-xl border border-[#D4CFC2] bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
          >
            Tunda 10 Menit
          </button>
          <button
            type="button"
            onClick={handleOpenAndClose}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Buka Tugas</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="col-span-2 sm:col-span-1 px-3 py-2.5 rounded-xl bg-[#D4A74A] hover:bg-[#E0B65C] text-[#062C21] text-xs font-bold cursor-pointer"
          >
            Matikan &amp; Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
