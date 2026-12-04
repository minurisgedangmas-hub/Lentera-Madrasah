import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  Plus,
  Printer,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import {
  createStudentViolation,
  deleteStudentViolation,
  updateStudentViolation,
} from '../services/schoolService';
import {
  SchoolClass,
  StudentRecord,
  StudentViolationRecord,
  ViolationStatus,
} from '../types/school';

const VIOLATION_CATEGORIES = [
  'Keterlambatan Masuk Madrasah',
  'Ketidaklengkapan Atribut Seragam / Kerapian',
  'Ketertiban Kelas / Mengganggu KBM',
  'Kedisiplinan Ibadah (Shalat Dhuha / Dzuhur Berjamaah)',
  'Penggunaan HP / Elektronik Tanpa Izin',
  'Meninggalkan Kelas / Membolos',
  'Perilaku / Perkataan Kurang Santun',
  'Merusak Fasilitas Madrasah',
  'Lainnya',
];

const VIOLATION_STATUS_BADGES: Record<ViolationStatus, string> = {
  'Dalam Pembinaan': 'bg-amber-50 text-amber-900 border-amber-300',
  'Selesai': 'bg-emerald-50 text-emerald-800 border-emerald-300',
  'Surat Peringatan': 'bg-red-50 text-red-800 border-red-300',
};

export function StudentDisciplineManagementView({
  classes,
  students,
  violations,
  isScopedTeacherAccount = false,
  classTeacherUidsMap = {},
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  violations: StudentViolationRecord[];
  isScopedTeacherAccount?: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
}) {
  const { firebaseUser, profile } = useAuth();

  const [activeTab, setActiveTab] = useState<'violations_list' | 'points_summary'>('violations_list');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('semua');
  const [selectedStatus, setSelectedStatus] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & form state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingViolation, setEditingViolation] = useState<StudentViolationRecord | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form inputs
  const [formStudentId, setFormStudentId] = useState('');
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formAcademicYear, setFormAcademicYear] = useState('2026/2027');
  const [formCategory, setFormCategory] = useState(VIOLATION_CATEGORIES[0]);
  const [formDescription, setFormDescription] = useState('');
  const [formPoints, setFormPoints] = useState<number>(5);
  const [formSanction, setFormSanction] = useState('');
  const [formStatus, setFormStatus] = useState<ViolationStatus>('Dalam Pembinaan');

  // Filtered violations
  const filteredViolations = useMemo(() => {
    return violations.filter((v) => {
      if (selectedClassId && v.classId !== selectedClassId) return false;
      if (selectedCategory !== 'semua' && v.category !== selectedCategory) return false;
      if (selectedStatus !== 'semua' && v.status !== selectedStatus) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          v.studentName.toLowerCase().includes(q) ||
          v.category.toLowerCase().includes(q) ||
          v.description.toLowerCase().includes(q) ||
          v.sanction.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [violations, selectedClassId, selectedCategory, selectedStatus, searchQuery]);

  // Aggregated points per student for the academic year
  const studentPointsMap = useMemo(() => {
    const map = new Map<string, { student: StudentRecord; points: number; count: number }>();
    students.forEach((st) => {
      map.set(st.id, { student: st, points: 0, count: 0 });
    });
    violations.forEach((v) => {
      const entry = map.get(v.studentId);
      if (entry) {
        entry.points += v.points;
        entry.count += 1;
      }
    });
    return map;
  }, [students, violations]);

  const studentPointsList = useMemo(() => {
    const list = Array.from(studentPointsMap.values());
    if (selectedClassId) {
      return list.filter((item) => item.student.classId === selectedClassId);
    }
    return list;
  }, [studentPointsMap, selectedClassId]);

  // Overall Statistics
  const stats = useMemo(() => {
    const totalCount = violations.length;
    const inProgress = violations.filter((v) => v.status === 'Dalam Pembinaan').length;
    const completed = violations.filter((v) => v.status === 'Selesai').length;
    const warningLetters = violations.filter((v) => v.status === 'Surat Peringatan').length;
    const totalPoints = violations.reduce((sum, v) => sum + v.points, 0);
    return { totalCount, inProgress, completed, warningLetters, totalPoints };
  }, [violations]);

  const handleOpenCreateModal = () => {
    setEditingViolation(null);
    setFormStudentId(students[0]?.id || '');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormAcademicYear('2026/2027');
    setFormCategory(VIOLATION_CATEGORIES[0]);
    setFormDescription('');
    setFormPoints(5);
    setFormSanction('Teguran lisan dan pembinaan oleh wali kelas');
    setFormStatus('Dalam Pembinaan');
    setModalOpen(true);
  };

  const handleOpenEditModal = (v: StudentViolationRecord) => {
    setEditingViolation(v);
    setFormStudentId(v.studentId);
    setFormDate(v.date);
    setFormAcademicYear(v.academicYear);
    setFormCategory(v.category);
    setFormDescription(v.description);
    setFormPoints(v.points);
    setFormSanction(v.sanction);
    setFormStatus(v.status);
    setModalOpen(true);
  };

  const handleSaveViolation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const targetStudent = students.find((s) => s.id === formStudentId);
    if (!targetStudent) {
      setErrorFeedback('Pilih siswa terlebih dahulu.');
      return;
    }
    if (!formDescription.trim()) {
      setErrorFeedback('Deskripsi pelanggaran wajib diisi.');
      return;
    }

    setSubmitting(true);
    setErrorFeedback(null);
    try {
      if (editingViolation) {
        await updateStudentViolation(editingViolation.id, {
          date: formDate,
          academicYear: formAcademicYear,
          category: formCategory,
          description: formDescription.trim(),
          points: formPoints,
          sanction: formSanction.trim(),
          status: formStatus,
        });
        setFeedback(`Catatan pelanggaran ${targetStudent.fullName} berhasil diperbarui.`);
      } else {
        await createStudentViolation({
          student: targetStudent,
          date: formDate,
          academicYear: formAcademicYear,
          category: formCategory,
          description: formDescription.trim(),
          points: formPoints,
          sanction: formSanction.trim(),
          status: formStatus,
          reportedByUid: firebaseUser.uid,
          reportedByName: profile?.displayName || 'Guru Madrasah',
          teacherUids: classTeacherUidsMap[targetStudent.classId],
        });
        setFeedback(`Catatan pelanggaran siswa ${targetStudent.fullName} berhasil dicatat.`);
      }
      setModalOpen(false);
      setEditingViolation(null);
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menyimpan catatan pelanggaran.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteViolation = async (violationId: string) => {
    if (!window.confirm('Hapus catatan pelanggaran ini?')) return;
    try {
      await deleteStudentViolation(violationId);
      setFeedback('Catatan pelanggaran berhasil dihapus.');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menghapus catatan pelanggaran.');
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Riwayat Pelanggaran
    const rowsViolations = filteredViolations.map((v, idx) => [
      idx + 1,
      v.date,
      v.studentName,
      v.className,
      v.category,
      v.description,
      v.points,
      v.sanction || '-',
      v.status,
      v.reportedByName,
    ]);

    const wsVio = XLSX.utils.aoa_to_sheet([
      ['BUKU CATATAN KEDISIPLINAN & PELANGGARAN SISWA MADRASAH'],
      [`Tahun Ajaran: 2026/2027 | Tanggal Ekspor: ${new Date().toLocaleDateString('id-ID')}`],
      [],
      [
        'No',
        'Tanggal',
        'Nama Siswa',
        'Kelas',
        'Kategori Pelanggaran',
        'Deskripsi Kejadian',
        'Poin',
        'Tindak Lanjut / Sanksi',
        'Status',
        'Dicatat Oleh',
      ],
      ...rowsViolations,
    ]);

    wsVio['!cols'] = [
      { wch: 5 },
      { wch: 12 },
      { wch: 28 },
      { wch: 14 },
      { wch: 28 },
      { wch: 40 },
      { wch: 8 },
      { wch: 30 },
      { wch: 18 },
      { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, wsVio, 'Riwayat Pelanggaran');

    // Sheet 2: Rekap Akumulasi Poin Siswa
    const rowsSummary = studentPointsList
      .sort((a, b) => b.points - a.points)
      .map((item, idx) => {
        let statusConduct = 'Tertib / Baik';
        if (item.points > 50) statusConduct = 'Peringatan Keras / Panggilan Orang Tua';
        else if (item.points > 20) statusConduct = 'Peringatan I / Pembinaan';
        else if (item.points > 0) statusConduct = 'Perhatian Guru';

        return [
          idx + 1,
          item.student.nisn || '-',
          item.student.fullName,
          item.student.className,
          item.points,
          item.count,
          statusConduct,
        ];
      });

    const wsSum = XLSX.utils.aoa_to_sheet([
      ['REKAPITULASI POIN KEDISIPLINAN SISWA (1 TAHUN PELAJARAN)'],
      [`Tahun Ajaran: 2026/2027`],
      [],
      [
        'No',
        'NISN',
        'Nama Siswa',
        'Kelas',
        'Akumulasi Poin',
        'Jumlah Kejadian',
        'Status Perilaku',
      ],
      ...rowsSummary,
    ]);
    wsSum['!cols'] = [
      { wch: 5 },
      { wch: 16 },
      { wch: 30 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
      { wch: 35 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSum, 'Indeks Poin Siswa');

    XLSX.writeFile(wb, `Buku_Kedisiplinan_Siswa_MI_2026_2027.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* Toast Feedback */}
      {feedback && (
        <div className="p-4 rounded-xl border border-[#9BC4B0] bg-[#E4EFE9] text-[#064E3B] flex items-center justify-between text-sm font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            <span>{feedback}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorFeedback && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-800 flex items-center justify-between text-sm font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-600" />
            <span>{errorFeedback}</span>
          </div>
          <button type="button" onClick={() => setErrorFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 text-xs font-semibold mb-2">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
            <span>Buku Kedisiplinan &amp; Bimbingan Konseling (BK)</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#111C18]">
            Catatan Kedisiplinan Siswa
          </h1>
          <p className="text-sm text-[#5C6660] mt-1">
            Pencatatan pelanggaran tata tertib, akumulasi poin kedisiplinan 1 tahun pelajaran, dan tindak lanjut pembinaan siswa madrasah.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#064E3B]" />
            <span>Ekspor Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Rekap</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer shadow-sm"
          >
            <Plus className="w-4 h-4 text-[#F3D88B]" />
            <span>Catat Pelanggaran Siswa</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Total Kasus Dicatat</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1">
            {stats.totalCount}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Dalam Pembinaan</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-amber-800 mt-1">
            {stats.inProgress}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Kasus Terselesaikan</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
            {stats.completed}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Surat Peringatan (SP)</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-red-700 mt-1">
            {stats.warningLetters}
          </p>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-[#EAE6DB] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('violations_list')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            activeTab === 'violations_list'
              ? 'bg-[#064E3B] text-white'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          Riwayat Pelanggaran ({violations.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('points_summary')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            activeTab === 'points_summary'
              ? 'bg-[#064E3B] text-white'
              : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
          }`}
        >
          Indeks Poin Kedisiplinan Siswa ({students.length})
        </button>
      </div>

      {/* Tab 1: Riwayat Pelanggaran */}
      {activeTab === 'violations_list' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[#111C18] mb-1">Kelas</label>
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
              >
                <option value="">{isScopedTeacherAccount ? 'Semua Kelas Diampu' : 'Semua Kelas'}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#111C18] mb-1">Kategori Pelanggaran</label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
              >
                <option value="semua">Semua Kategori</option>
                {VIOLATION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#111C18] mb-1">Status Pembinaan</label>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
              >
                <option value="semua">Semua Status</option>
                <option value="Dalam Pembinaan">Dalam Pembinaan</option>
                <option value="Selesai">Selesai</option>
                <option value="Surat Peringatan">Surat Peringatan</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#111C18] mb-1">Pencarian</label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#8A928C] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari siswa atau deskripsi..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                />
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto border border-[#DDD9CE] rounded-xl bg-white shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-semibold text-[#5C6660]">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">Kategori Pelanggaran</th>
                  <th className="py-3 px-4">Deskripsi Kejadian</th>
                  <th className="py-3 px-4 text-center">Poin</th>
                  <th className="py-3 px-4">Tindak Lanjut / Sanksi</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2] text-sm">
                {filteredViolations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#5C6660]">
                      Belum ada catatan pelanggaran untuk filter ini. Klik &ldquo;Catat Pelanggaran Siswa&rdquo; jika ada kejadian.
                    </td>
                  </tr>
                ) : (
                  filteredViolations.map((v) => (
                    <tr key={v.id} className="hover:bg-[#FAF8F2] transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-[#5C6660] whitespace-nowrap">
                        {v.date}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111C18]">
                        {v.studentName}
                        <span className="block text-[11px] text-[#5C6660] font-normal">{v.className}</span>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#4A5550]">
                        {v.category}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#111C18] max-w-xs line-clamp-2">
                        {v.description}
                      </td>
                      <td className="py-3 px-4 text-center font-mono font-bold text-red-700 text-sm">
                        +{v.points}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#5C6660] max-w-xs">
                        {v.sanction || '-'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${VIOLATION_STATUS_BADGES[v.status]}`}>
                          {v.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(v)}
                            className="p-1.5 rounded-lg border border-[#D4CFC2] bg-white text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
                            title="Edit Catatan"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteViolation(v.id)}
                            className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                            title="Hapus Catatan"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Indeks Poin Kedisiplinan Siswa */}
      {activeTab === 'points_summary' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-[#D4CFC2] bg-[#FAF8F2] text-xs text-[#5C6660] space-y-1">
            <p className="font-semibold text-[#111C18]">Klasifikasi Status Perilaku Siswa:</p>
            <div className="flex flex-wrap items-center gap-4 text-[11px] pt-1">
              <span className="flex items-center gap-1.5 text-emerald-800 font-bold">
                <span className="w-3 h-3 rounded-full bg-emerald-500" />
                0 Poin: Tertib / Berakhlak Baik
              </span>
              <span className="flex items-center gap-1.5 text-amber-800 font-bold">
                <span className="w-3 h-3 rounded-full bg-amber-500" />
                1 - 20 Poin: Perhatian Guru
              </span>
              <span className="flex items-center gap-1.5 text-orange-800 font-bold">
                <span className="w-3 h-3 rounded-full bg-orange-500" />
                21 - 50 Poin: Peringatan I / Pembinaan Khusus
              </span>
              <span className="flex items-center gap-1.5 text-red-800 font-bold">
                <span className="w-3 h-3 rounded-full bg-red-600" />
                &gt; 50 Poin: Peringatan Keras / Panggilan Orang Tua
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#DDD9CE] rounded-xl bg-white shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-semibold text-[#5C6660]">
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">NISN</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4 text-center">Akumulasi Poin</th>
                  <th className="py-3 px-4 text-center">Jumlah Kejadian</th>
                  <th className="py-3 px-4 text-right">Status Perilaku</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2] text-sm">
                {studentPointsList
                  .sort((a, b) => b.points - a.points)
                  .map((item) => {
                    let badgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-300';
                    let statusLabel = 'Tertib / Baik';

                    if (item.points > 50) {
                      badgeClass = 'bg-red-50 text-red-800 border-red-300';
                      statusLabel = 'Peringatan Keras / Panggilan Orang Tua';
                    } else if (item.points > 20) {
                      badgeClass = 'bg-orange-50 text-orange-800 border-orange-300';
                      statusLabel = 'Peringatan I / Pembinaan';
                    } else if (item.points > 0) {
                      badgeClass = 'bg-amber-50 text-amber-800 border-amber-300';
                      statusLabel = 'Perhatian Guru';
                    }

                    return (
                      <tr key={item.student.id} className="hover:bg-[#FAF8F2] transition-colors">
                        <td className="py-3 px-4 font-medium text-[#111C18]">
                          {item.student.fullName}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#5C6660]">
                          {item.student.nisn || '-'}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#4A5550]">
                          {item.student.className}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold text-base">
                          <span className={item.points > 0 ? 'text-red-700' : 'text-emerald-700'}>
                            {item.points}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs text-[#5C6660]">
                          {item.count}x
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className={`px-2.5 py-1 rounded text-xs font-bold border ${badgeClass}`}>
                            {statusLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 border border-[#DDD9CE] shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DB]">
              <h3 className="font-display text-base font-bold text-[#111C18]">
                {editingViolation ? 'Edit Catatan Pelanggaran' : 'Catat Pelanggaran Siswa'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#8A928C] hover:text-[#111C18] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveViolation} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-[#111C18] mb-1">Pilih Siswa</label>
                <select
                  disabled={!!editingViolation}
                  value={formStudentId}
                  onChange={(e) => setFormStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                >
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.className})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">Tanggal Kejadian</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">Tahun Ajaran</label>
                  <input
                    type="text"
                    required
                    value={formAcademicYear}
                    onChange={(e) => setFormAcademicYear(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">Kategori Pelanggaran</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                  >
                    {VIOLATION_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">
                    Bobot Poin (1 - 100)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={formPoints}
                    onChange={(e) => setFormPoints(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white font-mono font-bold text-xs text-[#111C18]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#111C18] mb-1">Deskripsi Kejadian</label>
                <textarea
                  rows={3}
                  required
                  maxLength={500}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Ceritakan kronologi singkat kejadian..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">
                    Tindak Lanjut / Sanksi Pembinaan
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={formSanction}
                    onChange={(e) => setFormSanction(e.target.value)}
                    placeholder="Contoh: Pembinaan wali kelas & tugas merapikan perpustakaan"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">Status Kasus</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as ViolationStatus)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18]"
                  >
                    <option value="Dalam Pembinaan">Dalam Pembinaan</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Surat Peringatan">Surat Peringatan</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] text-xs font-medium text-[#4A5550]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
