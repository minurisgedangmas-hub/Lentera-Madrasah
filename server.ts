import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import {
  FieldValue,
  getFirestore,
  type DocumentData,
  type DocumentReference,
} from 'firebase-admin/firestore';
import { registerPushRoutes } from './server/pushManager.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BOOTSTRAP_ADMIN_EMAIL = 'hagoyalitu@gmail.com';
const NISN_DOMAIN = 'siswa.lenteramadrasah.id';
const NIK_DOMAIN = 'guru.lenteramadrasah.id';
const MAX_BATCH_SIZE = 300;
const LEGACY_STUDENT_PW_MIGRATION_ID = 'clear_student_passwords_v1';
const SCRUB_PLAINTEXT_MIGRATION_ID = 'scrub_plaintext_credentials_v1';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);
const adminDb =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
    : getFirestore(adminApp);
let adminAuthAdminUnavailable = false;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface CallerContext {
  uid: string;
  email: string;
  isAdmin: boolean;
  isGuru: boolean;
  assignedClassIds: Set<string>;
}

function isValidId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

function clampString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function sanitizeIdToken(value: unknown, fallback = 'id'): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

function normalizeNisn(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() : '';
}

function normalizeNik(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() : '';
}

function isValidNisn(cleanNisn: string): boolean {
  return /^[a-z0-9_-]{4,20}$/.test(cleanNisn);
}

function isValidNik(cleanNik: string): boolean {
  return /^[a-z0-9_-]{4,30}$/.test(cleanNik);
}

function validatePassword(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpError(400, 'Password baru harus berupa teks.');
  }
  const clean = raw.trim();
  if (clean.length < 6) {
    throw new HttpError(400, 'Password baru minimal 6 karakter.');
  }
  if (clean.length > 100) {
    throw new HttpError(400, 'Password baru maksimal 100 karakter.');
  }
  return clean;
}

function isManagedPortalEmail(email?: string | null): boolean {
  const lower = (email || '').trim().toLowerCase();
  return lower.endsWith(`@${NISN_DOMAIN}`) || lower.endsWith(`@${NIK_DOMAIN}`);
}

function getAllCandidateEmails(cleanId: string, domain: string): string[] {
  const list = [`${cleanId}@${domain}`];
  for (let rev = 1; rev <= 6; rev++) {
    list.push(`${cleanId}_${rev}@${domain}`);
  }
  return list;
}

function getErrorStatusFromCause(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const obj = err as { status?: unknown; cause?: unknown; errorInfo?: unknown };
  if (typeof obj.status === 'number') return obj.status;
  if (obj.cause && typeof obj.cause === 'object') {
    const causeObj = obj.cause as { status?: unknown; response?: { status?: unknown } };
    if (typeof causeObj.status === 'number') return causeObj.status;
    if (causeObj.response && typeof causeObj.response.status === 'number') {
      return causeObj.response.status;
    }
  }
  return undefined;
}

function isBackendAuthAdminUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof HttpError && err.status === 403) return true;
  const errObj = err as { code?: unknown; message?: unknown; cause?: unknown };
  const code = errObj.code !== undefined ? String(errObj.code) : '';
  const msg = errObj.message !== undefined ? String(errObj.message) : '';
  const causeMsg =
    errObj.cause && typeof errObj.cause === 'object' && 'message' in errObj.cause
      ? String((errObj.cause as { message?: unknown }).message || '')
      : '';
  const combinedMsg = `${msg} ${causeMsg}`;
  const causeStatus = getErrorStatusFromCause(err);

  if (
    code === '7' ||
    code === 'permission-denied' ||
    code === 'auth/insufficient-permission' ||
    combinedMsg.includes('PERMISSION_DENIED') ||
    combinedMsg.includes('Missing or insufficient permissions') ||
    combinedMsg.includes('insufficient permission') ||
    combinedMsg.includes('identitytoolkit.googleapis.com') ||
    combinedMsg.includes('SERVICE_DISABLED')
  ) {
    return true;
  }
  if (code === 'auth/internal-error' && (causeStatus === 403 || combinedMsg.includes('status 403'))) {
    return true;
  }
  return false;
}

function formatBackendError(err: unknown): { status: number; message: string } {
  if (err instanceof HttpError) {
    return { status: err.status, message: err.message };
  }
  const errObj = typeof err === 'object' && err !== null ? (err as { code?: unknown; message?: unknown }) : null;
  const code = errObj?.code !== undefined ? String(errObj.code) : '';

  if (isBackendAuthAdminUnavailableError(err)) {
    return {
      status: 403,
      message:
        'Akses backend ke Firebase Admin ditolak atau API Identity Toolkit belum aktif di proyek lingkungan pratinjau (403). Sistem otomatis beralih ke mode sinkronisasi portal.',
    };
  }
  if (code === 'auth/weak-password') {
    return { status: 400, message: 'Password baru terlalu lemah. Minimal 6 karakter.' };
  }
  if (code === 'auth/invalid-password') {
    return { status: 400, message: 'Format password tidak valid (minimal 6 karakter).' };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      status: 400,
      message:
        'Penyedia login Email/Password belum diaktifkan di Firebase Console → Authentication → Sign-in method.',
    };
  }
  console.error('Unexpected backend error:', err);
  return {
    status: 500,
    message: 'Terjadi kesalahan internal pada server. Silakan coba beberapa saat lagi.',
  };
}

async function authenticateCaller(req: Request): Promise<CallerContext> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new HttpError(401, 'Token autentikasi tidak ditemukan. Silakan masuk ulang.');
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    throw new HttpError(401, 'Token autentikasi kosong.');
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    throw new HttpError(401, 'Sesi autentikasi tidak valid atau telah kedaluwarsa. Silakan masuk ulang.');
  }

  const uid = decoded.uid;
  const email = (decoded.email || '').trim().toLowerCase();
  const isBootstrapAdmin = decoded.email_verified === true && email === BOOTSTRAP_ADMIN_EMAIL;

  const [adminSnap, userSnap] = await Promise.all([
    adminDb.doc(`admins/${uid}`).get(),
    adminDb.doc(`users/${uid}`).get(),
  ]);

  const userData = userSnap.exists ? userSnap.data() : undefined;
  const isAdmin =
    isBootstrapAdmin || adminSnap.exists || (userData && userData.role === 'admin');
  const isGuru =
    !isAdmin &&
    (userSnap.exists
      ? userData?.role === 'guru'
      : /^[a-z0-9_-]{4,30}@guru\.lenteramadrasah\.id$/.test(email));

  if (!isAdmin && !isGuru) {
    throw new HttpError(403, 'Hanya Admin Madrasah atau Guru yang berwenang mengelola password akun.');
  }

  const assignedClassIds = new Set<string>();
  if (isGuru) {
    if (Array.isArray(userData?.classIds)) {
      for (const cid of userData.classIds) {
        if (typeof cid === 'string' && cid.trim()) {
          assignedClassIds.add(cid.trim());
        }
      }
    }
    const homeroomSnap = await adminDb
      .collection('classes')
      .where('homeroomTeacherUid', '==', uid)
      .get();
    for (const cDoc of homeroomSnap.docs) {
      assignedClassIds.add(cDoc.id);
    }
  }

  return {
    uid,
    email,
    isAdmin: Boolean(isAdmin),
    isGuru: Boolean(isGuru),
    assignedClassIds,
  };
}

function assertCallerCanManageStudent(caller: CallerContext, studentData: DocumentData): void {
  if (caller.isAdmin) return;
  if (!caller.isGuru) {
    throw new HttpError(403, 'Akses ditolak.');
  }
  const classId = typeof studentData.classId === 'string' ? studentData.classId : '';
  const teacherUids = Array.isArray(studentData.teacherUids) ? studentData.teacherUids : [];
  const createdBy = typeof studentData.createdBy === 'string' ? studentData.createdBy : '';
  if (
    (classId && caller.assignedClassIds.has(classId)) ||
    teacherUids.includes(caller.uid) ||
    createdBy === caller.uid
  ) {
    return;
  }
  throw new HttpError(
    403,
    'Anda hanya berwenang mengelola password siswa pada kelas yang Anda ampu.'
  );
}

async function commitUpdatesInChunks(
  patches: Array<{ ref: DocumentReference; data: DocumentData }>,
  chunkSize = 350
): Promise<void> {
  for (let i = 0; i < patches.length; i += chunkSize) {
    const batch = adminDb.batch();
    for (const item of patches.slice(i, i + chunkSize)) {
      batch.update(item.ref, item.data);
    }
    await batch.commit();
  }
}

async function commitDeletesInChunks(refs: DocumentReference[], chunkSize = 350): Promise<void> {
  for (let i = 0; i < refs.length; i += chunkSize) {
    const batch = adminDb.batch();
    for (const ref of refs.slice(i, i + chunkSize)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

async function backfillStudentRecordsAdmin(studentId: string, studentUid: string): Promise<void> {
  const collections = ['attendance', 'grades', 'studentViolations', 'lmsSubmissions'];
  for (const colName of collections) {
    const snap = await adminDb.collection(colName).where('studentId', '==', studentId).get();
    if (snap.empty) continue;
    const patches = snap.docs
      .filter((d) => d.data()?.studentUid !== studentUid)
      .map((d) => ({
        ref: d.ref,
        data: {
          studentUid,
          updatedAt: FieldValue.serverTimestamp(),
        },
      }));
    if (patches.length > 0) {
      await commitUpdatesInChunks(patches);
    }
  }
}

function mergeTeacherUidsAdmin(
  ...sources: Array<Array<string | undefined | null> | string | undefined | null>
): string[] {
  const result = new Set<string>();
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      for (const raw of src) {
        const clean = (raw || '').trim();
        if (clean && clean !== 'unassigned') result.add(clean);
      }
    } else {
      const clean = src.trim();
      if (clean && clean !== 'unassigned') result.add(clean);
    }
  }
  return Array.from(result).slice(0, 20);
}

function normalizeClassKeyServer(raw: string): string {
  return raw.trim().toLowerCase().replace(/^kelas\s+/i, '').replace(/[^a-z0-9]/g, '');
}

const GRADE_LEVEL_TO_ATT_LEVEL: Record<string, string> = {
  I: 'Kelas 1',
  II: 'Kelas 2',
  III: 'Kelas 3',
  IV: 'Kelas 4',
  V: 'Kelas 5',
  VI: 'Kelas 6',
};

async function syncTeacherUidAcrossClassCollectionsAdmin(input: {
  teacherUid: string;
  addClassIds: string[];
  removeClassIds: string[];
  classDocs: Map<string, DocumentData>;
}): Promise<void> {
  const safeUid = sanitizeIdToken(input.teacherUid, '');
  if (!safeUid) return;
  const addSet = new Set(input.addClassIds.filter(Boolean));
  const removeSet = new Set(input.removeClassIds.filter((id) => Boolean(id) && !addSet.has(id)));
  if (addSet.size === 0 && removeSet.size === 0) return;

  const nextTeacherUidsFor = (existing: unknown, mode: 'add' | 'remove'): string[] => {
    const base = Array.isArray(existing)
      ? existing.filter((v): v is string => typeof v === 'string' && v.trim().length > 0 && v !== 'unassigned')
      : [];
    if (mode === 'add') {
      return Array.from(new Set([...base, safeUid])).slice(0, 20);
    }
    return base.filter((u) => u !== safeUid).slice(0, 20);
  };

  const affectedClassIds = Array.from(new Set([...addSet, ...removeSet]));
  const studentIdsByClass = new Map<string, string[]>();

  for (const cid of affectedClassIds) {
    const mode: 'add' | 'remove' = addSet.has(cid) ? 'add' : 'remove';

    const stuSnap = await adminDb.collection('students').where('classId', '==', cid).get();
    studentIdsByClass.set(
      cid,
      stuSnap.docs.map((d) => d.id)
    );
    await commitUpdatesInChunks(
      stuSnap.docs.map((d) => ({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
          updatedAt: FieldValue.serverTimestamp(),
        },
      }))
    );

    const perClassCols = [
      'lmsExams',
      'grades',
      'attendance',
      'studentViolations',
      'teachingJournals',
    ];
    for (const col of perClassCols) {
      const snap = await adminDb.collection(col).where('classId', '==', cid).get();
      if (!snap.empty) {
        await commitUpdatesInChunks(
          snap.docs.map((d) => ({
            ref: d.ref,
            data: {
              teacherUids: nextTeacherUidsFor(d.data().teacherUids, mode),
              updatedAt: FieldValue.serverTimestamp(),
            },
          }))
        );
      }
    }

    const subDocsMap = new Map<string, { ref: DocumentReference; data: DocumentData }>();
    const byClassSnap = await adminDb.collection('lmsSubmissions').where('classId', '==', cid).get();
    byClassSnap.docs.forEach((d) => subDocsMap.set(d.id, { ref: d.ref, data: d.data() }));

    const classStuIds = studentIdsByClass.get(cid) || [];
    for (let i = 0; i < classStuIds.length; i += 10) {
      const chunk = classStuIds.slice(i, i + 10);
      if (chunk.length === 0) continue;
      const byStuSnap = await adminDb
        .collection('lmsSubmissions')
        .where('studentId', 'in', chunk)
        .get();
      byStuSnap.docs.forEach((d) => subDocsMap.set(d.id, { ref: d.ref, data: d.data() }));
    }

    if (subDocsMap.size > 0) {
      await commitUpdatesInChunks(
        Array.from(subDocsMap.values()).map(({ ref, data }) => ({
          ref,
          data: {
            classId: clampString(String(data.classId || cid), 128),
            teacherUids: nextTeacherUidsFor(data.teacherUids, mode),
            updatedAt: FieldValue.serverTimestamp(),
          },
        }))
      );
    }
  }

  // Sync attendanceReportLinks
  const linkSnap = await adminDb.collection('attendanceReportLinks').get();
  const linkPatches: Array<{ ref: DocumentReference; data: DocumentData }> = [];
  for (const d of linkSnap.docs) {
    const link = d.data();
    const matchesClass = (cid: string): boolean => {
      const cls = input.classDocs.get(cid);
      if (!cls) return false;
      const expectedLevel = GRADE_LEVEL_TO_ATT_LEVEL[String(cls.gradeLevel || '')];
      if (expectedLevel && link.classLevel !== expectedLevel) return false;
      const clsNorm = normalizeClassKeyServer(String(cls.name || ''));
      const rombelNorm = normalizeClassKeyServer(String(link.rombel || ''));
      const combinedNorm = normalizeClassKeyServer(`${cls.gradeLevel || ''} ${link.rombel || ''}`);
      return (
        Boolean(clsNorm && rombelNorm && clsNorm === rombelNorm) ||
        Boolean(clsNorm && combinedNorm && clsNorm === combinedNorm) ||
        String(link.rombel || '').trim().toLowerCase() === String(cls.name || '').trim().toLowerCase()
      );
    };

    const matchedAdd = Array.from(addSet).some(matchesClass);
    const matchedRemove = !matchedAdd && Array.from(removeSet).some(matchesClass);
    if (matchedAdd || matchedRemove) {
      linkPatches.push({
        ref: d.ref,
        data: {
          teacherUids: nextTeacherUidsFor(link.teacherUids, matchedAdd ? 'add' : 'remove'),
          updatedAt: FieldValue.serverTimestamp(),
        },
      });
    }
  }
  if (linkPatches.length > 0) {
    await commitUpdatesInChunks(linkPatches);
  }
}

async function resolveAndUpsertCanonicalAuthAccount(input: {
  cleanId: string;
  domain: string;
  password: string;
  displayName: string;
  previousLinkedUid?: string;
}): Promise<{
  uid: string;
  canonicalEmail: string;
  staleUids: string[];
}> {
  if (adminAuthAdminUnavailable) {
    throw new HttpError(
      403,
      'Manajemen Firebase Auth Admin pada server tidak tersedia di lingkungan pratinjau.'
    );
  }

  const canonicalEmail = `${input.cleanId}@${input.domain}`;
  const candidateEmails = getAllCandidateEmails(input.cleanId, input.domain);
  let lookup;
  try {
    lookup = await adminAuth.getUsers(candidateEmails.map((email) => ({ email })));
  } catch (err) {
    if (isBackendAuthAdminUnavailableError(err)) {
      adminAuthAdminUnavailable = true;
    }
    throw err;
  }

  let canonicalUser: UserRecord | null = null;
  const revisionUsers: UserRecord[] = [];
  for (const u of lookup.users) {
    if ((u.email || '').toLowerCase() === canonicalEmail) {
      canonicalUser = u;
    } else {
      revisionUsers.push(u);
    }
  }

  let effectiveUid: string;
  try {
    if (canonicalUser) {
      await adminAuth.updateUser(canonicalUser.uid, {
        password: input.password,
        displayName: input.displayName,
        disabled: false,
      });
      effectiveUid = canonicalUser.uid;
    } else {
      const created = await adminAuth.createUser({
        email: canonicalEmail,
        password: input.password,
        displayName: input.displayName,
        emailVerified: false,
        disabled: false,
      });
      effectiveUid = created.uid;
    }
  } catch (err) {
    if (isBackendAuthAdminUnavailableError(err)) {
      adminAuthAdminUnavailable = true;
    }
    throw err;
  }

  const staleUidSet = new Set<string>();

  // Delete all legacy revision accounts (_1.._6) so revisions never accumulate
  for (const revUser of revisionUsers) {
    if (revUser.uid !== effectiveUid) {
      staleUidSet.add(revUser.uid);
      await adminAuth.deleteUser(revUser.uid).catch(() => undefined);
    }
  }

  // If previously linked UID differs and is a managed portal email, remove the old Auth user
  if (input.previousLinkedUid && input.previousLinkedUid !== effectiveUid) {
    staleUidSet.add(input.previousLinkedUid);
    const oldUser = await adminAuth.getUser(input.previousLinkedUid).catch(() => null);
    if (oldUser && isManagedPortalEmail(oldUser.email)) {
      await adminAuth.deleteUser(oldUser.uid).catch(() => undefined);
    }
  }

  return {
    uid: effectiveUid,
    canonicalEmail,
    staleUids: Array.from(staleUidSet),
  };
}

async function deleteLegacyCredentialDocs(input: {
  uids: string[];
  identifier?: string;
  role?: 'guru' | 'siswa';
}): Promise<void> {
  const refs = new Map<string, DocumentReference>();
  for (const uid of input.uids) {
    if (isValidId(uid)) {
      refs.set(uid, adminDb.doc(`managedCredentials/${uid}`));
    }
  }
  if (input.identifier && input.role) {
    const byIdSnap = await adminDb
      .collection('managedCredentials')
      .where('identifier', '==', input.identifier)
      .where('role', '==', input.role)
      .get()
      .catch(() => null);
    if (byIdSnap) {
      for (const d of byIdSnap.docs) {
        refs.set(d.id, d.ref);
      }
    }
  }
  if (refs.size > 0) {
    await commitDeletesInChunks(Array.from(refs.values()));
  }
}

async function processStudentAccountUpsert(input: {
  caller: CallerContext;
  studentId: string;
  password: string;
}): Promise<{
  studentId: string;
  studentUid: string;
  nisn: string;
  fullName: string;
  classId: string;
  className: string;
  password: string;
}> {
  if (!isValidId(input.studentId)) {
    throw new HttpError(400, 'ID siswa tidak valid.');
  }
  const cleanPassword = validatePassword(input.password);

  const studentRef = adminDb.doc(`students/${input.studentId}`);
  const studentSnap = await studentRef.get();
  if (!studentSnap.exists) {
    throw new HttpError(404, 'Data siswa tidak ditemukan di database.');
  }
  const studentData = studentSnap.data()!;
  assertCallerCanManageStudent(input.caller, studentData);

  const cleanNisn = normalizeNisn(studentData.nisn);
  if (!isValidNisn(cleanNisn)) {
    throw new HttpError(
      400,
      `NISN siswa "${String(studentData.fullName || input.studentId)}" tidak valid (minimal 4 karakter).`
    );
  }

  const safeName = clampString(studentData.fullName || 'Siswa Madrasah', 100) || 'Siswa Madrasah';
  const classId = typeof studentData.classId === 'string' ? studentData.classId : '';
  const safeClass = clampString(studentData.className || '', 80);
  const previousLinkedUid =
    typeof studentData.studentUid === 'string' ? studentData.studentUid.trim() : '';

  const { uid: effectiveUid, canonicalEmail, staleUids } =
    await resolveAndUpsertCanonicalAuthAccount({
      cleanId: cleanNisn,
      domain: NISN_DOMAIN,
      password: cleanPassword,
      displayName: safeName,
      previousLinkedUid,
    });

  const userRef = adminDb.doc(`users/${effectiveUid}`);
  const publicRef = adminDb.doc(`publicProfiles/${effectiveUid}`);
  const existingUserSnap = await userRef.get();

  const batch = adminDb.batch();
  if (existingUserSnap.exists) {
    batch.update(userRef, {
      email: canonicalEmail,
      displayName: safeName,
      role: 'siswa',
      linkedStudentIds: [input.studentId],
      classIds: classId ? [classId] : [],
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid: effectiveUid,
      email: canonicalEmail,
      displayName: safeName,
      role: 'siswa',
      linkedStudentIds: [input.studentId],
      classIds: classId ? [classId] : [],
      assignedSubjects: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  batch.set(
    publicRef,
    {
      uid: effectiveUid,
      displayName: safeName,
      roleLabel: 'Siswa',
      departmentOrClass: safeClass,
      isPublic: true,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  batch.update(studentRef, {
    studentUid: effectiveUid,
    updatedAt: FieldValue.serverTimestamp(),
  });

  for (const oldUid of staleUids) {
    if (oldUid !== effectiveUid && isValidId(oldUid)) {
      batch.delete(adminDb.doc(`users/${oldUid}`));
      batch.delete(adminDb.doc(`publicProfiles/${oldUid}`));
    }
  }

  await batch.commit();
  await deleteLegacyCredentialDocs({
    uids: [effectiveUid, ...staleUids],
    identifier: cleanNisn,
    role: 'siswa',
  });
  await backfillStudentRecordsAdmin(input.studentId, effectiveUid);

  return {
    studentId: input.studentId,
    studentUid: effectiveUid,
    nisn: cleanNisn,
    fullName: safeName,
    classId,
    className: safeClass,
    password: cleanPassword,
  };
}

async function processTeacherAccountReset(input: {
  caller: CallerContext;
  teacherId: string;
  password: string;
}): Promise<{
  teacherId: string;
  teacherUid: string;
  nik: string;
  fullName: string;
  password: string;
}> {
  if (!input.caller.isAdmin) {
    throw new HttpError(403, 'Hanya Admin Madrasah yang dapat mereset password akun Guru.');
  }
  if (!isValidId(input.teacherId)) {
    throw new HttpError(400, 'ID guru tidak valid.');
  }
  const cleanPassword = validatePassword(input.password);

  const teacherRef = adminDb.doc(`teachers/${input.teacherId}`);
  const teacherSnap = await teacherRef.get();
  if (!teacherSnap.exists) {
    throw new HttpError(404, 'Data guru tidak ditemukan di database.');
  }
  const teacherData = teacherSnap.data()!;
  const cleanNik = normalizeNik(teacherData.nik || teacherData.nuptkNpkPegId || '');
  if (!isValidNik(cleanNik)) {
    throw new HttpError(400, 'NIK guru tidak valid (minimal 4 karakter huruf/angka).');
  }

  const safeName = clampString(teacherData.fullName || 'Guru Madrasah', 100) || 'Guru Madrasah';
  const safePosition = clampString(teacherData.position || 'Guru', 80);
  const previousLinkedUid =
    typeof teacherData.teacherUid === 'string' ? teacherData.teacherUid.trim() : '';

  let prevClassIds: string[] = [];
  let prevSubjects: string[] = [];
  if (previousLinkedUid) {
    const oldUserSnap = await adminDb.doc(`users/${previousLinkedUid}`).get().catch(() => null);
    if (oldUserSnap?.exists) {
      const uData = oldUserSnap.data();
      if (Array.isArray(uData?.classIds)) prevClassIds = uData.classIds as string[];
      if (Array.isArray(uData?.assignedSubjects)) prevSubjects = uData.assignedSubjects as string[];
    }
  }

  const { uid: effectiveUid, canonicalEmail, staleUids } =
    await resolveAndUpsertCanonicalAuthAccount({
      cleanId: cleanNik,
      domain: NIK_DOMAIN,
      password: cleanPassword,
      displayName: safeName,
      previousLinkedUid,
    });

  const userRef = adminDb.doc(`users/${effectiveUid}`);
  const publicRef = adminDb.doc(`publicProfiles/${effectiveUid}`);
  const existingUserSnap = await userRef.get();
  const existingUserData = existingUserSnap.exists ? existingUserSnap.data() : undefined;

  const resolvedClassIds =
    Array.isArray(existingUserData?.classIds) && existingUserData.classIds.length > 0
      ? (existingUserData.classIds as string[])
      : prevClassIds;
  const resolvedSubjects =
    Array.isArray(existingUserData?.assignedSubjects) && existingUserData.assignedSubjects.length > 0
      ? (existingUserData.assignedSubjects as string[])
      : prevSubjects;

  const batch = adminDb.batch();
  if (existingUserSnap.exists) {
    batch.update(userRef, {
      email: canonicalEmail,
      displayName: safeName,
      role: 'guru',
      linkedStudentIds: [],
      classIds: resolvedClassIds,
      assignedSubjects: resolvedSubjects,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid: effectiveUid,
      email: canonicalEmail,
      displayName: safeName,
      role: 'guru',
      linkedStudentIds: [],
      classIds: resolvedClassIds,
      assignedSubjects: resolvedSubjects,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  batch.set(
    publicRef,
    {
      uid: effectiveUid,
      displayName: safeName,
      roleLabel: 'Guru',
      departmentOrClass: safePosition,
      isPublic: true,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  batch.update(teacherRef, {
    nik: cleanNik,
    teacherUid: effectiveUid,
    updatedAt: FieldValue.serverTimestamp(),
  });

  // Migrate homeroom/teacherUid references if UID changed
  if (previousLinkedUid && previousLinkedUid !== effectiveUid) {
    const classSnap = await adminDb
      .collection('classes')
      .where('homeroomTeacherUid', '==', previousLinkedUid)
      .get();
    for (const cDoc of classSnap.docs) {
      batch.update(cDoc.ref, {
        homeroomTeacherUid: effectiveUid,
        homeroomTeacherName: safeName,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  for (const oldUid of staleUids) {
    if (oldUid !== effectiveUid && isValidId(oldUid)) {
      batch.delete(adminDb.doc(`users/${oldUid}`));
      batch.delete(adminDb.doc(`publicProfiles/${oldUid}`));
    }
  }

  await batch.commit();
  await deleteLegacyCredentialDocs({
    uids: [effectiveUid, ...staleUids],
    identifier: cleanNik,
    role: 'guru',
  });

  if (previousLinkedUid && previousLinkedUid !== effectiveUid && resolvedClassIds.length > 0) {
    const allClassSnap = await adminDb.collection('classes').get();
    const classDocs = new Map<string, DocumentData>(allClassSnap.docs.map((d) => [d.id, d.data()]));
    await syncTeacherUidAcrossClassCollectionsAdmin({
      teacherUid: effectiveUid,
      addClassIds: resolvedClassIds,
      removeClassIds: [],
      classDocs,
    });
    await syncTeacherUidAcrossClassCollectionsAdmin({
      teacherUid: previousLinkedUid,
      addClassIds: [],
      removeClassIds: resolvedClassIds,
      classDocs,
    });
  }

  return {
    teacherId: input.teacherId,
    teacherUid: effectiveUid,
    nik: cleanNik,
    fullName: safeName,
    password: cleanPassword,
  };
}

async function processTeacherProvisionWithClasses(input: {
  caller: CallerContext;
  teacherId?: string;
  fullName: string;
  nik: string;
  position?: string;
  gender?: string;
  phone?: string;
  nextOrderNo?: number;
  password: string;
  classIds: string[];
  setAsHomeroom?: boolean;
}): Promise<{
  teacherId: string;
  teacherUid: string;
  nik: string;
  fullName: string;
  classIds: string[];
  classNames: string[];
  isHomeroom: boolean;
  password: string;
}> {
  if (!input.caller.isAdmin) {
    throw new HttpError(403, 'Hanya Admin Madrasah yang berwenang membuat akun Guru.');
  }

  const cleanNik = normalizeNik(input.nik);
  if (!isValidNik(cleanNik)) {
    throw new HttpError(400, 'NIK guru tidak valid (minimal 4 karakter huruf/angka, maksimal 30 karakter).');
  }
  const cleanPassword = validatePassword(input.password);
  const safeName = clampString(input.fullName, 100);
  if (safeName.length < 2) {
    throw new HttpError(400, 'Nama lengkap guru minimal 2 karakter.');
  }
  if (!Array.isArray(input.classIds) || input.classIds.length === 0) {
    throw new HttpError(400, 'Pilih minimal 1 kelas yang diampu guru.');
  }

  const allClassesSnap = await adminDb.collection('classes').get();
  const classDocs = new Map<string, DocumentData>(allClassesSnap.docs.map((d) => [d.id, d.data()]));

  const cleanClassIds = Array.from(new Set(input.classIds.filter((cid) => typeof cid === 'string')))
    .filter((cid) => classDocs.has(cid))
    .slice(0, 15);
  if (cleanClassIds.length === 0) {
    throw new HttpError(400, 'Kelas yang dipilih tidak ditemukan.');
  }
  const classNames = cleanClassIds.map((cid) => String(classDocs.get(cid)?.name || ''));
  const deptLabel = classNames.join(', ').slice(0, 80);

  let existingTeacherData: DocumentData | undefined;
  let targetTeacherId: string;
  if (input.teacherId) {
    if (!isValidId(input.teacherId)) {
      throw new HttpError(400, 'ID guru tidak valid.');
    }
    const tSnap = await adminDb.doc(`teachers/${input.teacherId}`).get();
    if (!tSnap.exists) {
      throw new HttpError(404, 'Data guru di direktori tidak ditemukan.');
    }
    existingTeacherData = tSnap.data();
    targetTeacherId = input.teacherId;
  } else {
    targetTeacherId = `tch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  const previousLinkedUid =
    typeof existingTeacherData?.teacherUid === 'string'
      ? existingTeacherData.teacherUid.trim()
      : '';

  const { uid: effectiveUid, canonicalEmail, staleUids } =
    await resolveAndUpsertCanonicalAuthAccount({
      cleanId: cleanNik,
      domain: NIK_DOMAIN,
      password: cleanPassword,
      displayName: safeName,
      previousLinkedUid,
    });

  const userRef = adminDb.doc(`users/${effectiveUid}`);
  const publicRef = adminDb.doc(`publicProfiles/${effectiveUid}`);
  const teacherRef = adminDb.doc(`teachers/${targetTeacherId}`);
  const existingUserSnap = await userRef.get();

  const prevUserClassIds =
    existingUserSnap.exists && Array.isArray(existingUserSnap.data()?.classIds)
      ? (existingUserSnap.data()!.classIds as string[])
      : [];
  const removedClassIds = prevUserClassIds.filter((cid) => !cleanClassIds.includes(cid));

  const batch = adminDb.batch();
  if (existingUserSnap.exists) {
    batch.update(userRef, {
      email: canonicalEmail,
      displayName: safeName,
      role: 'guru',
      linkedStudentIds: [],
      classIds: cleanClassIds,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid: effectiveUid,
      email: canonicalEmail,
      displayName: safeName,
      role: 'guru',
      linkedStudentIds: [],
      classIds: cleanClassIds,
      assignedSubjects: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  batch.set(
    publicRef,
    {
      uid: effectiveUid,
      displayName: safeName,
      roleLabel: 'Guru',
      departmentOrClass: deptLabel,
      isPublic: true,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  const safePosition = input.setAsHomeroom
    ? clampString(`Wali Kelas ${classNames[0]}`, 100)
    : clampString(input.position || existingTeacherData?.position || 'Guru Kelas', 100) ||
      'Guru Kelas';

  if (existingTeacherData) {
    batch.update(teacherRef, {
      nik: cleanNik,
      teacherUid: effectiveUid,
      position: input.setAsHomeroom ? safePosition : existingTeacherData.position,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    const today = new Date().toISOString().slice(0, 10);
    batch.set(teacherRef, {
      id: targetTeacherId,
      orderNo: Math.max(0, Math.min(99999, Math.round(Number(input.nextOrderNo) || 1))),
      fullName: safeName,
      birthPlace: '',
      birthDate: '',
      gender: input.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki',
      nik: cleanNik,
      nuptkNpkPegId: cleanNik,
      tmt: today,
      position: safePosition,
      phone: clampString(input.phone || '', 25),
      address: '',
      teacherUid: effectiveUid,
      isActive: true,
      createdBy: sanitizeIdToken(input.caller.uid, 'admin'),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  if (input.setAsHomeroom) {
    for (const cid of cleanClassIds) {
      batch.update(adminDb.doc(`classes/${cid}`), {
        homeroomTeacherUid: effectiveUid,
        homeroomTeacherName: safeName,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  for (const oldUid of staleUids) {
    if (oldUid !== effectiveUid && isValidId(oldUid)) {
      batch.delete(adminDb.doc(`users/${oldUid}`));
      batch.delete(adminDb.doc(`publicProfiles/${oldUid}`));
    }
  }

  await batch.commit();
  await deleteLegacyCredentialDocs({
    uids: [effectiveUid, ...staleUids],
    identifier: cleanNik,
    role: 'guru',
  });

  await syncTeacherUidAcrossClassCollectionsAdmin({
    teacherUid: effectiveUid,
    addClassIds: cleanClassIds,
    removeClassIds: removedClassIds,
    classDocs,
  });

  return {
    teacherId: targetTeacherId,
    teacherUid: effectiveUid,
    nik: cleanNik,
    fullName: safeName,
    classIds: cleanClassIds,
    classNames,
    isHomeroom: Boolean(input.setAsHomeroom),
    password: cleanPassword,
  };
}

async function clearSingleStudentAuthAndLinks(input: {
  caller: CallerContext;
  studentId: string;
}): Promise<boolean> {
  if (!isValidId(input.studentId)) {
    throw new HttpError(400, 'ID siswa tidak valid.');
  }

  const studentRef = adminDb.doc(`students/${input.studentId}`);
  const studentSnap = await studentRef.get();
  if (!studentSnap.exists) {
    throw new HttpError(404, 'Data siswa tidak ditemukan.');
  }
  const studentData = studentSnap.data()!;
  assertCallerCanManageStudent(input.caller, studentData);

  const cleanNisn = normalizeNisn(studentData.nisn);
  const existingUid = typeof studentData.studentUid === 'string' ? studentData.studentUid.trim() : '';
  const uidSet = new Set<string>();
  if (existingUid && isValidId(existingUid)) {
    uidSet.add(existingUid);
  }

  if (adminAuthAdminUnavailable) {
    throw new HttpError(
      403,
      'Manajemen Firebase Auth Admin pada server tidak tersedia di lingkungan pratinjau.'
    );
  }

  if (isValidNisn(cleanNisn)) {
    const emails = getAllCandidateEmails(cleanNisn, NISN_DOMAIN);
    try {
      const lookup = await adminAuth.getUsers(emails.map((email) => ({ email })));
      for (const u of lookup.users) {
        uidSet.add(u.uid);
        await adminAuth.deleteUser(u.uid).catch(() => undefined);
      }
    } catch (err) {
      if (isBackendAuthAdminUnavailableError(err)) {
        adminAuthAdminUnavailable = true;
      }
      throw err;
    }
  }

  if (existingUid && isValidId(existingUid)) {
    const linkedAuth = await adminAuth.getUser(existingUid).catch(() => null);
    if (linkedAuth && isManagedPortalEmail(linkedAuth.email)) {
      await adminAuth.deleteUser(linkedAuth.uid).catch(() => undefined);
    }
  }

  const batch = adminDb.batch();
  let hadChanges = Boolean(existingUid);
  if (existingUid) {
    batch.update(studentRef, {
      studentUid: '',
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  for (const uid of uidSet) {
    hadChanges = true;
    batch.delete(adminDb.doc(`users/${uid}`));
    batch.delete(adminDb.doc(`publicProfiles/${uid}`));
  }
  await batch.commit();

  await deleteLegacyCredentialDocs({
    uids: Array.from(uidSet),
    identifier: cleanNisn || undefined,
    role: 'siswa',
  });

  return hadChanges;
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });

  const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  const API_RATE_WINDOW_MS = 60_000;
  const API_RATE_MAX_REQUESTS = 90;

  app.use('/api', (req, res, next) => {
    const now = Date.now();
    const forwardedFor = req.headers['x-forwarded-for'];
    const rawIp = Array.isArray(forwardedFor)
      ? forwardedFor[0]
      : typeof forwardedFor === 'string'
      ? forwardedFor.split(',')[0]
      : req.socket.remoteAddress || 'unknown';
    const authKey =
      typeof req.headers.authorization === 'string' && req.headers.authorization.length >= 16
        ? req.headers.authorization.slice(-16)
        : 'anon';
    const key = `${rawIp.trim()}:${authKey}`;

    if (apiRateBuckets.size > 2000) {
      for (const [k, v] of apiRateBuckets) {
        if (v.resetAt <= now) apiRateBuckets.delete(k);
      }
    }

    const current = apiRateBuckets.get(key);
    if (!current || current.resetAt <= now) {
      apiRateBuckets.set(key, { count: 1, resetAt: now + API_RATE_WINDOW_MS });
      next();
      return;
    }

    if (current.count >= API_RATE_MAX_REQUESTS) {
      const retrySec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Terlalu banyak permintaan ke server. Silakan tunggu ${retrySec} detik lalu coba lagi.`,
      });
      return;
    }

    current.count += 1;
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.post('/api/passwords/reset', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const role = body.role;
      const newPassword = validatePassword(body.newPassword);

      if (role === 'guru') {
        const teacherId = typeof body.teacherId === 'string' ? body.teacherId : '';
        const out = await processTeacherAccountReset({
          caller,
          teacherId,
          password: newPassword,
        });
        res.json({
          success: true,
          message: 'Password Guru (NIK) berhasil diperbarui di server Auth tanpa menyimpan teks password.',
          newPassword: out.password,
          authUpdated: true,
          identifier: out.nik,
          fullName: out.fullName,
          role: 'guru',
          uid: out.teacherUid,
        });
        return;
      }

      if (role === 'siswa') {
        const studentId = typeof body.studentId === 'string' ? body.studentId : '';
        const out = await processStudentAccountUpsert({
          caller,
          studentId,
          password: newPassword,
        });
        res.json({
          success: true,
          message: 'Password Siswa (NISN) berhasil diperbarui di server Auth tanpa menyimpan teks password.',
          newPassword: out.password,
          authUpdated: true,
          identifier: out.nisn,
          fullName: out.fullName,
          role: 'siswa',
          uid: out.studentUid,
        });
        return;
      }

      throw new HttpError(400, 'Role target harus "guru" atau "siswa".');
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/batch-students', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const items = Array.isArray(body.items) ? body.items : null;
      if (!items || items.length === 0) {
        throw new HttpError(400, 'Daftar siswa tidak boleh kosong.');
      }
      if (items.length > MAX_BATCH_SIZE) {
        throw new HttpError(400, `Maksimal ${MAX_BATCH_SIZE} siswa per proses batch.`);
      }

      const results: Array<{
        success: boolean;
        message: string;
        newPassword: string;
        authUpdated: boolean;
        identifier: string;
        fullName: string;
        role: 'siswa';
        studentId: string;
        studentUid: string;
        className: string;
      }> = [];
      const failures: Array<{ studentId: string; nisn: string; fullName: string; reason: string }> = [];

      for (const rawItem of items) {
        const item =
          rawItem && typeof rawItem === 'object' ? (rawItem as Record<string, unknown>) : {};
        const studentId = typeof item.studentId === 'string' ? item.studentId : '';
        const password = typeof item.password === 'string' ? item.password : '';
        const fallbackName = typeof item.fullName === 'string' ? item.fullName : studentId;
        const fallbackNisn = typeof item.nisn === 'string' ? item.nisn : '-';
        try {
          const out = await processStudentAccountUpsert({
            caller,
            studentId,
            password,
          });
          results.push({
            success: true,
            message: 'Password Siswa (NISN) berhasil diperbarui.',
            newPassword: out.password,
            authUpdated: true,
            identifier: out.nisn,
            fullName: out.fullName,
            role: 'siswa',
            studentId: out.studentId,
            studentUid: out.studentUid,
            className: out.className,
          });
        } catch (err) {
          if (isBackendAuthAdminUnavailableError(err)) {
            throw err;
          }
          const { message } = formatBackendError(err);
          failures.push({
            studentId,
            nisn: fallbackNisn,
            fullName: fallbackName,
            reason: message,
          });
        }
      }

      res.json({ results, failures });
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/provision-student', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const studentId = typeof body.studentId === 'string' ? body.studentId : '';
      const password = typeof body.password === 'string' ? body.password : '';

      const out = await processStudentAccountUpsert({
        caller,
        studentId,
        password,
      });

      res.json({
        studentId: out.studentId,
        studentUid: out.studentUid,
        nisn: out.nisn,
        fullName: out.fullName,
        className: out.className,
        password: out.password,
      });
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/provision-teacher', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const out = await processTeacherProvisionWithClasses({
        caller,
        teacherId: typeof body.teacherId === 'string' ? body.teacherId : undefined,
        fullName: typeof body.fullName === 'string' ? body.fullName : '',
        nik: typeof body.nik === 'string' ? body.nik : '',
        position: typeof body.position === 'string' ? body.position : undefined,
        gender: typeof body.gender === 'string' ? body.gender : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        nextOrderNo: typeof body.nextOrderNo === 'number' ? body.nextOrderNo : undefined,
        password: typeof body.password === 'string' ? body.password : '',
        classIds: Array.isArray(body.classIds)
          ? body.classIds.filter((c): c is string => typeof c === 'string')
          : [],
        setAsHomeroom: Boolean(body.setAsHomeroom),
      });
      res.json(out);
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/provision-teacher-batch', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      if (!caller.isAdmin) {
        throw new HttpError(403, 'Hanya Admin Madrasah yang berwenang membuat akun Guru.');
      }
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const entries = Array.isArray(body.entries) ? body.entries : null;
      if (!entries || entries.length === 0) {
        throw new HttpError(400, 'Daftar guru tidak boleh kosong.');
      }
      if (entries.length > MAX_BATCH_SIZE) {
        throw new HttpError(400, `Maksimal ${MAX_BATCH_SIZE} guru per proses batch.`);
      }

      const created = [];
      const failed = [];
      for (const raw of entries) {
        const entry = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
        const teacherId = typeof entry.teacherId === 'string' ? entry.teacherId : '';
        const nik = typeof entry.nik === 'string' ? entry.nik : '';
        const fullName = typeof entry.fullName === 'string' ? entry.fullName : teacherId;
        const password = typeof entry.password === 'string' ? entry.password : '';
        const classIds = Array.isArray(entry.classIds)
          ? entry.classIds.filter((c): c is string => typeof c === 'string')
          : [];
        try {
          const out = await processTeacherProvisionWithClasses({
            caller,
            teacherId,
            fullName,
            nik,
            password,
            classIds,
            setAsHomeroom: Boolean(entry.setAsHomeroom),
          });
          created.push(out);
        } catch (err) {
          if (isBackendAuthAdminUnavailableError(err)) {
            throw err;
          }
          const { message } = formatBackendError(err);
          failed.push({
            teacherId,
            nik: nik || '-',
            fullName,
            reason: message,
          });
        }
      }

      res.json({ created, failed });
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/clear-student', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const studentId = typeof body.studentId === 'string' ? body.studentId : '';
      const cleared = await clearSingleStudentAuthAndLinks({ caller, studentId });
      res.json({ cleared });
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/clear-student-batch', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const studentIds = Array.isArray(body.studentIds)
        ? body.studentIds.filter((s): s is string => typeof s === 'string')
        : [];
      if (studentIds.length === 0) {
        res.json({ clearedCount: 0, failedCount: 0 });
        return;
      }
      if (studentIds.length > MAX_BATCH_SIZE) {
        throw new HttpError(400, `Maksimal ${MAX_BATCH_SIZE} siswa per penghapusan batch.`);
      }

      let clearedCount = 0;
      let failedCount = 0;
      for (const studentId of studentIds) {
        try {
          const didClear = await clearSingleStudentAuthAndLinks({ caller, studentId });
          if (didClear) clearedCount++;
        } catch (err) {
          if (isBackendAuthAdminUnavailableError(err)) {
            throw err;
          }
          failedCount++;
        }
      }

      res.json({ clearedCount, failedCount });
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/passwords/clear-legacy-students', async (req: Request, res: Response) => {
    try {
      const caller = await authenticateCaller(req);
      if (!caller.isAdmin) {
        throw new HttpError(403, 'Hanya Admin Madrasah yang dapat menjalankan pembersihan migrasi.');
      }

      const legacyMigrationRef = adminDb.doc(`systemMigrations/${LEGACY_STUDENT_PW_MIGRATION_ID}`);
      const scrubMigrationRef = adminDb.doc(`systemMigrations/${SCRUB_PLAINTEXT_MIGRATION_ID}`);
      const [legacySnap, scrubSnap] = await Promise.all([
        legacyMigrationRef.get(),
        scrubMigrationRef.get(),
      ]);

      let clearedCount = 0;
      let ran = false;

      if (!legacySnap.exists) {
        ran = true;
        const [studentsSnap, usersSnap] = await Promise.all([
          adminDb.collection('students').get(),
          adminDb.collection('users').where('role', '==', 'siswa').get(),
        ]);

        const uidsToDelete = new Set<string>();
        const studentPatches: Array<{ ref: DocumentReference; data: DocumentData }> = [];
        for (const sDoc of studentsSnap.docs) {
          const data = sDoc.data();
          if (typeof data.studentUid === 'string' && data.studentUid.trim()) {
            uidsToDelete.add(data.studentUid.trim());
            studentPatches.push({
              ref: sDoc.ref,
              data: { studentUid: '', updatedAt: FieldValue.serverTimestamp() },
            });
          }
        }
        for (const uDoc of usersSnap.docs) {
          uidsToDelete.add(uDoc.id);
        }

        // Delete Firebase Auth student accounts via Admin SDK when available
        if (!adminAuthAdminUnavailable) {
          for (const uid of uidsToDelete) {
            try {
              const authUser = await adminAuth.getUser(uid);
              if (authUser && (authUser.email || '').toLowerCase().endsWith(`@${NISN_DOMAIN}`)) {
                await adminAuth.deleteUser(uid).catch(() => undefined);
              }
            } catch (err) {
              if (isBackendAuthAdminUnavailableError(err)) {
                adminAuthAdminUnavailable = true;
                break;
              }
            }
          }
        }

        if (studentPatches.length > 0) {
          await commitUpdatesInChunks(studentPatches);
        }

        const docDeletes: DocumentReference[] = [];
        for (const uid of uidsToDelete) {
          docDeletes.push(adminDb.doc(`users/${uid}`), adminDb.doc(`publicProfiles/${uid}`));
        }
        if (docDeletes.length > 0) {
          await commitDeletesInChunks(docDeletes);
        }

        clearedCount = Math.max(studentPatches.length, usersSnap.size);
        await legacyMigrationRef.set({
          id: LEGACY_STUDENT_PW_MIGRATION_ID,
          completedBy: sanitizeIdToken(caller.uid, 'admin'),
          clearedCount,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      // Always ensure any legacy plaintext managedCredentials docs are scrubbed once
      let scrubbedCreds = 0;
      if (!scrubSnap.exists) {
        const credsSnap = await adminDb.collection('managedCredentials').get();
        if (!credsSnap.empty) {
          await commitDeletesInChunks(credsSnap.docs.map((d) => d.ref));
          scrubbedCreds = credsSnap.size;
        }
        await scrubMigrationRef.set({
          id: SCRUB_PLAINTEXT_MIGRATION_ID,
          completedBy: sanitizeIdToken(caller.uid, 'admin'),
          clearedCount: scrubbedCreds,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      res.json({ ran, clearedCount, scrubbedCreds });
    } catch (err) {
      const { status, message } = formatBackendError(err);
      res.status(status).json({ error: message });
    }
  });

  registerPushRoutes(app, adminAuth, __dirname);

  return app;
}

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distIndex);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distIndex);
    });
  } else {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-off',
              transform(code: string, id: string) {
                if (id.endsWith('/dist/client/client.mjs')) {
                  return code
                    .replace(
                      'createConnection: () => new WebSocket(`${socketProtocol}://${socketHost}?token=${wsToken}`, "vite-hmr"),',
                      'createConnection: () => ({ readyState: 1, OPEN: 1, addEventListener() {}, send() {}, close() {} }),'
                    )
                    .replace(
                      'createConnection: () => new WebSocket(`${socketProtocol}://${directSocketHost}?token=${wsToken}`, "vite-hmr"),',
                      'createConnection: () => ({ readyState: 1, OPEN: 1, addEventListener() {}, send() {}, close() {} }),'
                    )
                    .replace(
                      'pingInterval: hmrTimeout',
                      'pingInterval: 2147483647'
                    );
                }
              },
            },
          ]
        : [],
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, ws: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
