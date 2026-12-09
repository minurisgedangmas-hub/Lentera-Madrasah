import { Timestamp } from 'firebase/firestore';

export interface AttendancePermitRequestRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentUid?: string;
  classId: string;
  className: string;
  parentUid: string;
  parentName: string;
  date: string;
  status: 'Izin' | 'Sakit';
  reason: string;
  approvalStatus: 'Menunggu' | 'Disetujui' | 'Ditolak';
  reviewedByUid?: string;
  reviewedByName?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ClassChatMessageRecord {
  id: string;
  classId: string;
  className: string;
  senderUid: string;
  senderName: string;
  senderRole: 'admin' | 'guru' | 'siswa' | 'orangtua';
  message: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StudentGroupCategory =
  | 'Belajar Bersama'
  | 'Tugas Kelompok'
  | 'Diskusi Kelas'
  | 'Ekstrakurikuler'
  | 'Lainnya';

export interface StudentChatGroupRecord {
  id: string;
  classId: string;
  className: string;
  groupName: string;
  description: string;
  category: StudentGroupCategory;
  creatorUid: string;
  creatorName: string;
  leaderUids: string[];
  memberUids: string[];
  isOpenToClass: boolean;
  isLocked: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StudentGroupMessageRecord {
  id: string;
  groupId: string;
  classId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'admin' | 'guru' | 'siswa' | 'ketua_kelas';
  message: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

