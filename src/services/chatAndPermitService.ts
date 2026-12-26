import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampString, LIMITS, makeDocId, todayIsoDate } from '../lib/validation';
import {
  AttendancePermitRequestRecord,
  StudentChatGroupRecord,
  StudentGroupCategory,
} from '../types/chatAndPermit';
import { StudentRecord } from '../types/school';
import { dispatchBackgroundPush } from '../utils/webPushClient';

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
    void dispatchBackgroundPush({
      title: `Pengajuan ${input.status} · ${clampString(input.student.fullName, 60)}`,
      message: `${clampString(input.parentName || 'Orang Tua', 60)} mengajukan ${input.status} (${input.student.className}) tanggal ${input.date || todayIsoDate()}.`,
      targetRoles: ['guru'],
      targetClassId: input.student.classId,
      includeAdmin: true,
      excludeSelf: true,
      kind: 'absensi_alert',
      tag: `permit_req_${permitId}`,
      url: '/?tab=ruang_guru_chat&sub=permits',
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
    if (cleanRecipients.length > 0) {
      void dispatchBackgroundPush({
        title: notifTitle,
        message: notifMessage,
        targetUids: cleanRecipients,
        kind: 'absensi',
        tag: `permit_rev_${input.permit.id}`,
        url: '/?tab=perizinan',
      });
    }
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
    void dispatchBackgroundPush({
      title: `Pesan Kelas ${clampString(input.className, 40)} · ${clampString(input.senderName, 50)}`,
      message: clampString(input.message, 180),
      targetClassId: input.classId,
      includeAdmin: true,
      excludeSelf: true,
      kind: 'default',
      tag: `chat_cls_${input.classId}`,
      url: '/?tab=ruang_guru_chat&sub=chat',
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

export async function assignClassLeader(input: {
  classId: string;
  student: StudentRecord | null;
}) {
  const cleanClassId = clampString(input.classId, LIMITS.ID_MAX);
  if (!cleanClassId) {
    throw new Error('ID kelas tidak valid.');
  }
  const path = `classes/${cleanClassId}`;
  try {
    if (!input.student) {
      await updateDoc(doc(db, 'classes', cleanClassId), {
        classLeaderUid: '',
        classLeaderStudentId: '',
        classLeaderName: '',
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const leaderUid = clampString(input.student.studentUid || '', LIMITS.ID_MAX);
    if (!leaderUid) {
      throw new Error(
        `Siswa ${input.student.fullName} belum memiliki akun login NISN. Aktifkan akun siswa terlebih dahulu agar dapat menjadi Ketua Kelas.`
      );
    }

    await updateDoc(doc(db, 'classes', cleanClassId), {
      classLeaderUid: leaderUid,
      classLeaderStudentId: clampString(input.student.id, LIMITS.ID_MAX),
      classLeaderName: clampString(input.student.fullName, LIMITS.DISPLAY_NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createStudentChatGroup(input: {
  classId: string;
  className: string;
  groupName: string;
  description: string;
  category: StudentGroupCategory;
  creatorUid: string;
  creatorName: string;
  initialMemberUids?: string[];
  isOpenToClass: boolean;
}) {
  const groupId = makeDocId('sgrp');
  const path = `studentChatGroups/${groupId}`;
  const cleanGroupName = clampString(input.groupName, LIMITS.STUDENT_GROUP_NAME_MAX);
  if (cleanGroupName.length < 2) {
    throw new Error('Nama grup minimal 2 karakter.');
  }

  const creatorUid = clampString(input.creatorUid, LIMITS.ID_MAX);
  const memberSet = new Set<string>([creatorUid]);
  for (const uid of input.initialMemberUids || []) {
    const cleanUid = clampString(uid, LIMITS.ID_MAX);
    if (cleanUid) memberSet.add(cleanUid);
  }
  const memberUids = Array.from(memberSet).slice(0, LIMITS.STUDENT_GROUP_MEMBERS_MAX);
  const leaderUids = [creatorUid];

  try {
    await setDoc(doc(db, 'studentChatGroups', groupId), {
      id: groupId,
      classId: clampString(input.classId, LIMITS.ID_MAX),
      className: clampString(input.className, LIMITS.CLASS_NAME_MAX),
      groupName: cleanGroupName,
      description: clampString(input.description || '', LIMITS.STUDENT_GROUP_DESC_MAX),
      category: input.category,
      creatorUid,
      creatorName: clampString(input.creatorName || 'Siswa', LIMITS.DISPLAY_NAME_MAX),
      leaderUids,
      memberUids,
      isOpenToClass: Boolean(input.isOpenToClass),
      isLocked: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return groupId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudentChatGroupSettings(input: {
  group: StudentChatGroupRecord;
  groupName: string;
  description: string;
  category: StudentGroupCategory;
  leaderUids: string[];
  memberUids: string[];
  isOpenToClass: boolean;
  isLocked: boolean;
}) {
  const path = `studentChatGroups/${input.group.id}`;
  const cleanName = clampString(input.groupName, LIMITS.STUDENT_GROUP_NAME_MAX);
  if (cleanName.length < 2) {
    throw new Error('Nama grup minimal 2 karakter.');
  }

  const leaderSet = new Set<string>();
  for (const uid of input.leaderUids) {
    const clean = clampString(uid, LIMITS.ID_MAX);
    if (clean) leaderSet.add(clean);
  }
  if (leaderSet.size === 0 && input.group.creatorUid) {
    leaderSet.add(input.group.creatorUid);
  }
  const finalLeaders = Array.from(leaderSet).slice(0, LIMITS.STUDENT_GROUP_LEADERS_MAX);

  const memberSet = new Set<string>(finalLeaders);
  for (const uid of input.memberUids) {
    const clean = clampString(uid, LIMITS.ID_MAX);
    if (clean) memberSet.add(clean);
  }
  if (memberSet.size === 0 && input.group.creatorUid) {
    memberSet.add(input.group.creatorUid);
  }
  const finalMembers = Array.from(memberSet).slice(0, LIMITS.STUDENT_GROUP_MEMBERS_MAX);

  try {
    await updateDoc(doc(db, 'studentChatGroups', input.group.id), {
      groupName: cleanName,
      description: clampString(input.description || '', LIMITS.STUDENT_GROUP_DESC_MAX),
      category: input.category,
      leaderUids: finalLeaders,
      memberUids: finalMembers,
      isOpenToClass: Boolean(input.isOpenToClass),
      isLocked: Boolean(input.isLocked),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function joinStudentChatGroup(group: StudentChatGroupRecord, uid: string) {
  const cleanUid = clampString(uid, LIMITS.ID_MAX);
  if (!cleanUid || group.memberUids.includes(cleanUid)) return;
  const dedupExisting = Array.from(new Set(group.memberUids.filter(Boolean)));
  const nextMembers = [...dedupExisting, cleanUid].slice(0, LIMITS.STUDENT_GROUP_MEMBERS_MAX);
  const path = `studentChatGroups/${group.id}`;
  try {
    await updateDoc(doc(db, 'studentChatGroups', group.id), {
      memberUids: nextMembers,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function leaveStudentChatGroup(group: StudentChatGroupRecord, uid: string) {
  const cleanUid = clampString(uid, LIMITS.ID_MAX);
  const dedupExisting = Array.from(new Set(group.memberUids.filter(Boolean)));
  const nextMembers = dedupExisting.filter((id) => id !== cleanUid);
  if (nextMembers.length === 0) {
    throw new Error('Anda adalah anggota terakhir. Gunakan opsi Hapus Grup jika ingin membubarkan grup.');
  }
  const path = `studentChatGroups/${group.id}`;
  try {
    await updateDoc(doc(db, 'studentChatGroups', group.id), {
      memberUids: nextMembers,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStudentChatGroup(groupId: string) {
  const cleanId = clampString(groupId, LIMITS.ID_MAX);
  if (!cleanId) return;
  const path = `studentChatGroups/${cleanId}`;
  try {
    // Delete child messages first while parent group still exists (satisfies Master Gate rule)
    const msgsSnap = await getDocs(collection(db, 'studentChatGroups', cleanId, 'messages'));
    const docs = msgsSnap.docs;
    const CHUNK = 350;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + CHUNK)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'studentChatGroups', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function sendStudentGroupMessage(input: {
  groupId: string;
  classId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'admin' | 'guru' | 'siswa' | 'ketua_kelas';
  message: string;
}) {
  const cleanGroupId = clampString(input.groupId, LIMITS.ID_MAX);
  const cleanMsg = clampString(input.message, LIMITS.STUDENT_GROUP_MSG_MAX);
  if (!cleanGroupId || !cleanMsg) return;
  const msgId = makeDocId('smsg');
  const path = `studentChatGroups/${cleanGroupId}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'studentChatGroups', cleanGroupId, 'messages', msgId), {
      id: msgId,
      groupId: cleanGroupId,
      classId: clampString(input.classId, LIMITS.ID_MAX),
      senderUid: clampString(input.senderUid, LIMITS.ID_MAX),
      senderName: clampString(input.senderName || 'Siswa', LIMITS.DISPLAY_NAME_MAX),
      senderRole: input.senderRole,
      message: cleanMsg,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    void dispatchBackgroundPush({
      title: `Grup Belajar · ${clampString(input.senderName || 'Siswa', 50)}`,
      message: cleanMsg.slice(0, 180),
      targetClassId: clampString(input.classId, LIMITS.ID_MAX),
      includeAdmin: true,
      excludeSelf: true,
      kind: 'default',
      tag: `chat_grp_${cleanGroupId}`,
      url: '/?tab=grup_chat_siswa',
    });
    return msgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteStudentGroupMessage(groupId: string, msgId: string) {
  const cleanGroupId = clampString(groupId, LIMITS.ID_MAX);
  const cleanMsgId = clampString(msgId, LIMITS.ID_MAX);
  if (!cleanGroupId || !cleanMsgId) return;
  const path = `studentChatGroups/${cleanGroupId}/messages/${cleanMsgId}`;
  try {
    await deleteDoc(doc(db, 'studentChatGroups', cleanGroupId, 'messages', cleanMsgId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearStudentGroupMessages(groupId: string, msgIds: string[]) {
  const cleanGroupId = clampString(groupId, LIMITS.ID_MAX);
  const cleanIds = Array.from(
    new Set(msgIds.map((id) => clampString(id, LIMITS.ID_MAX)).filter(Boolean))
  );
  if (!cleanGroupId || cleanIds.length === 0) return 0;

  try {
    const CHUNK = 350;
    for (let i = 0; i < cleanIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const id of cleanIds.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'studentChatGroups', cleanGroupId, 'messages', id));
      }
      await batch.commit();
    }
    return cleanIds.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `studentChatGroups/${cleanGroupId}/messages`);
    return 0;
  }
}
