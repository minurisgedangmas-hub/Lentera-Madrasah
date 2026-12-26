import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DATE_PATTERN,
  ID_PATTERN,
  LIMITS,
  TIME_PATTERN,
  clampString,
  makeDocId,
} from '../lib/validation';
import {
  LabSessionRecord,
  LabSlotReservationRecord,
  LabVisitRecord,
  StudentRecord,
} from '../types/school';
import { dispatchBackgroundPush } from '../utils/webPushClient';

export const DEFAULT_LAB_SESSIONS: Array<{
  id: string;
  sessionName: string;
  labRoom: string;
  startTime: string;
  endTime: string;
  quota: number;
  orderNo: number;
  description: string;
  isActive: boolean;
}> = [
  {
    id: 'labses_default_1',
    sessionName: 'Sesi 1 · Pagi',
    labRoom: 'Lab Komputer & Sains MI',
    startTime: '08:00',
    endTime: '09:30',
    quota: 15,
    orderNo: 1,
    description: 'Sesi pagi untuk praktikum TIK dasar, literasi digital, dan eksperimen IPAS.',
    isActive: true,
  },
  {
    id: 'labses_default_2',
    sessionName: 'Sesi 2 · Siang Awal',
    labRoom: 'Lab Komputer & Sains MI',
    startTime: '10:00',
    endTime: '11:30',
    quota: 15,
    orderNo: 2,
    description: 'Sesi menjelang siang untuk praktik terbimbing dan eksplorasi materi tematik.',
    isActive: true,
  },
  {
    id: 'labses_default_3',
    sessionName: 'Sesi 3 · Siang',
    labRoom: 'Lab Komputer & Sains MI',
    startTime: '13:00',
    endTime: '14:30',
    quota: 15,
    orderNo: 3,
    description: 'Sesi siang untuk tugas proyek kelompok, praktikum mandiri, dan remedial.',
    isActive: true,
  },
];

export function formatLabSessionTimeRange(startTime: string, endTime: string): string {
  return `${startTime} - ${endTime} WIB`;
}

export async function seedDefaultLabSessions(adminUid: string): Promise<void> {
  if (!ID_PATTERN.test(adminUid)) {
    throw new Error('Identitas admin tidak valid.');
  }
  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (const item of DEFAULT_LAB_SESSIONS) {
    batch.set(doc(db, 'labSessions', item.id), {
      id: item.id,
      sessionName: clampString(item.sessionName, LIMITS.LAB_SESSION_NAME_MAX),
      labRoom: clampString(item.labRoom, LIMITS.LAB_ROOM_MAX),
      startTime: item.startTime,
      endTime: item.endTime,
      quota: item.quota,
      orderNo: item.orderNo,
      description: clampString(item.description, LIMITS.LAB_SESSION_DESC_MAX),
      isActive: item.isActive,
      createdBy: adminUid,
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'labSessions');
  }
}

export async function saveLabSession(
  input: {
    id?: string;
    sessionName: string;
    labRoom: string;
    startTime: string;
    endTime: string;
    quota: number;
    orderNo: number;
    description: string;
    isActive: boolean;
  },
  actorUid: string
): Promise<string> {
  const sessionName = clampString(input.sessionName, LIMITS.LAB_SESSION_NAME_MAX);
  const labRoom = clampString(input.labRoom, LIMITS.LAB_ROOM_MAX);
  const startTime = input.startTime.trim();
  const endTime = input.endTime.trim();
  const description = clampString(input.description || '', LIMITS.LAB_SESSION_DESC_MAX);
  const quota = Math.max(1, Math.min(LIMITS.LAB_SESSION_QUOTA_MAX, Math.round(Number(input.quota) || 15)));
  const orderNo = Math.max(0, Math.min(999, Math.round(Number(input.orderNo) || 1)));

  if (sessionName.length < 2) {
    throw new Error('Nama sesi wajib diisi (minimal 2 karakter).');
  }
  if (labRoom.length < 2) {
    throw new Error('Nama ruang laboratorium wajib diisi (minimal 2 karakter).');
  }
  if (!TIME_PATTERN.test(startTime) || !TIME_PATTERN.test(endTime)) {
    throw new Error('Format jam mulai dan jam selesai harus HH:MM (contoh 08:00).');
  }
  if (endTime <= startTime) {
    throw new Error('Jam selesai harus lebih akhir daripada jam mulai.');
  }
  if (!ID_PATTERN.test(actorUid)) {
    throw new Error('Identitas pengguna tidak valid.');
  }

  const targetId = input.id && ID_PATTERN.test(input.id) ? input.id : makeDocId('labses');
  const docRef = doc(db, 'labSessions', targetId);

  try {
    const existing = input.id ? await getDoc(docRef) : null;
    if (existing && existing.exists()) {
      await updateDoc(docRef, {
        sessionName,
        labRoom,
        startTime,
        endTime,
        quota,
        orderNo,
        description,
        isActive: Boolean(input.isActive),
        updatedAt: serverTimestamp(),
      });
    } else {
      const now = serverTimestamp();
      await setDoc(docRef, {
        id: targetId,
        sessionName,
        labRoom,
        startTime,
        endTime,
        quota,
        orderNo,
        description,
        isActive: Boolean(input.isActive),
        createdBy: actorUid,
        createdAt: now,
        updatedAt: now,
      });
    }
    return targetId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `labSessions/${targetId}`);
  }
}

export async function deleteLabSession(sessionId: string): Promise<void> {
  if (!ID_PATTERN.test(sessionId)) {
    throw new Error('ID sesi tidak valid.');
  }
  try {
    await deleteDoc(doc(db, 'labSessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `labSessions/${sessionId}`);
  }
}

export async function submitLabVisitRequest(params: {
  student: StudentRecord;
  submitterUid: string;
  visitDate: string;
  session: Pick<LabSessionRecord, 'id' | 'sessionName' | 'startTime' | 'endTime' | 'labRoom' | 'quota'>;
  purpose: string;
  notes?: string;
  activeReservationsOnDate: LabSlotReservationRecord[];
  activeSessions: Array<Pick<LabSessionRecord, 'id' | 'quota'>>;
  studentExistingVisits: LabVisitRecord[];
}): Promise<string> {
  const {
    student,
    submitterUid,
    visitDate,
    session,
    purpose,
    notes = '',
    activeReservationsOnDate,
    activeSessions,
    studentExistingVisits,
  } = params;

  if (!ID_PATTERN.test(submitterUid) || !ID_PATTERN.test(student.id) || !ID_PATTERN.test(student.classId)) {
    throw new Error('Data akun siswa atau kelas belum lengkap.');
  }
  if (!DATE_PATTERN.test(visitDate)) {
    throw new Error('Format tanggal kunjungan tidak valid.');
  }
  if (!ID_PATTERN.test(session.id)) {
    throw new Error('Sesi laboratorium belum dipilih.');
  }

  const cleanPurpose = clampString(purpose, LIMITS.LAB_VISIT_PURPOSE_MAX);
  if (cleanPurpose.length < 3) {
    throw new Error('Keperluan / materi kunjungan wajib diisi (minimal 3 karakter).');
  }
  const cleanNotes = clampString(notes, LIMITS.LAB_VISIT_NOTES_MAX);

  const duplicate = studentExistingVisits.some(
    (v) =>
      v.studentId === student.id &&
      v.visitDate === visitDate &&
      v.sessionId === session.id &&
      (v.status === 'Menunggu' || v.status === 'Diterima')
  );
  if (duplicate) {
    throw new Error(
      `Anda sudah memiliki pendaftaran aktif pada tanggal ${visitDate} untuk ${session.sessionName}.`
    );
  }

  const sessionOccupied = activeReservationsOnDate.filter(
    (r) => r.isActiveSlot && r.sessionId === session.id
  ).length;
  if (sessionOccupied >= session.quota) {
    throw new Error(
      `Kuota ${session.sessionName} pada tanggal ${visitDate} sudah penuh. Silakan pilih sesi lain.`
    );
  }

  const totalDailyQuota = activeSessions.reduce((sum, s) => sum + (s.quota || 0), 0);
  const totalOccupiedToday = activeReservationsOnDate.filter((r) => r.isActiveSlot).length;
  if (totalDailyQuota > 0 && totalOccupiedToday >= totalDailyQuota) {
    throw new Error(
      `Kuota Penuh Hari Ini! Seluruh sesi kunjungan Lab pada tanggal ${visitDate} sudah penuh.`
    );
  }

  const id = makeDocId('labv');
  const now = serverTimestamp();
  const batch = writeBatch(db);

  batch.set(doc(db, 'labVisits', id), {
    id,
    studentId: student.id,
    studentName: clampString(student.fullName || 'Siswa Madrasah', LIMITS.DISPLAY_NAME_MAX),
    nisn: clampString(student.nisn || '', LIMITS.NISN_MAX),
    classId: student.classId,
    className: clampString(student.className || 'MI', LIMITS.CLASS_NAME_MAX),
    studentUid: submitterUid,
    visitDate,
    sessionId: session.id,
    sessionName: clampString(session.sessionName, LIMITS.LAB_SESSION_NAME_MAX),
    sessionTime: clampString(
      formatLabSessionTimeRange(session.startTime, session.endTime),
      LIMITS.LAB_SESSION_TIME_MAX
    ),
    labRoom: clampString(session.labRoom, LIMITS.LAB_ROOM_MAX),
    purpose: cleanPurpose,
    notes: cleanNotes,
    status: 'Menunggu',
    adminNote: '',
    reviewedByUid: '',
    reviewedByName: '',
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'labSlotReservations', id), {
    id,
    visitDate,
    sessionId: session.id,
    status: 'Menunggu',
    isActiveSlot: true,
    studentUid: submitterUid,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
    void dispatchBackgroundPush({
      title: `Pengajuan Kunjungan Lab · ${clampString(student.fullName, 60)}`,
      message: `${clampString(student.fullName, 50)} (${clampString(student.className, 30)}) mengajukan ${clampString(session.sessionName, 50)} tanggal ${visitDate}.`,
      targetRoles: ['admin'],
      includeAdmin: true,
      excludeSelf: true,
      kind: 'pengumuman',
      tag: `labv_${id}`,
      url: '/?tab=kunjungan_lab',
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `labVisits/${id}`);
  }
}

export async function cancelLabVisitRequest(visit: LabVisitRecord): Promise<void> {
  if (visit.status !== 'Menunggu') {
    throw new Error('Hanya pendaftaran berstatus Menunggu yang dapat dibatalkan.');
  }

  const visitRef = doc(db, 'labVisits', visit.id);
  const resRef = doc(db, 'labSlotReservations', visit.id);

  try {
    const resSnap = await getDoc(resRef);
    const now = serverTimestamp();
    const batch = writeBatch(db);

    batch.update(visitRef, {
      status: 'Dibatalkan',
      updatedAt: now,
    });

    if (resSnap.exists()) {
      batch.update(resRef, {
        status: 'Dibatalkan',
        isActiveSlot: false,
        updatedAt: now,
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `labVisits/${visit.id}`);
  }
}

export async function reviewLabVisitRequest(params: {
  visit: LabVisitRecord;
  status: 'Diterima' | 'Ditolak';
  assignedSession?: Pick<LabSessionRecord, 'id' | 'sessionName' | 'startTime' | 'endTime' | 'labRoom'>;
  adminNote: string;
  reviewerUid: string;
  reviewerName: string;
}): Promise<void> {
  const { visit, status, assignedSession, adminNote, reviewerUid, reviewerName } = params;

  if (!ID_PATTERN.test(reviewerUid)) {
    throw new Error('Identitas Admin tidak valid.');
  }

  const targetSessionId = assignedSession ? assignedSession.id : visit.sessionId;
  const targetSessionName = assignedSession
    ? clampString(assignedSession.sessionName, LIMITS.LAB_SESSION_NAME_MAX)
    : visit.sessionName;
  const targetSessionTime = assignedSession
    ? clampString(
        formatLabSessionTimeRange(assignedSession.startTime, assignedSession.endTime),
        LIMITS.LAB_SESSION_TIME_MAX
      )
    : visit.sessionTime;
  const targetLabRoom = assignedSession
    ? clampString(assignedSession.labRoom, LIMITS.LAB_ROOM_MAX)
    : visit.labRoom;

  const cleanAdminNote = clampString(adminNote || '', LIMITS.LAB_ADMIN_NOTE_MAX);
  const cleanReviewerName = clampString(reviewerName || 'Admin Madrasah', LIMITS.DISPLAY_NAME_MAX);

  const visitRef = doc(db, 'labVisits', visit.id);
  const resRef = doc(db, 'labSlotReservations', visit.id);

  try {
    const resSnap = await getDoc(resRef);
    const now = serverTimestamp();
    const batch = writeBatch(db);

    batch.update(visitRef, {
      visitDate: visit.visitDate,
      sessionId: targetSessionId,
      sessionName: targetSessionName,
      sessionTime: targetSessionTime,
      labRoom: targetLabRoom,
      status,
      adminNote: cleanAdminNote,
      reviewedByUid: reviewerUid,
      reviewedByName: cleanReviewerName,
      reviewedAt: now as unknown as Timestamp,
      updatedAt: now,
    });

    const isActiveSlot = status === 'Diterima';
    if (resSnap.exists()) {
      batch.update(resRef, {
        visitDate: visit.visitDate,
        sessionId: targetSessionId,
        status,
        isActiveSlot,
        updatedAt: now,
      });
    } else {
      batch.set(resRef, {
        id: visit.id,
        visitDate: visit.visitDate,
        sessionId: targetSessionId,
        status,
        isActiveSlot,
        studentUid: visit.studentUid,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (ID_PATTERN.test(visit.studentUid)) {
      const notifId = makeDocId('notif');
      const notifTitle =
        status === 'Diterima'
          ? `Kunjungan Lab Diterima · ${targetSessionName}`
          : `Kunjungan Lab Ditolak · ${visit.visitDate}`;
      const notifMessage =
        status === 'Diterima'
          ? `Pendaftaran kunjungan Lab tanggal ${visit.visitDate} (${targetSessionTime}, ${targetLabRoom}) telah DITERIMA oleh Admin.${
              cleanAdminNote ? ` Catatan Admin: ${cleanAdminNote}` : ''
            }`
          : `Permohonan kunjungan Lab tanggal ${visit.visitDate} (${targetSessionName}) tidak dapat disetujui.${
              cleanAdminNote ? ` Alasan: ${cleanAdminNote}` : ''
            }`;

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientUid: visit.studentUid,
        isBroadcast: false,
        type: 'pengumuman',
        title: clampString(notifTitle, LIMITS.NOTIFICATION_TITLE_MAX),
        message: clampString(notifMessage, LIMITS.NOTIFICATION_MESSAGE_MAX),
        studentId: clampString(visit.studentId, LIMITS.ID_MAX),
        studentName: clampString(visit.studentName, LIMITS.DISPLAY_NAME_MAX),
        relatedId: visit.id,
        isRead: false,
        readByUids: [],
        senderUid: reviewerUid,
        senderName: cleanReviewerName,
        createdAt: now,
        updatedAt: now,
      });
    }

    await batch.commit();
    if (ID_PATTERN.test(visit.studentUid)) {
      const pushTitle =
        status === 'Diterima'
          ? `Kunjungan Lab Diterima · ${targetSessionName}`
          : `Kunjungan Lab Ditolak · ${visit.visitDate}`;
      const pushMessage =
        status === 'Diterima'
          ? `Pendaftaran kunjungan Lab tanggal ${visit.visitDate} (${targetSessionTime}, ${targetLabRoom}) telah DITERIMA.${cleanAdminNote ? ` Catatan: ${cleanAdminNote}` : ''}`
          : `Permohonan kunjungan Lab tanggal ${visit.visitDate} (${targetSessionName}) tidak disetujui.${cleanAdminNote ? ` Alasan: ${cleanAdminNote}` : ''}`;
      void dispatchBackgroundPush({
        title: clampString(pushTitle, LIMITS.NOTIFICATION_TITLE_MAX),
        message: clampString(pushMessage, LIMITS.NOTIFICATION_MESSAGE_MAX),
        targetUids: [visit.studentUid],
        kind: 'pengumuman',
        tag: `labv_rev_${visit.id}`,
        url: '/?tab=kunjungan_lab',
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `labVisits/${visit.id}`);
  }
}

export async function deleteLabVisitRequest(visitId: string): Promise<void> {
  if (!ID_PATTERN.test(visitId)) {
    throw new Error('ID kunjungan Lab tidak valid.');
  }

  const visitRef = doc(db, 'labVisits', visitId);
  const resRef = doc(db, 'labSlotReservations', visitId);

  try {
    const resSnap = await getDoc(resRef);
    const batch = writeBatch(db);
    batch.delete(visitRef);
    if (resSnap.exists()) {
      batch.delete(resRef);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `labVisits/${visitId}`);
  }
}
