import { type ChangeEvent, type FormEvent, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  formatIndonesianDate,
  LIMITS,
  maskKeepFirstThreeDigits,
  todayIsoDate,
} from '../lib/validation';
import {
  deleteSpmbRegistrant,
  importSpmbRegistrantsBatch,
  saveSpmbRegistrant,
} from '../services/schoolService';
import {
  SpmbRegistrantRecord,
  SpmbRegistrationStatus,
} from '../types/school';
import {
  downloadSpmbExcelTemplate,
  exportSpmbToExcel,
  ParsedSpmbRow,
  parseSpmbExcelFile,
} from '../utils/spmbExcel';

const SPMB_STATUS_OPTIONS: SpmbRegistrationStatus[] = [
  'Terdaftar',
  'Diverifikasi',
  'Diterima',
  'Cadangan',
];

function getStatusBadgeClass(status: SpmbRegistrationStatus): string {
  switch (status) {
    case 'Diterima':
      return 'bg-emerald-50 text-[#064E3B] border-emerald-200';
    case 'Diverifikasi':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'Cadangan':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export function SpmbReportView({
  registrants,
  madrasahName,
}: {
  registrants: SpmbRegistrantRecord[];
  madrasahName?: string;
}) {
  const { firebaseUser, profile } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | SpmbRegistrationStatus>('Semua');
  const [previewPublicMask, setPreviewPublicMask] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SpmbRegistrantRecord | null>(null);
  const [orderNo, setOrderNo] = useState(1);
  const [fullName, setFullName] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [nik, setNik] = useState('');
  const [nisn, setNisn] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [address, setAddress] = useState('');
  const [previousSchool, setPreviousSchool] = useState('');
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [registrationDate, setRegistrationDate] = useState(todayIsoDate());
  const [status, setStatus] = useState<SpmbRegistrationStatus>('Terdaftar');
  const [notes, setNotes] = useState('');
  const [isPublic, setIsPublic] = useState(true);

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importRows, setImportRows] = useState<ParsedSpmbRow[] | null>(null);
  const [importAcademicYear, setImportAcademicYear] = useState('2026/2027');
  const [importing, setImporting] = useState(false);

  const filteredRegistrants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return registrants.filter((item) => {
      if (statusFilter !== 'Semua' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.birthPlace.toLowerCase().includes(q) ||
        item.nik.toLowerCase().includes(q) ||
        item.nisn.toLowerCase().includes(q) ||
        item.fatherName.toLowerCase().includes(q) ||
        item.motherName.toLowerCase().includes(q) ||
        item.address.toLowerCase().includes(q) ||
        (item.previousSchool || '').toLowerCase().includes(q)
      );
    });
  }, [registrants, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    return {
      total: registrants.length,
      diterima: registrants.filter((r) => r.status === 'Diterima').length,
      diverifikasi: registrants.filter((r) => r.status === 'Diverifikasi').length,
      publik: registrants.filter((r) => r.isPublic).length,
    };
  }, [registrants]);

  const openCreateModal = () => {
    const maxOrder = registrants.reduce((acc, r) => Math.max(acc, r.orderNo || 0), 0);
    setEditingItem(null);
    setOrderNo(maxOrder + 1);
    setFullName('');
    setBirthPlace('');
    setBirthDate('');
    setNik('');
    setNisn('');
    setFatherName('');
    setMotherName('');
    setAddress('');
    setPreviousSchool('');
    setAcademicYear('2026/2027');
    setRegistrationDate(todayIsoDate());
    setStatus('Terdaftar');
    setNotes('');
    setIsPublic(true);
    setFeedback(null);
    setFormOpen(true);
  };

  const openEditModal = (item: SpmbRegistrantRecord) => {
    setEditingItem(item);
    setOrderNo(item.orderNo || 1);
    setFullName(item.fullName || '');
    setBirthPlace(item.birthPlace || '');
    setBirthDate(item.birthDate || '');
    setNik(item.nik || '');
    setNisn(item.nisn || '');
    setFatherName(item.fatherName || '');
    setMotherName(item.motherName || '');
    setAddress(item.address || '');
    setPreviousSchool(item.previousSchool || '');
    setAcademicYear(item.academicYear || '2026/2027');
    setRegistrationDate(item.registrationDate || todayIsoDate());
    setStatus(item.status || 'Terdaftar');
    setNotes(item.notes || '');
    setIsPublic(item.isPublic !== false);
    setFeedback(null);
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveSpmbRegistrant({
        existing: editingItem || undefined,
        orderNo,
        fullName,
        birthPlace,
        birthDate,
        nik,
        nisn,
        fatherName,
        motherName,
        address,
        previousSchool,
        academicYear,
        registrationDate,
        status,
        notes,
        isPublic,
        adminUid: firebaseUser.uid,
        adminName: profile.displayName,
      });
      setFormOpen(false);
      setFeedback({
        type: 'success',
        text: editingItem
          ? `Data pendaftar SPMB "${fullName.trim()}" berhasil diperbarui.`
          : `Data pendaftar SPMB "${fullName.trim()}" berhasil ditambahkan dan disinkronkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data pendaftar SPMB.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: SpmbRegistrantRecord) => {
    setDeletingId(item.id);
    setFeedback(null);
    try {
      await deleteSpmbRegistrant(item.id);
      setFeedback({
        type: 'success',
        text: `Data pendaftar "${item.fullName}" berhasil dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus data pendaftar SPMB.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleExcelFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const parsed = await parseSpmbExcelFile(file);
      if (parsed.errorMessage) {
        setFeedback({ type: 'error', text: parsed.errorMessage });
        return;
      }
      if (parsed.rows.length === 0) {
        setFeedback({ type: 'error', text: 'Tidak ada baris data pendaftar pada file Excel.' });
        return;
      }
      setImportRows(parsed.rows);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel SPMB.',
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!importRows || !firebaseUser || !profile) return;
    const validRows = importRows.filter((r) => r.isValid).map((r) => r.data);
    if (validRows.length === 0) {
      setFeedback({ type: 'error', text: 'Tidak ada baris valid untuk diimpor.' });
      return;
    }
    setImporting(true);
    setFeedback(null);
    try {
      const count = await importSpmbRegistrantsBatch({
        rows: validRows,
        academicYear: importAcademicYear,
        adminUid: firebaseUser.uid,
        adminName: profile.displayName,
      });
      setImportRows(null);
      setFeedback({
        type: 'success',
        text: `${count} calon siswa SPMB berhasil diimpor dan dipublikasikan dengan penyamaran otomatis.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor data SPMB.',
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#064E3B]" />
            <h1 className="font-display text-lg font-bold text-[#111C18]">
              Laporan Siswa Pendaftar SPMB
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[#4A5550]">
            Kelola daftar calon siswa yang sudah mendaftar ({madrasahName || 'Madrasah'}). Pada menu SPMB publik, Tanggal Lahir, NIK, dan NISN otomatis disamarkan (hanya 3 angka awal + tanda bintang).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Pendaftar</span>
          </button>

          <button
            type="button"
            onClick={() => downloadSpmbExcelTemplate()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#064E3B]" />
            <span>Templat Excel</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#064E3B]" />
            <span>Import Excel</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleExcelFileSelect}
            className="hidden"
          />

          <button
            type="button"
            disabled={filteredRegistrants.length === 0}
            onClick={() =>
              exportSpmbToExcel({
                registrants: filteredRegistrants,
                madrasahName,
                masked: previewPublicMask,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-700/30 bg-emerald-50 text-[#064E3B] text-xs font-semibold hover:bg-emerald-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{previewPublicMask ? 'Unduh Excel (Publik *)' : 'Unduh Excel (Lengkap)'}</span>
          </button>

          <button
            type="button"
            disabled={filteredRegistrants.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5 text-[#064E3B]" />
            <span>Cetak</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 no-print ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-semibold text-[#5C6660]">Total Pendaftar SPMB</p>
          <p className="font-mono text-2xl font-bold text-[#111C18] tabular-nums mt-1.5">
            {stats.total} <span className="text-xs font-sans font-medium text-[#5C6660]">Siswa</span>
          </p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-semibold text-[#5C6660]">Tampil di Menu Publik</p>
          <p className="font-mono text-2xl font-bold text-[#064E3B] tabular-nums mt-1.5">
            {stats.publik} <span className="text-xs font-sans font-medium text-[#5C6660]">Siswa</span>
          </p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-semibold text-[#5C6660]">Sudah Diverifikasi</p>
          <p className="font-mono text-2xl font-bold text-sky-800 tabular-nums mt-1.5">
            {stats.diverifikasi}{' '}
            <span className="text-xs font-sans font-medium text-[#5C6660]">Siswa</span>
          </p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <p className="text-xs font-semibold text-[#5C6660]">Status Diterima</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1.5">
            {stats.diterima}{' '}
            <span className="text-xs font-sans font-medium text-[#5C6660]">Siswa</span>
          </p>
        </div>
      </div>

      {/* Filters & Privacy Preview Switch */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#6B7670] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIK, NISN, asal TK/RA/PAUD, orang tua, alamat..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'Semua' | SpmbRegistrationStatus)}
            className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
          >
            <option value="Semua">Semua Status</option>
            {SPMB_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                Status: {opt}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setPreviewPublicMask((prev) => !prev)}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            previewPublicMask
              ? 'bg-amber-50 border-amber-300 text-amber-900'
              : 'bg-white border-[#D4CFC2] text-[#111C18] hover:bg-[#F5F3EC]'
          }`}
        >
          {previewPublicMask ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>
            {previewPublicMask
              ? 'Mode Pratinjau Publik (Tersamar *)'
              : 'Mode Admin (Tampilkan Data Lengkap)'}
          </span>
        </button>
      </div>

      {/* Print-only Header */}
      <div className="hidden print:block text-center border-b-2 border-slate-900 pb-3 mb-4">
        <h2 className="text-lg font-bold uppercase">
          LAPORAN SISWA PENDAFTAR SPMB — {madrasahName || 'MADRASAH IBTIDAIYAH'}
        </h2>
        <p className="text-xs text-slate-700 mt-1">
          Total Terdaftar: {filteredRegistrants.length} Calon Siswa · Dicetak pada{' '}
          {formatIndonesianDate(todayIsoDate())}
        </p>
      </div>

      {/* Report Table */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
        {filteredRegistrants.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-9 h-9 text-[#8B9790] mx-auto" />
            <p className="text-sm font-semibold text-[#111C18]">
              {registrants.length === 0
                ? 'Belum Ada Data Pendaftar SPMB'
                : 'Tidak Ada Pendaftar yang Cocok dengan Pencarian'}
            </p>
            <p className="text-xs text-[#5C6660] max-w-md mx-auto">
              Tambahkan calon siswa satu per satu melalui tombol "Tambah Pendaftar" atau unggah daftar melalui "Import Excel".
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F3EC] border-b border-[#DDD9CE] text-[#111C18]">
                  <th className="py-3 px-3 font-bold whitespace-nowrap">No.</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">Nama</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">Tempat Lahir</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">Tanggal Lahir</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">NIK</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">NISN</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">Nama Ayah</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">Nama Ibu</th>
                  <th className="py-3 px-3 font-bold min-w-[180px]">Alamat</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap">Asal TK/RA/PAUD</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap no-print">Status</th>
                  <th className="py-3 px-3 font-bold whitespace-nowrap text-right no-print">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6DB]">
                {filteredRegistrants.map((item, idx) => {
                  const displayBirthDate = previewPublicMask
                    ? maskKeepFirstThreeDigits(item.birthDate, true)
                    : formatIndonesianDate(item.birthDate);
                  const displayNik = previewPublicMask
                    ? maskKeepFirstThreeDigits(item.nik)
                    : item.nik || '-';
                  const displayNisn = previewPublicMask
                    ? maskKeepFirstThreeDigits(item.nisn)
                    : item.nisn || '-';

                  return (
                    <tr key={item.id} className="hover:bg-[#FAF8F2] transition-colors">
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#4A5550]">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#111C18] whitespace-nowrap">
                        <div>{item.fullName}</div>
                        {!item.isPublic && (
                          <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 no-print">
                            Disembunyikan di publik
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[#2E3A34] whitespace-nowrap">
                        {item.birthPlace || '-'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#2E3A34] whitespace-nowrap">
                        {displayBirthDate}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#2E3A34] whitespace-nowrap">
                        {displayNik}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#2E3A34] whitespace-nowrap">
                        {displayNisn}
                      </td>
                      <td className="py-2.5 px-3 text-[#2E3A34] whitespace-nowrap">
                        {item.fatherName || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-[#2E3A34] whitespace-nowrap">
                        {item.motherName || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-[#4A5550]">{item.address || '-'}</td>
                      <td className="py-2.5 px-3 text-[#2E3A34] whitespace-nowrap">
                        {item.previousSchool || '-'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap no-print">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadgeClass(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            title="Ubah data"
                            className="p-1.5 rounded-lg border border-[#D4CFC2] bg-white text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleDelete(item)}
                            title="Hapus data"
                            className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={() => setFormOpen(false)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#062C21] text-[#FAF8F2] px-6 py-4 flex items-center justify-between border-b border-[#144D3C]">
              <div className="flex items-center gap-2.5">
                <UserPlus className="w-5 h-5 text-[#F3D88B]" />
                <h2 className="font-display text-base font-bold">
                  {editingItem ? 'Ubah Data Pendaftar SPMB' : 'Tambah Siswa Pendaftar SPMB'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. Urut
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99999}
                    required
                    value={orderNo}
                    onChange={(e) => setOrderNo(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap Calon Siswa *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={LIMITS.DISPLAY_NAME_MAX}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Ahmad Zaki Pratama"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tempat Lahir
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.TEACHER_BIRTH_PLACE_MAX}
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    placeholder="Contoh: Lumajang"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Lahir
                  </label>
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                  {birthDate && (
                    <p className="text-[11px] text-[#064E3B] mt-1 font-mono">
                      Tampilan publik: {maskKeepFirstThreeDigits(birthDate, true)}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NIK</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={LIMITS.NIK_MAX}
                    value={nik}
                    onChange={(e) => setNik(e.target.value)}
                    placeholder="16 digit NIK siswa"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900"
                  />
                  {nik && (
                    <p className="text-[11px] text-[#064E3B] mt-1 font-mono">
                      Tampilan publik: {maskKeepFirstThreeDigits(nik)}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    NISN / NIS
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={LIMITS.NISN_MAX}
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="10 digit NISN (jika ada)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900"
                  />
                  {nisn && (
                    <p className="text-[11px] text-[#064E3B] mt-1 font-mono">
                      Tampilan publik: {maskKeepFirstThreeDigits(nisn)}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Ayah
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.PARENT_NAME_MAX}
                    value={fatherName}
                    onChange={(e) => setFatherName(e.target.value)}
                    placeholder="Nama ayah kandung / wali"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Ibu
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.PARENT_NAME_MAX}
                    value={motherName}
                    onChange={(e) => setMotherName(e.target.value)}
                    placeholder="Nama ibu kandung"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat</label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.ADDRESS_MAX}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Alamat lengkap (Dusun, RT/RW, Desa/Kelurahan)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Asal TK / RA / PAUD
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.SCHOOL_NAME_MAX}
                  value={previousSchool}
                  onChange={(e) => setPreviousSchool(e.target.value)}
                  placeholder="Contoh: TK Muslimat NU 01 / RA Perwanida / PAUD Melati"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tahun Ajaran
                  </label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={LIMITS.ACADEMIC_YEAR_MAX}
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Daftar
                  </label>
                  <input
                    type="date"
                    required
                    value={registrationDate}
                    onChange={(e) => setRegistrationDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SpmbRegistrationStatus)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    {SPMB_STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
                />
                <span>
                  Tampilkan di menu SPMB halaman depan (Tanggal Lahir, NIK &amp; NISN otomatis disamarkan dengan 3 angka awal + *)
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{saving ? 'Menyimpan...' : 'Simpan Data Pendaftar'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Excel Import Preview Modal */}
      {importRows && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={() => setImportRows(null)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#DDD9CE] rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EAE6DB] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#111C18]">
                  Pratinjau Import Excel SPMB ({importRows.filter((r) => r.isValid).length} valid)
                </h3>
                <p className="text-xs text-[#5C6660]">
                  Data yang diimpor langsung dipublikasikan dengan penyamaran otomatis pada Tanggal Lahir, NIK, dan NISN.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportRows(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">Tahun Ajaran:</label>
              <input
                type="text"
                value={importAcademicYear}
                onChange={(e) => setImportAcademicYear(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 w-36"
              />
            </div>

            <div className="overflow-x-auto max-h-80 border border-[#DDD9CE] rounded-xl bg-white">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#F5F3EC] border-b border-[#DDD9CE] sticky top-0">
                  <tr>
                    <th className="py-2 px-2.5">Baris</th>
                    <th className="py-2 px-2.5">Nama</th>
                    <th className="py-2 px-2.5">Tempat Lahir</th>
                    <th className="py-2 px-2.5">Tanggal Lahir</th>
                    <th className="py-2 px-2.5">NIK</th>
                    <th className="py-2 px-2.5">NISN</th>
                    <th className="py-2 px-2.5">Asal TK/RA/PAUD</th>
                    <th className="py-2 px-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE6DB]">
                  {importRows.map((row) => (
                    <tr key={row.rowNumber}>
                      <td className="py-2 px-2.5 font-mono">{row.rowNumber}</td>
                      <td className="py-2 px-2.5 font-semibold">{row.data.fullName || '-'}</td>
                      <td className="py-2 px-2.5">{row.data.birthPlace || '-'}</td>
                      <td className="py-2 px-2.5 font-mono">
                        {formatIndonesianDate(row.data.birthDate)}
                      </td>
                      <td className="py-2 px-2.5 font-mono">{row.data.nik || '-'}</td>
                      <td className="py-2 px-2.5 font-mono">{row.data.nisn || '-'}</td>
                      <td className="py-2 px-2.5">{row.data.previousSchool || '-'}</td>
                      <td className="py-2 px-2.5">
                        {row.isValid ? (
                          <span className="text-emerald-700 font-semibold">Valid</span>
                        ) : (
                          <span className="text-red-700">{row.errors.join(', ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportRows(null)}
                className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={importing || importRows.filter((r) => r.isValid).length === 0}
                onClick={() => void handleConfirmImport()}
                className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
              >
                {importing
                  ? 'Mengimpor...'
                  : `Simpan ${importRows.filter((r) => r.isValid).length} Data`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
