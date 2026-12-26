import { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'guru' | 'siswa' | 'orangtua' | 'pending';

export type PortalPreviewMode = 'admin' | 'guru' | 'siswa' | 'orangtua';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  linkedStudentIds: string[];
  classIds: string[];
  assignedSubjects?: string[];
  lastLogin?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  roleLabel: 'Admin' | 'Guru' | 'Siswa' | 'Orang Tua' | 'Menunggu Verifikasi';
  departmentOrClass: string;
  isPublic: boolean;
  updatedAt: Timestamp;
}

export interface RoleInvite {
  id: string;
  email: string;
  role: 'admin' | 'guru' | 'siswa' | 'orangtua';
  displayName: string;
  linkedStudentIds: string[];
  classIds: string[];
  assignedSubjects?: string[];
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type GradeLevel = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X' | 'XI' | 'XII';
export type MIGradeLevel = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: GradeLevel;
  homeroomTeacherUid: string;
  homeroomTeacherName: string;
  classLeaderUid?: string;
  classLeaderStudentId?: string;
  classLeaderName?: string;
  academicYear: string;
  isActive: boolean;
  subjects: string[];
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StudentStatus = 'Aktif' | 'Mutasi Keluar' | 'Alumni';
export type StudentEntryType = 'Siswa Baru' | 'Mutasi Masuk';

export interface StudentRecord {
  id: string;
  studentIdNumber?: string;
  nisn: string;
  fullName: string;
  nik?: string;
  classId: string;
  className: string;
  studentUid: string;
  parentUids: string[];
  teacherUids: string[];
  status?: StudentStatus;
  gender?: TeacherGender;
  birthPlace?: string;
  birthDate?: string;
  parentName?: string;
  fatherName?: string;
  motherName?: string;
  phone?: string;
  address?: string;
  entryType?: StudentEntryType;
  entryDate?: string;
  previousSchool?: string;
  graduationYear?: string;
  nextSchool?: string;
  certificateNumber?: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StudentMutationType = 'Masuk' | 'Keluar';

export interface StudentMutationRecord {
  id: string;
  studentId: string;
  nisn: string;
  studentName: string;
  mutationType: StudentMutationType;
  mutationDate: string;
  classId: string;
  className: string;
  schoolOriginOrDestination: string;
  reason: string;
  letterNumber: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AssessmentType = 'Tugas' | 'UH' | 'STS' | 'UTS' | 'SAS' | 'UAS' | 'TKA' | 'Praktik';
export type SemesterType = 'Ganjil 2026/2027' | 'Genap 2026/2027';

export interface GradeRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentUid: string;
  parentUids: string[];
  classId: string;
  className: string;
  subject: string;
  assessmentType: AssessmentType;
  title: string;
  score: number;
  maxScore: number;
  notes: string;
  semester: SemesterType;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AttendanceStatus = 'Hadir' | 'Izin' | 'Sakit' | 'Alpha';

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentUid: string;
  parentUids: string[];
  classId: string;
  className: string;
  date: string;
  status: AttendanceStatus;
  notes: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AnnouncementCategory = 'Akademik' | 'Kegiatan' | 'Ujian' | 'Libur' | 'Umum';
export type TargetAudience = 'Semua' | 'Guru' | 'Siswa' | 'Orang Tua';

export interface AnnouncementRecord {
  id: string;
  title: string;
  content: string;
  category: AnnouncementCategory;
  targetAudience: TargetAudience;
  eventDate: string;
  location: string;
  driveUrl?: string;
  isPinned: boolean;
  isPublished: boolean;
  authorUid: string;
  authorName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type NotificationType = 'nilai' | 'absensi' | 'pengumuman';

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  isBroadcast: boolean;
  type: NotificationType;
  title: string;
  message: string;
  studentId: string;
  studentName: string;
  relatedId: string;
  isRead: boolean;
  readByUids: string[];
  senderUid: string;
  senderName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AccreditationStatus = 'A' | 'B' | 'C' | 'Belum Terakreditasi';

export type MadrasahRegistrationStatus = 'pending' | 'approved' | 'rejected';

export interface MadrasahRegistrationRecord {
  id: string;
  npsn: string;
  nsm: string;
  namaMadrasah: string;
  namaYayasan: string;
  alamat: string;
  namaKepalaMadrasah: string;
  adminEmail: string;
  adminName: string;
  status: MadrasahRegistrationStatus;
  adminUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface MadrasahIdentity {
  id: string;
  namaYayasan: string;
  namaMadrasah: string;
  nsm: string;
  npsn: string;
  statusAkreditasi: AccreditationStatus;
  alamat: string;
  tahunBerdiri: string;
  namaKepalaMadrasah: string;
  logoUrl?: string;
  heroPhotoUrl?: string;
  heroBadge?: string;
  heroTitle?: string;
  heroSlogan?: string;
  heroDescription?: string;
  heroPhotoCaption?: string;
  jadwalPelajaranUrl?: string;
  absensiReportUrl?: string;
  galeriDriveUrl?: string;
  agendaContent?: string;
  programContent?: string;
  prestasiContent?: string;
  spmbContent?: string;
  spmbUrl?: string;
  kontakPhone?: string;
  kontakEmail?: string;
  googleMapsUrl?: string;
  youtubeUrl?: string;
  instagramUrl?: string;
  whatsappUrl?: string;
  isPublic: boolean;
  updatedBy: string;
  updatedByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type TeacherGender = 'Laki-laki' | 'Perempuan';

export interface TeacherRecord {
  id: string;
  orderNo: number;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  gender: TeacherGender;
  nik?: string;
  nuptkNpkPegId: string;
  tmt: string;
  position: string;
  phone: string;
  address: string;
  teacherUid?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type FinanceCategory = 'bos_madrasah';

export type FinanceClassLevel =
  | 'Kelas 1'
  | 'Kelas 2'
  | 'Kelas 3'
  | 'Kelas 4'
  | 'Kelas 5'
  | 'Kelas 6'
  | 'Umum';

export type FinanceTransactionType = 'Masuk' | 'Keluar';

export type FinancePaymentStatus = 'Lunas' | 'Cicilan' | 'Belum Lunas' | '';

export interface FinanceTransactionRecord {
  id: string;
  category: FinanceCategory;
  classLevel: FinanceClassLevel;
  transactionType: FinanceTransactionType;
  amount: number;
  transactionDate: string;
  realizationDate?: string;
  realizationTime?: string;
  accountCode?: string;
  receiptNumber?: string;
  erkamPlanId?: string;
  studentId: string;
  studentName: string;
  title: string;
  paymentStatus: FinancePaymentStatus;
  notes: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ErkamPlanRecord {
  id: string;
  year: number;
  month: number; // 1 = Januari .. 12 = Desember
  activityName: string;
  componentCode: string;
  plannedAmount: number;
  notes: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type BuiltinPhysicalProofType =
  | 'honor_guru'
  | 'honor_bendahara'
  | 'honor_operator'
  | 'honor_kebersihan'
  | 'honor_ekstra'
  | 'honor_panitia'
  | 'honor_ppdb'
  | 'honor_ujian'
  | 'transport_kegiatan'
  | 'konsumsi_kegiatan'
  | 'bukti_lainnya';

export type PhysicalProofType = BuiltinPhysicalProofType | (string & {});

export type PhysicalProofTypeColorKey =
  | 'emerald'
  | 'sky'
  | 'indigo'
  | 'teal'
  | 'amber'
  | 'violet'
  | 'orange'
  | 'cyan'
  | 'rose';

export interface PhysicalProofTypeRecord {
  id: string;
  label: string;
  shortLabel: string;
  defaultTitle: string;
  defaultRole: string;
  defaultActivity: string;
  defaultUnit: string;
  colorKey: PhysicalProofTypeColorKey;
  isCustom: boolean;
  isHidden: boolean;
  isShared: boolean;
  orderNo: number;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PhysicalProofRecipientItem {
  recipientName: string;
  roleTitle: string;
  volume: number;
  unitLabel: string;
  unitRate: number;
  grossAmount: number;
  taxAmount: number;
  netAmount: number;
  notes: string;
}

export interface PhysicalProofRecord {
  id: string;
  proofType: PhysicalProofType;
  proofTypeLabel?: string;
  title: string;
  periodLabel: string;
  proofDate: string;
  budgetYear: number;
  budgetMonth: number;
  sourceOfFunds: string;
  accountCode: string;
  receiptNumber: string;
  bosTransactionId: string;
  activityName: string;
  recipientCount: number;
  totalGross: number;
  totalTax: number;
  totalNet: number;
  recipients: PhysicalProofRecipientItem[];
  headmasterName: string;
  treasurerName: string;
  signaturePlace?: string;
  notes: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AttendanceClassLevel =
  | 'Kelas 1'
  | 'Kelas 2'
  | 'Kelas 3'
  | 'Kelas 4'
  | 'Kelas 5'
  | 'Kelas 6';

export interface AttendanceReportLink {
  id: string;
  classLevel: AttendanceClassLevel;
  rombel: string;
  reportUrl: string;
  isPublic: boolean;
  teacherUids?: string[];
  createdBy: string;
  updatedBy: string;
  updatedByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type OutgoingMailCategory =
  | 'surat_keterangan'
  | 'undangan'
  | 'pemberitahuan'
  | 'surat_mutasi'
  | 'sk_panitia'
  | 'surat_lainnya';

export type OutgoingMailPriority = 'Biasa' | 'Penting' | 'Segera' | 'Rahasia';

export type OutgoingMailStatus = 'Draf' | 'Terbit' | 'Terkirim' | 'Diarsipkan';

export interface OutgoingMailRecord {
  id: string;
  category: OutgoingMailCategory;
  letterNumber: string;
  letterDate: string;
  subject: string;
  recipient: string;
  priority: OutgoingMailPriority;
  attachmentCount: string;
  studentId: string;
  studentName: string;
  content: string;
  signerName: string;
  signerTitle: string;
  status: OutgoingMailStatus;
  driveUrl?: string;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type LmsQuestionType =
  | 'pg'
  | 'pg_kompleks'
  | 'menjodohkan'
  | 'salah_benar'
  | 'isian_singkat';

export interface LmsMatchingPair {
  left: string;
  right: string;
}

export type LmsAnswerValue = number | number[] | string[] | string;

export interface LmsQuestion {
  id: string;
  questionType?: LmsQuestionType;
  questionText: string;
  imageUrl?: string; // Optional Google Drive or HTTPS URL for question image
  options: string[]; // PG / PG Kompleks (2-6 options), Salah/Benar (['Benar','Salah']), others ([])
  correctAnswer: number; // Used by PG and Salah/Benar
  correctAnswers?: number[]; // Used by PG Kompleks
  matchingPairs?: LmsMatchingPair[]; // Used by Menjodohkan
  acceptedAnswers?: string[]; // Used by Isian Singkat (case-insensitive variants)
  points: number;
}

export type LmsExamType =
  | 'Sumatif Harian'
  | 'STS'
  | 'SAS'
  | 'SAT'
  | 'TKA'
  | 'Try Out TKA'
  | 'Ujian Madrasah';

export interface LmsExamRecord {
  id: string;
  title: string;
  subject: string;
  examType?: LmsExamType;
  classId: string;
  className: string;
  durationMinutes: number;
  startTime: string; // ISO datetime or YYYY-MM-DDTHH:mm
  endTime: string;
  passingScore: number;
  questions: LmsQuestion[];
  isPublished: boolean;
  randomizeQuestions?: boolean; // Shuffle question order per student
  randomizeOptions?: boolean; // Shuffle PG choices per student
  teacherUids?: string[];
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface LmsExamSubmissionRecord {
  id: string;
  examId: string;
  examTitle: string;
  examCreatedBy?: string;
  classId?: string;
  teacherUids?: string[];
  studentId: string;
  studentName: string;
  studentUid: string;
  answers: Record<string, LmsAnswerValue>;
  score: number;
  maxScore: number;
  status: 'Selesai' | 'Sedang Dikerjakan';
  tabSwitches?: number; // Count of detected tab switches / fullscreen exits
  submittedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type ViolationSeverity = 'Ringan' | 'Sedang' | 'Berat';
export type ViolationStatus = 'Dalam Pembinaan' | 'Selesai' | 'Surat Peringatan';

export interface StudentViolationRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentUid: string;
  parentUids: string[];
  classId: string;
  className: string;
  date: string; // YYYY-MM-DD
  academicYear: string;
  category: string;
  description: string;
  points: number;
  sanction: string;
  status: ViolationStatus;
  reportedByUid: string;
  reportedByName: string;
  teacherUids?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type TeachingJournalStatus =
  | 'Terlaksana'
  | 'Perlu Tindak Lanjut'
  | 'Penugasan Mandiri';

export interface TeachingJournalRecord {
  id: string;
  date: string; // YYYY-MM-DD
  semester: SemesterType;
  classId: string;
  className: string;
  subject: string;
  lessonHours: string;
  topic: string;
  activities: string;
  method: string;
  presentCount: number;
  absentCount: number;
  absentNotes: string;
  reflection: string;
  status: TeachingJournalStatus;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  scheduleId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type ScheduleDay = 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';

export interface ClassScheduleRecord {
  id: string;
  classId: string;
  className: string;
  dayOfWeek: ScheduleDay;
  lessonHours: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  subject: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  room: string;
  academicYear: string;
  semester: SemesterType;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface LmsMediaRecord {
  id: string;
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  isPublicExamAsset: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ManagedCredentialRecord {
  id: string;
  uid: string;
  identifier: string;
  authEmail: string;
  role: 'guru' | 'siswa';
  fullName: string;
  currentPassword: string;
  classId?: string;
  className?: string;
  updatedBy?: string;
  updatedAt: Timestamp;
}

export type SpmbRegistrationStatus = 'Terdaftar' | 'Diverifikasi' | 'Diterima' | 'Cadangan';

export interface SpmbRegistrantRecord {
  id: string;
  orderNo: number;
  fullName: string;
  birthPlace: string;
  birthDate: string;
  nik: string;
  nisn: string;
  fatherName: string;
  motherName: string;
  address: string;
  previousSchool?: string;
  academicYear: string;
  registrationDate: string;
  status: SpmbRegistrationStatus;
  notes: string;
  isPublic: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PublicSpmbRegistrantRecord {
  id: string;
  orderNo: number;
  fullName: string;
  birthPlace: string;
  maskedBirthDate: string;
  maskedNik: string;
  maskedNisn: string;
  fatherName: string;
  motherName: string;
  address: string;
  previousSchool?: string;
  academicYear: string;
  registrationDate: string;
  status: SpmbRegistrationStatus;
  isPublic: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StudentSavingsTransactionType = 'Setor' | 'Tarik';

export interface StudentSavingsRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentUid: string;
  parentUids: string[];
  classId: string;
  className: string;
  date: string; // YYYY-MM-DD
  transactionType: StudentSavingsTransactionType;
  amount: number;
  notes: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type ClassCashTransactionType = 'Masuk' | 'Keluar';

export type ClassCashCategory =
  | 'Iuran KAS'
  | 'Sumbangan'
  | 'Kegiatan Kelas'
  | 'Perlengkapan Kelas'
  | 'Sosial / Santunan'
  | 'Lainnya';

export interface ClassCashRecord {
  id: string;
  classId: string;
  className: string;
  date: string; // YYYY-MM-DD
  transactionType: ClassCashTransactionType;
  category: ClassCashCategory;
  title: string;
  amount: number;
  studentId: string;
  studentName: string;
  notes: string;
  teacherUid: string;
  teacherName: string;
  teacherUids?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type LabVisitStatus = 'Menunggu' | 'Diterima' | 'Ditolak' | 'Dibatalkan';

export interface LabSessionRecord {
  id: string;
  sessionName: string;
  labRoom: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  quota: number;
  orderNo: number;
  description: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface LabVisitRecord {
  id: string;
  studentId: string;
  studentName: string;
  nisn: string;
  classId: string;
  className: string;
  studentUid: string;
  visitDate: string; // YYYY-MM-DD
  sessionId: string;
  sessionName: string;
  sessionTime: string;
  labRoom: string;
  purpose: string;
  notes: string;
  status: LabVisitStatus;
  adminNote: string;
  reviewedByUid: string;
  reviewedByName: string;
  reviewedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface LabSlotReservationRecord {
  id: string;
  visitDate: string; // YYYY-MM-DD
  sessionId: string;
  status: LabVisitStatus;
  isActiveSlot: boolean;
  studentUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type ReportCardSemester = 'Ganjil' | 'Genap';
export type ReportCardPickupStatus = 'Belum Diambil' | 'Sudah Diambil';
export type ReportCardReturnStatus = 'Belum Dikembalikan' | 'Sudah Diterima';
export type ReportCardPickupRelation = '' | 'Ayah' | 'Ibu' | 'Wali' | 'Siswa' | 'Saudara';

export interface ReportCardHandoverEntry {
  studentId: string;
  nisn: string;
  studentName: string;
  pickupStatus: ReportCardPickupStatus;
  pickupDate: string; // YYYY-MM-DD or ''
  pickupPersonName: string;
  pickupRelation: ReportCardPickupRelation;
  returnStatus: ReportCardReturnStatus;
  returnDate: string; // YYYY-MM-DD or ''
  returnReceiverName: string;
  notes: string;
}

export interface ReportCardHandoverRecord {
  id: string;
  title: string;
  classId: string;
  className: string;
  semester: ReportCardSemester;
  academicYear: string;
  scheduledPickupDate: string; // YYYY-MM-DD
  scheduledReturnDate: string; // YYYY-MM-DD or ''
  homeroomTeacherUid: string;
  homeroomTeacherName: string;
  headmasterName: string;
  signaturePlace: string;
  notes: string;
  teacherUids: string[];
  entryCount: number;
  pickedUpCount: number;
  returnedCount: number;
  entries: ReportCardHandoverEntry[];
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type OperatorTaskStatus = 'Belum' | 'Sedang Dikerjakan' | 'Selesai';

export interface OperatorTaskRecord {
  id: string;
  title: string;
  notes: string;
  deadlineDate: string; // YYYY-MM-DD
  status: OperatorTaskStatus;
  reminderEnabled: boolean;
  reminderDate: string; // YYYY-MM-DD or ''
  reminderTime: string; // HH:mm or ''
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type DriveLinkCategory =
  | 'Arsip Madrasah'
  | 'Keuangan & BOS'
  | 'Akademik & Kurikulum'
  | 'EMIS & Data'
  | 'Surat & SK'
  | 'Dokumentasi'
  | 'Lainnya';

export interface DriveLinkRecord {
  id: string;
  title: string;
  url: string;
  category: DriveLinkCategory;
  notes: string;
  isPinned: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}


