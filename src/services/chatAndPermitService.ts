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
import { clampString, todayIsoDate } from '../lib/validation';
import { AttendancePermitRequestRecord, ClassChatMessageRecord } from '../types/chatAndPermit';
import { StudentRecord } from '../types/school';

export async function submitParentPermitRequest(input: {
  student: StudentRecord;
  parentUid: string;
  parentName: string;
  date: string;
  status: 'Izin' | 'Sakit';
  reason: string;
}) {
  const permitId = `permit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `attendancePermitRequests/${permitId}`;
  try {
    await setDoc(doc(db, 'attendancePermitRequests', permitId), {
      id: permitId,
      studentId: input.student.id,
      studentName: clampString(input.student.fullName, 100),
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

  // If approved, automatically record or update attendance record as Izin/Sakit for that student & date
  if (input.approvalStatus === 'Disetujui') {
    const attId = `att_${input.permit.date.replace(/-/g, '')}_${input.permit.studentId.slice(0, 32)}`;
    const attRef = doc(db, 'attendance', attId);
    
    // Check if attendance doc exists
    let existingAtt = null;
    try {
      const snap = await getDoc(attRef);
      if (snap.exists()) {
        existingAtt = snap.data();
      }
    } catch {
      // ignore
    }

    const noteText = `Izin via Aplikasi Orang Tua: ${input.permit.reason}`;
    if (existingAtt) {
      batch.update(attRef, {
        status: input.permit.status,
        notes: noteText,
        date: input.permit.date,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(attRef, {
        id: attId,
        studentId: input.permit.studentId,
        studentName: input.permit.studentName,
        studentUid: '',
        parentUids: [input.permit.parentUid],
        classId: input.permit.classId,
        className: input.permit.className,
        date: input.permit.date,
        status: input.permit.status,
        notes: noteText,
        teacherUid: input.reviewerUid,
        teacherName: input.reviewerName,
        teacherUids: [input.reviewerUid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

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
