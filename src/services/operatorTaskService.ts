import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DATE_PATTERN,
  ID_PATTERN,
  LIMITS,
  TIME_PATTERN,
  clampString,
  makeDocId,
  todayIsoDate,
} from '../lib/validation';
import { OperatorTaskStatus } from '../types/school';

const ALLOWED_STATUSES: OperatorTaskStatus[] = [
  'Belum',
  'Sedang Dikerjakan',
  'Selesai',
];

function normalizeStatus(status: string): OperatorTaskStatus {
  return ALLOWED_STATUSES.includes(status as OperatorTaskStatus)
    ? (status as OperatorTaskStatus)
    : 'Belum';
}

function normalizeDate(value: string, fallback = ''): string {
  const trimmed = (value || '').trim();
  return DATE_PATTERN.test(trimmed) ? trimmed : fallback;
}

function normalizeTime(value: string, fallback = ''): string {
  const trimmed = (value || '').trim();
  return TIME_PATTERN.test(trimmed) ? trimmed : fallback;
}

export interface SaveOperatorTaskInput {
  id?: string;
  title: string;
  notes?: string;
  deadlineDate: string;
  status: OperatorTaskStatus;
  reminderEnabled: boolean;
  reminderDate?: string;
  reminderTime?: string;
}

export async function saveOperatorTask(
  input: SaveOperatorTaskInput,
  actorUid: string,
  actorName: string
): Promise<string> {
  if (!ID_PATTERN.test(actorUid)) {
    throw new Error('Identitas pengguna tidak valid.');
  }

  const title = clampString(input.title || '', LIMITS.OPERATOR_TASK_TITLE_MAX);
  if (title.length < 2) {
    throw new Error('Nama tugas wajib diisi (minimal 2 karakter).');
  }

  const notes = clampString(input.notes || '', LIMITS.OPERATOR_TASK_NOTES_MAX);
  const deadlineDate = normalizeDate(input.deadlineDate, todayIsoDate());
  const status = normalizeStatus(input.status);
  const reminderEnabled = Boolean(input.reminderEnabled);
  const reminderDate = reminderEnabled
    ? normalizeDate(input.reminderDate || '', deadlineDate)
    : normalizeDate(input.reminderDate || '', '');
  const reminderTime = reminderEnabled
    ? normalizeTime(input.reminderTime || '', '08:00')
    : normalizeTime(input.reminderTime || '', '');
  const cleanActorName = clampString(actorName || 'Admin', LIMITS.DISPLAY_NAME_MAX) || 'Admin';

  const isUpdate = Boolean(input.id && ID_PATTERN.test(input.id));
  const taskId = isUpdate ? (input.id as string) : makeDocId('task');
  const taskRef = doc(db, 'operatorTasks', taskId);

  try {
    if (isUpdate) {
      await updateDoc(taskRef, {
        title,
        notes,
        deadlineDate,
        status,
        reminderEnabled,
        reminderDate,
        reminderTime,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(taskRef, {
        id: taskId,
        title,
        notes,
        deadlineDate,
        status,
        reminderEnabled,
        reminderDate,
        reminderTime,
        createdBy: actorUid,
        createdByName: cleanActorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return taskId;
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `operatorTasks/${taskId}`);
  }
}

export async function updateOperatorTaskStatus(
  taskId: string,
  status: OperatorTaskStatus
): Promise<void> {
  if (!ID_PATTERN.test(taskId)) {
    throw new Error('ID tugas tidak valid.');
  }
  const cleanStatus = normalizeStatus(status);
  const taskRef = doc(db, 'operatorTasks', taskId);
  try {
    await updateDoc(taskRef, {
      status: cleanStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `operatorTasks/${taskId}`);
  }
}

export async function updateOperatorTaskReminder(
  taskId: string,
  payload: {
    reminderEnabled: boolean;
    reminderDate?: string;
    reminderTime?: string;
    fallbackDeadlineDate?: string;
  }
): Promise<void> {
  if (!ID_PATTERN.test(taskId)) {
    throw new Error('ID tugas tidak valid.');
  }
  const reminderEnabled = Boolean(payload.reminderEnabled);
  const reminderDate = reminderEnabled
    ? normalizeDate(payload.reminderDate || '', normalizeDate(payload.fallbackDeadlineDate || '', todayIsoDate()))
    : normalizeDate(payload.reminderDate || '', '');
  const reminderTime = reminderEnabled
    ? normalizeTime(payload.reminderTime || '', '08:00')
    : normalizeTime(payload.reminderTime || '', '');

  const taskRef = doc(db, 'operatorTasks', taskId);
  try {
    await updateDoc(taskRef, {
      reminderEnabled,
      reminderDate,
      reminderTime,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `operatorTasks/${taskId}`);
  }
}

export async function deleteOperatorTask(taskId: string): Promise<void> {
  if (!ID_PATTERN.test(taskId)) {
    throw new Error('ID tugas tidak valid.');
  }
  const taskRef = doc(db, 'operatorTasks', taskId);
  try {
    await deleteDoc(taskRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `operatorTasks/${taskId}`);
  }
}
