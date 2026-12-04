import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const STUDENT_PROVISIONER_APP_NAME = 'StudentAuthProvisioner';

function getStudentProvisionerAuth() {
  const existing = getApps().find((a) => a.name === STUDENT_PROVISIONER_APP_NAME);
  const secondaryApp = existing || initializeApp(firebaseConfig, STUDENT_PROVISIONER_APP_NAME);
  return getAuth(secondaryApp);
}

export async function provisionManagedAuthAccount(input: {
  authEmail: string;
  password: string;
  displayName: string;
  accountLabel?: string;
}): Promise<string> {
  const secondaryAuth = getStudentProvisionerAuth();
  const label = input.accountLabel || 'NISN / NIK';
  try {
    try {
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        input.authEmail,
        input.password
      );
      if (input.displayName.trim()) {
        await updateProfile(cred.user, {
          displayName: input.displayName.trim().slice(0, 100),
        }).catch(() => undefined);
      }
      return cred.user.uid;
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        try {
          const existingCred = await signInWithEmailAndPassword(
            secondaryAuth,
            input.authEmail,
            input.password
          );
          if (input.displayName.trim()) {
            await updateProfile(existingCred.user, {
              displayName: input.displayName.trim().slice(0, 100),
            }).catch(() => undefined);
          }
          return existingCred.user.uid;
        } catch {
          throw new Error(
            `Akun login untuk ${label} ini sudah terdaftar sebelumnya dengan password berbeda. Masukkan password yang sama untuk menautkan ulang, atau gunakan ${label} lain.`
          );
        }
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Penyedia login Email/Password belum diaktifkan di Firebase Console. Aktifkan terlebih dahulu di Firebase Console → Authentication → Sign-in method → Email/Password.'
        );
      }
      if (code === 'auth/weak-password') {
        throw new Error('Password terlalu lemah. Minimal 6 karakter.');
      }
      throw err instanceof Error ? err : new Error(`Gagal membuat akun login ${label}.`);
    }
  } finally {
    await firebaseSignOut(secondaryAuth).catch(() => undefined);
  }
}

export async function provisionStudentAuthAccount(input: {
  authEmail: string;
  password: string;
  displayName: string;
}): Promise<string> {
  return provisionManagedAuthAccount({
    ...input,
    accountLabel: 'NISN siswa',
  });
}

export async function provisionTeacherAuthAccount(input: {
  authEmail: string;
  password: string;
  displayName: string;
}): Promise<string> {
  return provisionManagedAuthAccount({
    ...input,
    accountLabel: 'NIK guru',
  });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore connection failed: client is offline. Periksa konfigurasi Firebase Anda.');
      return false;
    }
    return true;
  }
}

void testConnection();
