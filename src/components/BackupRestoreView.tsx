import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';

const BACKUP_COLLECTIONS: Array<{
  key: string;
  label: string;
  immutableOnUpdate: string[];
}> = [
  { key: 'madrasahProfile', label: 'Identitas Madrasah', immutableOnUpdate: ['id', 'createdAt'] },
  { key: 'classes', label: 'Kelas & Rombel', immutableOnUpdate: ['id', 'createdBy', 'createdAt'] },
  { key: 'students', label: 'Data Siswa', immutableOnUpdate: ['id', 'createdBy', 'createdAt'] },
  { key: 'studentMutations', label: 'Mutasi Siswa', immutableOnUpdate: ['id', 'studentId', 'nisn', 'studentName', 'mutationType', 'classId', 'className', 'createdBy', 'createdAt'] },
  { key: 'teachers', label: 'Data Guru', immutableOnUpdate: ['id', 'createdBy', 'createdAt'] },
  { key: 'attendance', label: 'Absensi Siswa', immutableOnUpdate: ['id', 'studentId', 'studentName', 'classId', 'className', 'teacherUid', 'teacherName', 'createdAt'] },
  { key: 'grades', label: 'Nilai Akademik', immutableOnUpdate: ['id', 'studentId', 'studentName', 'classId', 'className', 'maxScore', 'teacherUid', 'teacherName', 'createdAt'] },
  { key: 'announcements', label: 'Pengumuman', immutableOnUpdate: ['id', 'authorUid', 'authorName', 'createdAt'] },
  { key: 'notifications', label: 'Notifikasi', immutableOnUpdate: ['id', 'senderUid', 'senderName', 'recipientUid', 'isBroadcast', 'type', 'relatedId', 'createdAt'] },
  { key: 'financeTransactions', label: 'Transaksi BOS Madrasah', immutableOnUpdate: ['id', 'category', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'erkamPlans', label: 'Perencanaan ERKAM', immutableOnUpdate: ['id', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'physicalProofs', label: 'Bukti Fisik SPJ', immutableOnUpdate: ['id', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'physicalProofTypes', label: 'Jenis Bukti Fisik (Kustom)', immutableOnUpdate: ['id', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'outgoingMails', label: 'Surat Keluar & SK', immutableOnUpdate: ['id', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'attendanceReportLinks', label: 'Tautan Laporan Absensi', immutableOnUpdate: ['id', 'createdBy', 'createdAt'] },
  { key: 'reportCardHandovers', label: 'Daftar Pengambilan & Penerimaan Raport', immutableOnUpdate: ['id', 'classId', 'createdBy', 'createdAt'] },
  { key: 'operatorTasks', label: 'List Kerjaan Operator', immutableOnUpdate: ['id', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'driveLinks', label: 'Penyimpanan Link Drive', immutableOnUpdate: ['id', 'createdBy', 'createdByName', 'createdAt'] },
  { key: 'publicProfiles', label: 'Profil Publik', immutableOnUpdate: ['uid'] },
  { key: 'roleInvites', label: 'Undangan Peran', immutableOnUpdate: ['email', 'createdBy', 'createdAt'] },
];

interface ParsedBackupPayload {
  version?: string;
  app?: string;
  exportedAt?: string;
  exportedBy?: string;
  data: Record<string, Array<Record<string, any>>>;
}

function reviveSerializedValues(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(reviveSerializedValues);
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (
      typeof obj.seconds === 'number' &&
      typeof obj.nanoseconds === 'number' &&
      Object.keys(obj).length === 2
    ) {
      return new Timestamp(obj.seconds, obj.nanoseconds);
    }
    if (
      typeof obj._seconds === 'number' &&
      typeof obj._nanoseconds === 'number' &&
      Object.keys(obj).length === 2
    ) {
      return new Timestamp(obj._seconds, obj._nanoseconds);
    }
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      next[k] = reviveSerializedValues(v);
    }
    return next;
  }
  return value;
}

export function BackupRestoreView({ madrasahName }: { madrasahName?: string }) {
  const { firebaseUser, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [loading, setLoading] = useState(false);
  const [exportStats, setExportStats] = useState<Record<string, number> | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [parsedBackup, setParsedBackup] = useState<ParsedBackupPayload | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const previewSummary = useMemo(() => {
    if (!parsedBackup?.data) return null;
    const entries = Object.entries(parsedBackup.data).filter(([, arr]) => Array.isArray(arr));
    const totalDocs = entries.reduce((sum, [, arr]) => sum + arr.length, 0);
    return {
      collectionCount: entries.length,
      totalDocs,
      entries: entries.map(([key, arr]) => ({
        key,
        label: BACKUP_COLLECTIONS.find((c) => c.key === key)?.label || key,
        count: arr.length,
      })),
    };
  }, [parsedBackup]);

  const fetchCollectionSafely = async (colName: string): Promise<Array<Record<string, any>>> => {
    if (!firebaseUser) return [];
    const uid = firebaseUser.uid;
    const emailLower = (firebaseUser.email || '').toLowerCase();

    if (isAdmin) {
      const snap = await getDocs(collection(db, colName));
      return snap.docs.map((d) => ({ __id: d.id, ...d.data() }));
    }

    let qRef;
    switch (colName) {
      case 'madrasahProfile':
        qRef = query(collection(db, colName), where('isPublic', '==', true));
        break;
      case 'classes':
        qRef = query(collection(db, colName), where('isActive', '==', true));
        break;
      case 'publicProfiles':
        qRef = query(collection(db, colName), where('isPublic', '==', true));
        break;
      case 'announcements':
        qRef = query(collection(db, colName), where('isPublished', '==', true));
        break;
      case 'attendanceReportLinks':
        qRef = query(collection(db, colName), where('isPublic', '==', true));
        break;
      case 'physicalProofTypes':
        qRef = query(collection(db, colName), where('isShared', '==', true));
        break;
      case 'students':
        qRef = query(collection(db, colName), where('teacherUids', 'array-contains', uid));
        break;
      case 'attendance':
      case 'grades':
        qRef = query(collection(db, colName), where('teacherUid', '==', uid));
        break;
      case 'notifications':
        qRef = query(collection(db, colName), where('senderUid', '==', uid));
        break;
      case 'roleInvites':
        qRef = query(collection(db, colName), where('email', '==', emailLower));
        break;
      case 'studentMutations':
      case 'financeTransactions':
      case 'erkamPlans':
      case 'physicalProofs':
      case 'outgoingMails':
      case 'reportCardHandovers':
        qRef = query(collection(db, colName), where('createdBy', '==', uid));
        break;
      default:
        return [];
    }

    const snap = await getDocs(qRef);
    return snap.docs.map((d) => ({ __id: d.id, ...d.data() }));
  };

  const handleExportBackup = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setFeedback(null);
    try {
      const dump: Record<string, Array<Record<string, any>>> = {};
      const stats: Record<string, number> = {};

      for (const col of BACKUP_COLLECTIONS) {
        try {
          const rows = await fetchCollectionSafely(col.key);
          dump[col.key] = rows;
          stats[col.key] = rows.length;
        } catch {
          dump[col.key] = [];
          stats[col.key] = 0;
        }
      }

      setExportStats(stats);

      const payload: ParsedBackupPayload = {
        version: '1.1',
        app: 'Lentera Madrasah',
        exportedAt: new Date().toISOString(),
        exportedBy: profile?.displayName || firebaseUser.email || firebaseUser.uid,
        data: dump,
      };

      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeBrand = (madrasahName || 'Madrasah')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 30);
      a.download = `LenteraMadrasah_Backup_${safeBrand}_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const total = Object.values(stats).reduce((sum, n) => sum + n, 0);
      setFeedback({
        type: 'success',
        text: `Backup data berhasil diekspor (${total} dokumen dari ${BACKUP_COLLECTIONS.length} koleksi) dan diunduh ke perangkat Anda.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Gagal membuat backup data: ${err?.message || 'Kesalahan sistem'}`,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreFile(file);
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ParsedBackupPayload;
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
        throw new Error('Format file backup JSON tidak valid.');
      }
      setParsedBackup(parsed);
    } catch (err: any) {
      setParsedBackup(null);
      setFeedback({
        type: 'error',
        text: err?.message || 'File JSON tidak dapat dibaca.',
      });
    }
  };

  const handleRestoreBackup = async () => {
    if (!parsedBackup || !firebaseUser || !isAdmin) return;
    setRestoring(true);
    setFeedback(null);
    let restoredCount = 0;
    let skippedCount = 0;

    try {
      let batch = writeBatch(db);
      let opCount = 0;

      const commitIfFull = async (force = false) => {
        if ((force && opCount > 0) || opCount >= 400) {
          await batch.commit();
          batch = writeBatch(db);
          opCount = 0;
        }
      };

      for (const [colName, docs] of Object.entries(parsedBackup.data)) {
        const meta = BACKUP_COLLECTIONS.find((c) => c.key === colName);
        if (!meta || !Array.isArray(docs)) continue;

        for (const rawItem of docs) {
          const docId = typeof rawItem?.__id === 'string' ? rawItem.__id : '';
          if (!docId) {
            skippedCount += 1;
            continue;
          }

          const cleanData = reviveSerializedValues({ ...rawItem }) as Record<string, any>;
          delete cleanData.__id;

          const docRef = doc(db, colName, docId);
          let exists = false;
          try {
            const snap = await getDoc(docRef);
            exists = snap.exists();
          } catch {
            exists = false;
          }

          if (exists) {
            const updatePayload: Record<string, any> = { ...cleanData };
            for (const imm of meta.immutableOnUpdate) {
              delete updatePayload[imm];
            }
            if ('updatedBy' in updatePayload) updatePayload.updatedBy = firebaseUser.uid;
            if ('updatedByName' in updatePayload && profile?.displayName) {
              updatePayload.updatedByName = profile.displayName;
            }
            updatePayload.updatedAt = serverTimestamp();
            batch.update(docRef, updatePayload);
          } else {
            const createPayload: Record<string, any> = { ...cleanData };
            if ('createdBy' in createPayload) createPayload.createdBy = firebaseUser.uid;
            if ('updatedBy' in createPayload) createPayload.updatedBy = firebaseUser.uid;
            if ('authorUid' in createPayload) createPayload.authorUid = firebaseUser.uid;
            if ('teacherUid' in createPayload) createPayload.teacherUid = firebaseUser.uid;
            if ('senderUid' in createPayload) createPayload.senderUid = firebaseUser.uid;
            if ('createdAt' in createPayload || colName !== 'publicProfiles') {
              createPayload.createdAt = serverTimestamp();
            }
            createPayload.updatedAt = serverTimestamp();
            batch.set(docRef, createPayload);
          }

          opCount += 1;
          restoredCount += 1;
          await commitIfFull(false);
        }
      }

      await commitIfFull(true);

      setFeedback({
        type: 'success',
        text: `Pemulihan (restore) berhasil: ${restoredCount} dokumen diterapkan${
          skippedCount > 0 ? `, ${skippedCount} dilewati` : ''
        }.`,
      });
      setRestoreFile(null);
      setParsedBackup(null);
    } catch (err: any) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'backup_restore');
      } catch {
        // Error already logged cleanly
      }
      setFeedback({
        type: 'error',
        text: `Gagal memulihkan sebagian/seluruh database: ${err?.message || 'Periksa izin & format data'}`,
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleClearLocalCache = () => {
    try {
      localStorage.removeItem('lentera_madrasah_kwitansi_defaults_v1');
      setFeedback({
        type: 'success',
        text: 'Cache preferensi lokal browser berhasil dibersihkan.',
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal membersihkan cache lokal.',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 border-b border-[#EAE6DB] pb-4 mb-6">
          <div className="w-11 h-11 rounded-xl bg-teal-100 text-teal-800 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Pusat Backup &amp; Restore Database</h1>
            <p className="text-xs text-slate-600">
              Amankan seluruh data keuangan BOS, ERKAM, bukti fisik, siswa, guru, dan administrasi surat madrasah ke arsip JSON.
            </p>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-4 rounded-xl border mb-6 flex items-start gap-3 text-sm ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{feedback.type === 'success' ? 'Berhasil' : 'Perhatian'}</p>
              <p className="text-xs mt-0.5">{feedback.text}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Export Section */}
          <div className="p-6 rounded-xl bg-[#F5F3EC] border border-[#EAE6DB] space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">1. Unduh Backup Data (JSON)</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Mengekspor seluruh koleksi database (siswa, guru, BOS, ERKAM, bukti fisik, surat keluar) menjadi file arsip JSON di perangkat Anda.
                </p>
              </div>
              {exportStats && (
                <div className="bg-white border border-[#DDD9CE] rounded-lg p-3 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-800 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    Ringkasan Ekspor Terakhir
                  </p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    {BACKUP_COLLECTIONS.filter((c) => (exportStats[c.key] || 0) > 0).map((c) => (
                      <div key={c.key} className="flex items-center justify-between gap-2">
                        <span className="truncate">{c.label}</span>
                        <span className="font-mono font-semibold text-slate-900">{exportStats[c.key]}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleExportBackup()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50 shadow-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{loading ? 'Menyiapkan Arsip...' : 'Ekspor & Unduh Backup Sekarang'}</span>
            </button>
          </div>

          {/* Restore Section */}
          <div className="p-6 rounded-xl bg-[#F5F3EC] border border-[#EAE6DB] space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-lg bg-sky-100 text-sky-800 flex items-center justify-center">
                <Upload className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">2. Pulihkan (Restore) Database</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Unggah file arsip JSON hasil backup sebelumnya untuk memperbarui atau memulihkan data madrasah.
                </p>
              </div>
              {previewSummary && parsedBackup && (
                <div className="bg-white border border-sky-200 rounded-lg p-3 space-y-1.5">
                  <p className="text-[11px] font-semibold text-sky-900 flex items-center gap-1.5">
                    <FileJson className="w-3.5 h-3.5 text-sky-700" />
                    Pratinjau File: {previewSummary.totalDocs} dokumen siap dipulihkan
                  </p>
                  {parsedBackup.exportedAt && (
                    <p className="text-[10px] text-slate-500">
                      Diekspor: {new Date(parsedBackup.exportedAt).toLocaleString('id-ID')}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 max-h-24 overflow-y-auto">
                    {previewSummary.entries
                      .filter((e) => e.count > 0)
                      .map((e) => (
                        <div key={e.key} className="flex items-center justify-between gap-2">
                          <span className="truncate">{e.label}</span>
                          <span className="font-mono font-semibold text-slate-900">{e.count}</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleFileChange(e)}
                disabled={!isAdmin || restoring}
                className="w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-sky-100 file:text-sky-900 hover:file:bg-sky-200 cursor-pointer disabled:opacity-50"
              />
              {!isAdmin && (
                <p className="text-[11px] text-amber-800 font-medium">
                  * Hanya akun Administrator yang dapat melakukan Restore database.
                </p>
              )}
              <button
                type="button"
                disabled={!restoreFile || !parsedBackup || !isAdmin || restoring}
                onClick={() => void handleRestoreBackup()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-800 text-white text-xs font-semibold hover:bg-sky-900 cursor-pointer disabled:opacity-50 shadow-sm"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{restoring ? 'Memulihkan Data...' : 'Terapkan Restore File'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-[#EAE6DB] flex items-center justify-between flex-wrap gap-4">
          <div>
            <p className="text-xs font-semibold text-slate-800">Pembersihan Cache Lokal</p>
            <p className="text-[11px] text-slate-500">
              Menghapus pengaturan default kwitansi sementara di browser ini.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClearLocalCache}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            <span>Bersihkan Cache Browser</span>
          </button>
        </div>
      </div>
    </div>
  );
}
