import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  User,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  clampString,
  isNikAuthEmail,
  isNisnAuthEmail,
  LIMITS,
  nikToAuthEmail,
  nisnToAuthEmail,
} from '../lib/validation';
import { PortalPreviewMode, RoleInvite, UserProfile, UserRole } from '../types/school';

const BOOTSTRAP_ADMIN_EMAIL = 'hagoyalitu@gmail.com';

function roleToLabel(role: UserRole): 'Admin' | 'Guru' | 'Siswa' | 'Orang Tua' | 'Menunggu Verifikasi' {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'guru':
      return 'Guru';
    case 'siswa':
      return 'Siswa';
    case 'orangtua':
      return 'Orang Tua';
    default:
      return 'Menunggu Verifikasi';
  }
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  isNisnStudentSession: boolean;
  isNikTeacherSession: boolean;
  previewMode: PortalPreviewMode;
  setPreviewMode: (mode: PortalPreviewMode) => void;
  effectiveRole: PortalPreviewMode | 'pending';
  signInWithGoogle: () => Promise<void>;
  signInWithNisn: (nisn: string, password: string) => Promise<boolean>;
  signInWithNik: (nik: string, password: string) => Promise<boolean>;
  changeOwnPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PortalPreviewMode>('admin');

  const syncUserProfile = async (user: User) => {
    const userRef = doc(db, 'users', user.uid);
    const publicRef = doc(db, 'publicProfiles', user.uid);
    const emailLower = (user.email || '').trim().toLowerCase();
    const isNisnAccount = isNisnAuthEmail(emailLower);
    const isNikAccount = isNikAuthEmail(emailLower);
    const isBootstrapAdmin = emailLower === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified;
    const displayName = clampString(
      user.displayName || emailLower.split('@')[0] || 'Pengguna Madrasah',
      LIMITS.DISPLAY_NAME_MAX
    );

    let matchingInvite: RoleInvite | null = null;
    if (emailLower && user.emailVerified && !isBootstrapAdmin && !isNisnAccount && !isNikAccount) {
      try {
        const inviteSnap = await getDocs(
          query(collection(db, 'roleInvites'), where('email', '==', emailLower))
        );
        if (!inviteSnap.empty) {
          matchingInvite = {
            id: inviteSnap.docs[0].id,
            ...inviteSnap.docs[0].data(),
          } as RoleInvite;
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'roleInvites');
      }
    }

    let existingSnap;
    try {
      existingSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }

    if (!existingSnap.exists()) {
      if (isNisnAccount) {
        await firebaseSignOut(auth).catch(() => undefined);
        throw new Error('AUTH_NISN_UNLINKED');
      }
      if (isNikAccount) {
        await firebaseSignOut(auth).catch(() => undefined);
        throw new Error('AUTH_NIK_UNLINKED');
      }

      const assignedRole: UserRole = isBootstrapAdmin
        ? 'admin'
        : matchingInvite
        ? matchingInvite.role
        : 'pending';

      const newUserPayload = {
        uid: user.uid,
        email: emailLower,
        displayName,
        role: assignedRole,
        linkedStudentIds: matchingInvite ? matchingInvite.linkedStudentIds : [],
        classIds: matchingInvite ? matchingInvite.classIds : [],
        assignedSubjects: matchingInvite?.assignedSubjects || [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(userRef, newUserPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }

      try {
        await setDoc(publicRef, {
          uid: user.uid,
          displayName,
          roleLabel: roleToLabel(assignedRole),
          departmentOrClass: '',
          isPublic: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `publicProfiles/${user.uid}`);
      }

      if (assignedRole !== 'pending') {
        setPreviewMode(assignedRole);
      }
      return;
    }

    const currentData = existingSnap.data() as UserProfile;

    // Claim invite if Google user was pending and now has a matching invite
    if (currentData.role === 'pending' && matchingInvite && user.emailVerified) {
      try {
        await updateDoc(userRef, {
          role: matchingInvite.role,
          linkedStudentIds: matchingInvite.linkedStudentIds,
          classIds: matchingInvite.classIds,
          assignedSubjects: matchingInvite.assignedSubjects || [],
          updatedAt: serverTimestamp(),
        });
        await setDoc(
          publicRef,
          {
            uid: user.uid,
            displayName,
            roleLabel: roleToLabel(matchingInvite.role),
            departmentOrClass: '',
            isPublic: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setPreviewMode(matchingInvite.role);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
      return;
    }

    // Ensure publicProfile exists for verified Google users
    if (user.emailVerified) {
      try {
        const pubSnap = await getDoc(publicRef);
        if (!pubSnap.exists()) {
          await setDoc(publicRef, {
            uid: user.uid,
            displayName: currentData.displayName || displayName,
            roleLabel: roleToLabel(currentData.role),
            departmentOrClass: '',
            isPublic: true,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `publicProfiles/${user.uid}`);
      }
    }

    if (currentData.role !== 'pending') {
      setPreviewMode(currentData.role);
    }
  };

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        await syncUserProfile(user);
        unsubProfile = onSnapshot(
          doc(db, 'users', user.uid),
          (snap) => {
            if (snap.exists()) {
              const data = snap.data() as UserProfile;
              setProfile(data);
              if (data.role !== 'admin' && data.role !== 'pending') {
                setPreviewMode(data.role);
              }
            } else {
              setProfile(null);
            }
            setAuthReady(true);
          },
          (err) => {
            handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
          }
        );
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        let msg = rawMsg;
        if (rawMsg.includes('AUTH_NISN_UNLINKED')) {
          msg =
            'Akun NISN Anda belum diaktifkan atau ditautkan oleh Admin/Wali Kelas Madrasah. Hubungi guru/admin untuk membuatkan akun ujian Anda.';
        } else if (rawMsg.includes('AUTH_NIK_UNLINKED')) {
          msg =
            'Akun NIK Guru Anda belum aktif atau ditautkan oleh Admin Madrasah. Hubungi Administrator untuk mengaktifkan akun guru Anda.';
        } else if (
          rawMsg.includes('network-request-failed') ||
          rawMsg.includes('network') ||
          rawMsg.includes('offline')
        ) {
          msg = 'Koneksi jaringan ke server terganggu atau offline. Anda dapat terus menjelajahi portal.';
        } else if (rawMsg.includes('auth/')) {
          msg = 'Gagal memuat autentikasi pengguna. Periksa koneksi internet Anda.';
        } else {
          msg = 'Gagal memuat profil pengguna.';
        }
        setAuthError(msg);
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (!rawMsg.includes('popup-closed-by-user')) {
        let msg = rawMsg;
        if (rawMsg.includes('network-request-failed') || rawMsg.includes('network') || rawMsg.includes('offline')) {
          msg = 'Koneksi jaringan terganggu. Periksa kembali sambungan internet Anda.';
        } else if (rawMsg.includes('popup-blocked')) {
          msg = 'Jendela pop-up masuk diblokir oleh browser. Izinkan pop-up untuk situs ini.';
        } else {
          msg = 'Gagal masuk dengan Google. Periksa koneksi atau coba beberapa saat lagi.';
        }
        setAuthError(msg);
      }
    }
  };

  const signInWithNisn = async (nisn: string, password: string): Promise<boolean> => {
    setAuthError(null);
    const authEmail = nisnToAuthEmail(nisn);
    if (!authEmail) {
      setAuthError('NISN tidak valid. Masukkan 4–20 karakter angka/huruf tanpa spasi.');
      return false;
    }
    if (!password || password.length < 6) {
      setAuthError('Password minimal 6 karakter.');
      return false;
    }

    try {
      await signInWithEmailAndPassword(auth, authEmail, password);
      return true;
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      let msg = 'Gagal masuk dengan NISN dan Password. Periksa kembali data login Anda.';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        msg = 'NISN atau Password tidak sesuai. Pastikan akun NISN Anda sudah dibuat oleh Admin/Guru.';
      } else if (code === 'auth/too-many-requests') {
        msg = 'Terlalu banyak percobaan masuk gagal. Silakan tunggu beberapa menit lalu coba lagi.';
      } else if (code === 'auth/user-disabled') {
        msg = 'Akun siswa ini dinonaktifkan. Hubungi Admin Madrasah.';
      } else if (code === 'auth/operation-not-allowed') {
        msg =
          'Login NISN (Email/Password) belum diaktifkan di Firebase Console proyek ini. Hubungi Administrator Madrasah.';
      } else if (code === 'auth/network-request-failed') {
        msg = 'Koneksi internet terganggu. Periksa sambungan jaringan Anda.';
      }
      setAuthError(msg);
      return false;
    }
  };

  const signInWithNik = async (nik: string, password: string): Promise<boolean> => {
    setAuthError(null);
    const authEmail = nikToAuthEmail(nik);
    if (!authEmail) {
      setAuthError('NIK tidak valid. Masukkan 4–30 karakter angka/huruf tanpa spasi.');
      return false;
    }
    if (!password || password.length < 6) {
      setAuthError('Password minimal 6 karakter.');
      return false;
    }

    try {
      await signInWithEmailAndPassword(auth, authEmail, password);
      return true;
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      let msg = 'Gagal masuk dengan NIK dan Password. Periksa kembali data login Anda.';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        msg = 'NIK atau Password tidak sesuai. Pastikan akun NIK Guru Anda sudah dibuat oleh Admin.';
      } else if (code === 'auth/too-many-requests') {
        msg = 'Terlalu banyak percobaan masuk gagal. Silakan tunggu beberapa menit lalu coba lagi.';
      } else if (code === 'auth/user-disabled') {
        msg = 'Akun guru ini dinonaktifkan. Hubungi Admin Madrasah.';
      } else if (code === 'auth/operation-not-allowed') {
        msg =
          'Login NIK (Email/Password) belum diaktifkan di Firebase Console proyek ini. Hubungi Administrator Madrasah.';
      } else if (code === 'auth/network-request-failed') {
        msg = 'Koneksi internet terganggu. Periksa sambungan jaringan Anda.';
      }
      setAuthError(msg);
      return false;
    }
  };

  const changeOwnPassword = async (currentPassword: string, newPassword: string) => {
    if (!firebaseUser || !firebaseUser.email) {
      throw new Error('Sesi pengguna tidak ditemukan.');
    }
    if (newPassword.length < 6) {
      throw new Error('Password baru minimal 6 karakter.');
    }
    try {
      const cred = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
      await reauthenticateWithCredential(firebaseUser, cred);
      await updatePassword(firebaseUser, newPassword);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        throw new Error('Password lama tidak sesuai.');
      }
      if (code === 'auth/weak-password') {
        throw new Error('Password baru terlalu lemah. Minimal 6 karakter.');
      }
      throw err instanceof Error ? err : new Error('Gagal mengubah password.');
    }
  };

  const signOut = async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
    setProfile(null);
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      await syncUserProfile(firebaseUser);
    }
  };

  const clearAuthError = () => {
    setAuthError(null);
  };

  const isNisnStudentSession = Boolean(firebaseUser?.email && isNisnAuthEmail(firebaseUser.email));
  const isNikTeacherSession = Boolean(firebaseUser?.email && isNikAuthEmail(firebaseUser.email));

  const effectiveRole: PortalPreviewMode | 'pending' = !profile
    ? 'pending'
    : profile.role === 'admin'
    ? previewMode
    : profile.role;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        authError,
        isNisnStudentSession,
        isNikTeacherSession,
        previewMode,
        setPreviewMode,
        effectiveRole,
        signInWithGoogle,
        signInWithNisn,
        signInWithNik,
        changeOwnPassword,
        signOut,
        refreshProfile,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}
