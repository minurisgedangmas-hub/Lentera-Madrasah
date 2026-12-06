import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampString, LIMITS, todayIsoDate } from '../lib/validation';
import { AttendancePermitRequestRecord, ClassChatMessageRecord } from '../types/chatAndPermit';
import { StudentRecord } from '../types/school';

export async function submitParentPermitRequest(input: {
  student: StudentRecord;
  studentUid?: string;
  parentUid: string;
  parentName: string;
  date: string;
  status: 'Izin' | 'Sakit';
  reason: string;
}) {
  const permitId = `permit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `attendancePermitRequests/${permitId}`;
  const cleanStudentUid = clampString(
    input.studentUid !== undefined ? input.studentUid : input.student.studentUid || '',
    LIMITS.ID_MAX
  );
  try {
    await setDoc(doc(db, 'attendancePermitRequests', permitId), {
      id: permitId,
      studentId: input.student.id,
      studentName: clampString(input.student.fullName, 100),
      studentUid: cleanStudentUid,
      classId: input.student.classId,
      className: clampString(input.student.className, 60),
      parentUid: input.parentUid,
      parentName: clampString(input.parentName || 'Orang Tua', 100),
      date: input.date || todayIsoDate(),
      status: input.status,
      reason: clampString(input.reason, 300),
      approvalStatus: 'Menunggu',
      reviewedByUid: '',
      reviewedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return permitId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewParentPermitRequest(input: {
  permit: AttendancePermitRequestRecord;
  approvalStatus: 'Disetujui' | 'Ditolak';
  reviewerUid: string;
  reviewerName: string;
}) {
  const path = `attendancePermitRequests/${input.permit.id}`;
  const batch = writeBatch(db);

  batch.update(doc(db, 'attendancePermitRequests', input.permit.id), {
    approvalStatus: input.approvalStatus,
    reviewedByUid: input.reviewerUid,
    reviewedByName: clampString(input.reviewerName, 100),
    updatedAt: serverTimestamp(),
  });

  // Fetch student profile so studentUid, parentUids, and teacherUids stay synced on attendance & notifications
  let studentData: Partial<StudentRecord> | null = null;
  try {
    const stuSnap = await getDoc(doc(db, 'students', input.permit.studentId));
    if (stuSnap.exists()) {
      studentData = stuSnap.data() as Partial<StudentRecord>;
    }
  } catch {
    // ignore if student doc cannot be read
  }

  const resolvedStudentUid = clampString(
    studentData?.studentUid || input.permit.studentUid || '',
    LIMITS.ID_MAX
  );
  const parentUidSet = new Set<string>();
  if (Array.isArray(studentData?.parentUids)) {
    for (const p of studentData.parentUids) {
      if (typeof p === 'string' && p.trim()) parentUidSet.add(p.trim());
    }
  }
  if (
    input.permit.parentUid &&
    input.permit.parentUid !== resolvedStudentUid
  ) {
    parentUidSet.add(input.permit.parentUid);
  }
  const resolvedParentUids = Array.from(parentUidSet).slice(0, LIMITS.PARENT_UIDS_MAX);

  // If approved, automatically record or update attendance record as Izin/Sakit for that student & date
  if (input.approvalStatus === 'Disetujui') {
    const attId = `att_${input.permit.date.replace(/-/g, '')}_${input.permit.studentId.slice(0, 32)}`;
    const attRef = doc(db, 'attendance', attId);

    const teacherUidSet = new Set<string>([input.reviewerUid]);
    if (Array.isArray(studentData?.teacherUids)) {
      for (const t of studentData.teacherUids) {
        if (typeof t === 'string' && t.trim() && t !== 'unassigned') {
          teacherUidSet.add(t.trim());
        }
      }
    }
    const resolvedTeacherUids = Array.from(teacherUidSet).slice(0, LIMITS.TEACHER_UIDS_MAX);

    // Check if attendance doc exists
    let existingAtt: Record<string, unknown> | null = null;
    try {
      const snap = await getDoc(attRef);
      if (snap.exists()) {
        existingAtt = snap.data() as Record<string, unknown>;
      }
    } catch {
      // ignore
    }

    const noteText = clampString(
      `Izin via Aplikasi Orang Tua: ${input.permit.reason}`,
      LIMITS.ATTENDANCE_NOTES_MAX
    );
    if (existingAtt) {
      const existingTeachers = Array.isArray(existingAtt.teacherUids)
        ? (existingAtt.teacherUids as string[]).filter(Boolean)
        : [];
      const mergedTeachers = Array.from(
        new Set([...existingTeachers, ...resolvedTeacherUids])
      ).slice(0, LIMITS.TEACHER_UIDS_MAX);

      batch.update(attRef, {
        status: input.permit.status,
        notes: noteText,
        date: input.permit.date,
        studentUid: resolvedStudentUid || (typeof existingAtt.studentUid === 'string' ? existingAtt.studentUid : ''),
        parentUids: resolvedParentUids,
        teacherUids: mergedTeachers,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(attRef, {
        id: attId,
        studentId: input.permit.studentId,
        studentName: clampString(input.permit.studentName, LIMITS.DISPLAY_NAME_MAX),
        studentUid: resolvedStudentUid,
        parentUids: resolvedParentUids,
        classId: input.permit.classId,
        className: clampString(input.permit.className, LIMITS.CLASS_NAME_MAX),
        date: input.permit.date,
        status: input.permit.status,
        notes: noteText,
        teacherUid: input.reviewerUid,
        teacherName: clampString(input.reviewerName || 'Guru Madrasah', LIMITS.DISPLAY_NAME_MAX),
        teacherUids: resolvedTeacherUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Notify student & linked parents of the review outcome (triggers in-app + external notif + sound)
  const recipientSet = new Set<string>();
  if (resolvedStudentUid) recipientSet.add(resolvedStudentUid);
  if (input.permit.parentUid) recipientSet.add(input.permit.parentUid);
  for (const pUid of resolvedParentUids) {
    if (pUid) recipientSet.add(pUid);
  }
  const cleanRecipients = Array.from(recipientSet).slice(0, 6);
  const safeStudentName = clampString(input.permit.studentName, LIMITS.DISPLAY_NAME_MAX);
  const safeReviewerName = clampString(input.reviewerName || 'Guru Madrasah', LIMITS.DISPLAY_NAME_MAX);
  const notifTitle = clampString(
    input.approvalStatus === 'Disetujui'
      ? `Pengajuan ${input.permit.status} Disetujui`
      : `Pengajuan ${input.permit.status} Ditolak`,
    140
  );
  const notifMessage = clampString(
    input.approvalStatus === 'Disetujui'
      ? `${safeStudentName} (${input.permit.date}): Permohonan ${input.permit.status} disetujui oleh ${safeReviewerName} & tercatat di absensi.`
      : `${safeStudentName} (${input.permit.date}): Permohonan ${input.permit.status} ditolak oleh ${safeReviewerName}.`,
    400
  );
  const notifBatchStamp = Date.now();
  cleanRecipients.forEach((recipientUid, idx) => {
    const notifId = `notif_permit_${notifBatchStamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientUid,
      isBroadcast: false,
      type: 'absensi',
      title: notifTitle,
      message: notifMessage,
      studentId: input.permit.studentId,
      studentName: safeStudentName,
      relatedId: input.permit.id,
      isRead: false,
      readByUids: [],
      senderUid: input.reviewerUid,
      senderName: safeReviewerName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendClassChatMessage(input: {
  classId: string;
  className: string;
  senderUid: string;
  senderName: string;
  senderRole: 'admin' | 'guru' | 'siswa' | 'orangtua';
  message: string;
}) {
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `classChatMessages/${msgId}`;
  try {
    await setDoc(doc(db, 'classChatMessages', msgId), {
      id: msgId,
      classId: input.classId,
      className: clampString(input.className, 60),
      senderUid: input.senderUid,
      senderName: clampString(input.senderName, 100),
      senderRole: input.senderRole,
      message: clampString(input.message, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return msgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteClassChatMessage(msgId: string) {
  const cleanId = clampString(msgId, LIMITS.ID_MAX);
  if (!cleanId) return;
  const path = `classChatMessages/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'classChatMessages', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearClassChatMessages(msgIds: string[]) {
  const cleanIds = Array.from(
    new Set(msgIds.map((id) => clampString(id, LIMITS.ID_MAX)).filter(Boolean))
  );
  if (cleanIds.length === 0) return 0;

  try {
    const CHUNK = 350;
    for (let i = 0; i < cleanIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const id of cleanIds.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'classChatMessages', id));
      }
      await batch.commit();
    }
    return cleanIds.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'classChatMessages');
    return 0;
  }
}
