import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ID_PATTERN, LIMITS, clampString, makeDocId } from '../lib/validation';
import { DriveLinkCategory } from '../types/school';

export const DRIVE_LINK_CATEGORIES: DriveLinkCategory[] = [
  'Arsip Madrasah',
  'Keuangan & BOS',
  'Akademik & Kurikulum',
  'EMIS & Data',
  'Surat & SK',
  'Dokumentasi',
  'Lainnya',
];

export function normalizeDriveUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function isValidHttpUrl(url: string): boolean {
  if (!url || url.length < 10 || url.length > LIMITS.DRIVE_LINK_URL_MAX) return false;
  if (!/^https?:\/\/.+/i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getSafeHref(url: string): string {
  return isValidHttpUrl(url) ? url : '#';
}

function normalizeCategory(value: string): DriveLinkCategory {
  return DRIVE_LINK_CATEGORIES.includes(value as DriveLinkCategory)
    ? (value as DriveLinkCategory)
    : 'Arsip Madrasah';
}

export interface SaveDriveLinkInput {
  id?: string;
  title: string;
  url: string;
  category: DriveLinkCategory;
  notes?: string;
  isPinned?: boolean;
}

export async function saveDriveLink(
  input: SaveDriveLinkInput,
  actorUid: string,
  actorName: string
): Promise<string> {
  if (!ID_PATTERN.test(actorUid)) {
    throw new Error('Identitas pengguna tidak valid.');
  }

  const title = clampString(input.title || '', LIMITS.DRIVE_LINK_TITLE_MAX);
  if (title.length < 2) {
    throw new Error('Nama folder atau file wajib diisi (minimal 2 karakter).');
  }

  const normalizedUrl = clampString(normalizeDriveUrl(input.url), LIMITS.DRIVE_LINK_URL_MAX);
  if (!isValidHttpUrl(normalizedUrl)) {
    throw new Error('Link tidak valid. Masukkan link lengkap (contoh: https://drive.google.com/...).');
  }

  const category = normalizeCategory(input.category);
  const notes = clampString(input.notes || '', LIMITS.DRIVE_LINK_NOTES_MAX);
  const isPinned = Boolean(input.isPinned);
  const cleanActorName = clampString(actorName || 'Admin', LIMITS.DISPLAY_NAME_MAX) || 'Admin';

  const isUpdate = Boolean(input.id && ID_PATTERN.test(input.id));
  const linkId = isUpdate ? (input.id as string) : makeDocId('drv');
  const linkRef = doc(db, 'driveLinks', linkId);

  try {
    if (isUpdate) {
      await updateDoc(linkRef, {
        title,
        url: normalizedUrl,
        category,
        notes,
        isPinned,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(linkRef, {
        id: linkId,
        title,
        url: normalizedUrl,
        category,
        notes,
        isPinned,
        createdBy: actorUid,
        createdByName: cleanActorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return linkId;
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `driveLinks/${linkId}`);
  }
}

export async function toggleDriveLinkPin(linkId: string, isPinned: boolean): Promise<void> {
  if (!ID_PATTERN.test(linkId)) {
    throw new Error('ID link Drive tidak valid.');
  }
  const linkRef = doc(db, 'driveLinks', linkId);
  try {
    await updateDoc(linkRef, {
      isPinned: Boolean(isPinned),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `driveLinks/${linkId}`);
  }
}

export async function deleteDriveLink(linkId: string): Promise<void> {
  if (!ID_PATTERN.test(linkId)) {
    throw new Error('ID link Drive tidak valid.');
  }
  const linkRef = doc(db, 'driveLinks', linkId);
  try {
    await deleteDoc(linkRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `driveLinks/${linkId}`);
  }
}
