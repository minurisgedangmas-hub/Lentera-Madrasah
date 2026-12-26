export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
export const YEAR_PATTERN = /^[0-9]{4}$/;

export const LIMITS = {
  ID_MAX: 128,
  EMAIL_MAX: 160,
  DISPLAY_NAME_MAX: 100,
  CLASS_NAME_MAX: 60,
  ACADEMIC_YEAR_MAX: 20,
  NISN_MIN: 4,
  NISN_MAX: 20,
  NIK_MAX: 30,
  STUDENT_ID_NUMBER_MAX: 30,
  SUBJECT_MAX: 60,
  GRADE_TITLE_MAX: 120,
  GRADE_NOTES_MAX: 400,
  ATTENDANCE_NOTES_MAX: 300,
  ANNOUNCEMENT_TITLE_MAX: 140,
  ANNOUNCEMENT_CONTENT_MAX: 2000,
  ANNOUNCEMENT_LOCATION_MAX: 120,
  EVENT_DATE_MAX: 20,
  NOTIFICATION_TITLE_MAX: 140,
  NOTIFICATION_MESSAGE_MAX: 400,
  YAYASAN_MAX: 140,
  MADRASAH_NAME_MAX: 140,
  NSM_MAX: 30,
  NPSN_MAX: 20,
  ADDRESS_MAX: 300,
  HEADMASTER_MAX: 120,
  LOGO_URL_MAX: 500,
  DRIVE_URL_MAX: 500,
  CONTENT_TEXT_MAX: 2000,
  PHONE_MAX: 50,
  LINKED_STUDENTS_MAX: 10,
  CLASS_IDS_MAX: 15,
  SUBJECTS_MAX: 20,
  PARENT_UIDS_MAX: 4,
  TEACHER_UIDS_MAX: 20,
  READ_BY_MAX: 1000,
  TEACHER_ORDER_MAX: 99999,
  TEACHER_BIRTH_PLACE_MAX: 100,
  TEACHER_DATE_MAX: 25,
  TEACHER_ID_NUMBER_MAX: 50,
  TEACHER_POSITION_MAX: 100,
  TEACHER_PHONE_MAX: 25,
  TEACHER_ADDRESS_MAX: 300,
  PARENT_NAME_MAX: 120,
  SCHOOL_NAME_MAX: 140,
  MUTATION_REASON_MAX: 300,
  LETTER_NUMBER_MAX: 60,
  GRADUATION_YEAR_MAX: 12,
  CERTIFICATE_NUMBER_MAX: 60,
  FINANCE_TITLE_MAX: 140,
  FINANCE_NOTES_MAX: 300,
  FINANCE_CODE_MAX: 60,
  FINANCE_RECEIPT_MAX: 80,
  FINANCE_AMOUNT_MAX: 1000000000,
  ERKAM_ACTIVITY_MAX: 160,
  ERKAM_COMPONENT_MAX: 60,
  ERKAM_NOTES_MAX: 300,
  MAIL_NUMBER_MAX: 80,
  MAIL_SUBJECT_MAX: 180,
  MAIL_RECIPIENT_MAX: 160,
  MAIL_ATTACHMENT_MAX: 40,
  MAIL_CONTENT_MAX: 3500,
  MAIL_SIGNER_NAME_MAX: 120,
  MAIL_SIGNER_TITLE_MAX: 100,
  PROOF_TITLE_MAX: 180,
  PROOF_PERIOD_MAX: 60,
  PROOF_SOURCE_MAX: 100,
  PROOF_ACTIVITY_MAX: 160,
  PROOF_NOTES_MAX: 300,
  PROOF_RECIPIENTS_MAX: 50,
  PROOF_UNIT_MAX: 30,
  PROOF_ITEM_NOTES_MAX: 200,
  PROOF_PLACE_MAX: 100,
  PROOF_TYPE_ID_MAX: 60,
  PROOF_TYPE_LABEL_MAX: 100,
  PROOF_TYPE_SHORT_LABEL_MAX: 60,
  PROOF_TYPE_DEFAULT_TITLE_MAX: 160,
  SAVINGS_AMOUNT_MAX: 100000000,
  SAVINGS_NOTES_MAX: 300,
  CASH_TITLE_MAX: 140,
  CASH_NOTES_MAX: 300,
  CASH_AMOUNT_MAX: 1000000000,
  STUDENT_GROUP_NAME_MAX: 80,
  STUDENT_GROUP_DESC_MAX: 300,
  STUDENT_GROUP_LEADERS_MAX: 10,
  STUDENT_GROUP_MEMBERS_MAX: 80,
  STUDENT_GROUP_MSG_MAX: 1000,
  LAB_SESSION_NAME_MAX: 80,
  LAB_ROOM_MAX: 100,
  LAB_SESSION_TIME_MAX: 40,
  LAB_SESSION_DESC_MAX: 240,
  LAB_SESSION_QUOTA_MAX: 200,
  LAB_VISIT_PURPOSE_MAX: 300,
  LAB_VISIT_NOTES_MAX: 300,
  LAB_ADMIN_NOTE_MAX: 300,
  RAPORT_TITLE_MAX: 180,
  RAPORT_NOTES_MAX: 300,
  RAPORT_ENTRY_NOTES_MAX: 200,
  RAPORT_ENTRIES_MAX: 80,
  RAPORT_PERSON_MAX: 120,
  RAPORT_PLACE_MAX: 100,
  OPERATOR_TASK_TITLE_MAX: 160,
  OPERATOR_TASK_NOTES_MAX: 500,
  DRIVE_LINK_TITLE_MAX: 140,
  DRIVE_LINK_URL_MAX: 1000,
  DRIVE_LINK_NOTES_MAX: 300,
} as const;

export function makeDocId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'doc';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, LIMITS.ID_MAX);
}

export function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score * 10) / 10));
}

export function sanitizeIdToken(val: string, fallback = 'id'): string {
  const cleaned = val.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, LIMITS.ID_MAX);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentIsoTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const fileMatch = trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch?.[1]) return fileMatch[1];

  const paramMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
  if (paramMatch?.[1]) return paramMatch[1];

  const lh3Match = trimmed.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match?.[1]) return lh3Match[1];

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/i);
  if (folderMatch?.[1]) return folderMatch[1];

  // If the string itself looks like a raw Google Drive file/folder ID (20-40 alphanumeric/dash/underscore chars)
  if (/^[a-zA-Z0-9_-]{25,50}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function sanitizeExternalHttpUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > LIMITS.DRIVE_URL_MAX * 2) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function isValidHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.length > LIMITS.DRIVE_URL_MAX) return false;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return false;
  return Boolean(sanitizeExternalHttpUrl(trimmed) || extractGoogleDriveFileId(trimmed));
}

export function isValidHttpsLogoUrl(rawUrl: string): boolean {
  return isValidHttpsUrl(rawUrl);
}

export function resolveMadrasahLogoCandidates(rawUrl?: string): string[] {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return [];

  const driveId = extractGoogleDriveFileId(trimmed);
  if (driveId) {
    return Array.from(
      new Set([
        `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`,
        `https://lh3.googleusercontent.com/d/${driveId}`,
        `https://drive.google.com/uc?export=view&id=${driveId}`,
        `https://drive.google.com/uc?export=download&id=${driveId}`,
      ])
    );
  }

  const fixedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return [fixedUrl];
}

export function resolveJadwalDownloadUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https:\/\/.+/i.test(trimmed)) return '';

  const driveId = extractGoogleDriveFileId(trimmed);
  if (driveId) {
    return `https://drive.google.com/uc?export=download&id=${driveId}`;
  }

  const googleDocMatch = trimmed.match(
    /docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i
  );
  if (googleDocMatch?.[1] && googleDocMatch?.[2]) {
    return `https://docs.google.com/${googleDocMatch[1]}/d/${googleDocMatch[2]}/export?format=pdf`;
  }

  return trimmed;
}

export function resolveAttendancePreviewUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !/^https:\/\/.+/i.test(trimmed)) return '';

  const driveFolderMatch = trimmed.match(/drive\.google\.com\/drive\/folders\/([a-zA-Z0-9_-]+)/i);
  if (driveFolderMatch?.[1]) {
    return `https://drive.google.com/embeddedfolderview?id=${driveFolderMatch[1]}#list`;
  }

  const googleDocMatch = trimmed.match(
    /docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i
  );
  if (googleDocMatch?.[1] && googleDocMatch?.[2]) {
    if (googleDocMatch[1].toLowerCase() === 'spreadsheets') {
      return `https://docs.google.com/spreadsheets/d/${googleDocMatch[2]}/preview`;
    }
    return `https://docs.google.com/${googleDocMatch[1].toLowerCase()}/d/${googleDocMatch[2]}/preview`;
  }

  const driveId = extractGoogleDriveFileId(trimmed);
  if (driveId) {
    return `https://drive.google.com/file/d/${driveId}/preview`;
  }

  return trimmed;
}

export function normalizeWhatsAppUrl(rawValue?: string): string {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    const safeUrl = sanitizeExternalHttpUrl(trimmed);
    return safeUrl ? safeUrl.replace(/^http:\/\//i, 'https://') : '';
  }

  const digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length < 8) return '';
  const international = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('62')
    ? digits
    : digits;
  return `https://wa.me/${international}`;
}

export const NISN_AUTH_DOMAIN = 'siswa.lenteramadrasah.id';
export const NISN_USERNAME_PATTERN = /^[a-z0-9_-]{4,20}$/;

export function normalizeNisnUsername(rawNisn: string): string {
  return rawNisn.trim().replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
}

export function isValidNisnUsername(rawNisn: string): boolean {
  const clean = normalizeNisnUsername(rawNisn);
  return NISN_USERNAME_PATTERN.test(clean);
}

export function nisnToAuthEmail(rawNisn: string): string {
  const clean = normalizeNisnUsername(rawNisn);
  if (!NISN_USERNAME_PATTERN.test(clean)) {
    return '';
  }
  return `${clean}@${NISN_AUTH_DOMAIN}`;
}

export function isNisnAuthEmail(rawEmail?: string | null): boolean {
  const email = (rawEmail || '').trim().toLowerCase();
  return /^[a-z0-9_-]{4,20}@siswa\.lenteramadrasah\.id$/.test(email);
}

export function extractNisnFromAuthEmail(rawEmail?: string | null): string {
  const email = (rawEmail || '').trim().toLowerCase();
  if (!isNisnAuthEmail(email)) return '';
  const username = email.split('@')[0] || '';
  return username.replace(/_\d+$/, '');
}

export function getCandidateNisnAuthEmails(rawNisn: string): string[] {
  const clean = normalizeNisnUsername(rawNisn);
  if (!isValidNisnUsername(clean)) return [];
  const seen = new Set<string>([`${clean}@${NISN_AUTH_DOMAIN}`]);
  for (let i = 1; i <= 18; i++) {
    const suffix = `_${i}`;
    const base =
      clean.length + suffix.length <= 20
        ? clean
        : clean.slice(0, Math.max(4, 20 - suffix.length));
    seen.add(`${base}${suffix}@${NISN_AUTH_DOMAIN}`);
  }
  return Array.from(seen);
}

export function generateStudentInitialPassword(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  let result = '';
  for (let i = 0; i < 4; i += 1) {
    result += letters.charAt(Math.floor(Math.random() * letters.length));
  }
  for (let i = 0; i < 4; i += 1) {
    result += digits.charAt(Math.floor(Math.random() * digits.length));
  }
  return result;
}

export const NIK_AUTH_DOMAIN = 'guru.lenteramadrasah.id';
export const NIK_USERNAME_PATTERN = /^[a-z0-9_-]{4,30}$/;

export function normalizeNikUsername(rawNik: string): string {
  return rawNik.trim().replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
}

export function isValidNikUsername(rawNik: string): boolean {
  const clean = normalizeNikUsername(rawNik);
  return NIK_USERNAME_PATTERN.test(clean);
}

export function nikToAuthEmail(rawNik: string): string {
  const clean = normalizeNikUsername(rawNik);
  if (!NIK_USERNAME_PATTERN.test(clean)) {
    return '';
  }
  return `${clean}@${NIK_AUTH_DOMAIN}`;
}

export function getCandidateNikAuthEmails(rawNik: string): string[] {
  const clean = normalizeNikUsername(rawNik);
  if (!isValidNikUsername(clean)) return [];
  const seen = new Set<string>([`${clean}@${NIK_AUTH_DOMAIN}`]);
  for (let i = 1; i <= 18; i++) {
    const suffix = `_${i}`;
    const base =
      clean.length + suffix.length <= 30
        ? clean
        : clean.slice(0, Math.max(4, 30 - suffix.length));
    seen.add(`${base}${suffix}@${NIK_AUTH_DOMAIN}`);
  }
  return Array.from(seen);
}

export function isNikAuthEmail(rawEmail?: string | null): boolean {
  const email = (rawEmail || '').trim().toLowerCase();
  return /^[a-z0-9_-]{4,30}@guru\.lenteramadrasah\.id$/.test(email);
}

export function extractNikFromAuthEmail(rawEmail?: string | null): string {
  const email = (rawEmail || '').trim().toLowerCase();
  if (!isNikAuthEmail(email)) return '';
  const username = email.split('@')[0] || '';
  return username.replace(/_\d+$/, '');
}

export function generateTeacherInitialPassword(): string {
  return generateStudentInitialPassword();
}

export function formatIndonesianDate(rawDate?: string): string {
  const trimmed = (rawDate || '').trim();
  if (!trimmed) return '-';
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
  }
  return trimmed;
}

export function maskKeepFirstThreeDigits(rawValue?: string, isDate = false): string {
  const trimmed = (rawValue || '').trim();
  if (!trimmed || trimmed === '-') return '-';

  let normalized = trimmed;
  if (isDate) {
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) {
      normalized = `${isoMatch[3]}${isoMatch[2]}${isoMatch[1]}`;
    }
  }

  const digits = normalized.replace(/[^0-9]/g, '');
  const token = digits.length >= 3 ? digits : normalized.replace(/[^a-zA-Z0-9]/g, '');
  if (!token) return '-';

  if (token.length <= 3) {
    const keepLen = Math.max(1, token.length - 1);
    return `${token.slice(0, keepLen)}${'*'.repeat(3)}`;
  }

  const starCount = Math.min(25, token.length - 3);
  return `${token.slice(0, 3)}${'*'.repeat(starCount)}`;
}
