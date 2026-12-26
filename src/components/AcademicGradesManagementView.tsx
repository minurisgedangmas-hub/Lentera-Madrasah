import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  GraduationCap,
  Plus,
  Printer,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import {
  createGradeRecord,
  deleteGradeRecord,
  updateGradeRecord,
} from '../services/schoolService';
import {
  AssessmentType,
  GradeRecord,
  SchoolClass,
  SemesterType,
  StudentRecord,
} from '../types/school';

const DEFAULT_SUBJECTS = [
  "Al-Qur'an Hadis",
  'Aqidah Akhlak',
  'Fiqih',
  'Sejarah Kebudayaan Islam (SKI)',
  'Bahasa Arab',
  'Bahasa Indonesia',
  'Matematika',
  'IPAS (Ilmu Pengetahuan Alam dan Sosial)',
  'Pendidikan Pancasila',
  'Seni Budaya',
  'PJOK',
  'Bahasa Inggris',
  'TKA (Tes Kemampuan Akademik)',
];

const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  UH: 'Sumatif / Ulangan Harian (UH)',
  STS: 'Sumatif Tengah Semester (STS)',
  UTS: 'Sumatif Tengah Semester (STS / UTS)',
  SAS: 'Sumatif Akhir Semester (SAS)',
  UAS: 'Sumatif Akhir Semester (SAS / UAS)',
  TKA: 'Tes Kemampuan Akademik (TKA)',
  Tugas: 'Tugas Mandiri / Kelompok',
  Praktik: 'Asesmen Praktik / Unjuk Kerja',
};

const ASSESSMENT_TYPE_BADGES: Record<AssessmentType, string> = {
  UH: 'bg-blue-50 text-blue-800 border-blue-200',
  STS: 'bg-purple-50 text-purple-800 border-purple-200',
  UTS: 'bg-purple-50 text-purple-800 border-purple-200',
  SAS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  UAS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  TKA: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200',
  Tugas: 'bg-amber-50 text-amber-800 border-amber-200',
  Praktik: 'bg-teal-50 text-teal-800 border-teal-200',
};

export function AcademicGradesManagementView({
  classes,
  students,
  grades,
  isScopedTeacherAccount = false,
  classTeacherUidsMap = {},
}: {
  classes: SchoolClass[];
  students: StudentRecord[];
  grades: GradeRecord[];
  isScopedTeacherAccount?: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
}) {
  const { firebaseUser, profile } = useAuth();

  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [selectedSubject, setSelectedSubject] = useState<string>("Al-Qur'an Hadis");
  const [selectedSemester, setSelectedSemester] = useState<SemesterType>('Genap 2026/2027');
  const [filterAssessmentType, setFilterAssessmentType] = useState<AssessmentType | 'semua'>('semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Panels
  const [batchEntryOpen, setBatchEntryOpen] = useState(false);
  const [singleEntryOpen, setSingleEntryOpen] = useState(false);
  const [editingGrade, setEditingGrade] = useState<GradeRecord | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Single Entry Form State
  const [singleStudentId, setSingleStudentId] = useState('');
  const [singleAssessmentType, setSingleAssessmentType] = useState<AssessmentType>('UH');
  const [singleTitle, setSingleTitle] = useState('');
  const [singleScore, setSingleScore] = useState<number>(80);
  const [singleNotes, setSingleNotes] = useState('');

  // Batch Entry Form State
  const [batchAssessmentType, setBatchAssessmentType] = useState<AssessmentType>('UH');
  const [batchTitle, setBatchTitle] = useState('');
  const [batchScores, setBatchScores] = useState<Record<string, number>>({});
  const [batchNotes, setBatchNotes] = useState<Record<string, string>>({});

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId),
    [classes, selectedClassId]
  );

  const classStudents = useMemo(() => {
    if (!selectedClassId) return students;
    return students.filter((s) => s.classId === selectedClassId && s.status === 'Aktif');
  }, [students, selectedClassId]);

  // Filtered grades for table
  const filteredGrades = useMemo(() => {
    return grades.filter((g) => {
      if (selectedClassId && g.classId !== selectedClassId) return false;
      if (selectedSubject && g.subject !== selectedSubject) return false;
      if (selectedSemester && g.semester !== selectedSemester) return false;
      if (filterAssessmentType !== 'semua' && g.assessmentType !== filterAssessmentType) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          g.studentName.toLowerCase().includes(q) ||
          g.title.toLowerCase().includes(q) ||
          g.subject.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [grades, selectedClassId, selectedSubject, selectedSemester, filterAssessmentType, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const count = filteredGrades.length;
    if (count === 0) return { count: 0, avg: 0, highest: 0, lowest: 0, passed: 0, passRate: 0 };
    const total = filteredGrades.reduce((sum, g) => sum + g.score, 0);
    const passed = filteredGrades.filter((g) => g.score >= 75).length;
    const scores = filteredGrades.map((g) => g.score);
    return {
      count,
      avg: Math.round((total / count) * 10) / 10,
      highest: Math.max(...scores),
      lowest: Math.min(...scores),
      passed,
      passRate: Math.round((passed / count) * 100),
    };
  }, [filteredGrades]);

  // Open Batch Entry Sheet
  const handleOpenBatchEntry = () => {
    setBatchAssessmentType('UH');
    setBatchTitle(`UH 1: ${selectedSubject}`);
    const initScores: Record<string, number> = {};
    const initNotes: Record<string, string> = {};
    classStudents.forEach((st) => {
      initScores[st.id] = 80;
      initNotes[st.id] = '';
    });
    setBatchScores(initScores);
    setBatchNotes(initNotes);
    setBatchEntryOpen(true);
  };

  const handleSaveBatchGrades = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (!batchTitle.trim()) {
      setErrorFeedback('Judul penilaian wajib diisi.');
      return;
    }
    if (classStudents.length === 0) {
      setErrorFeedback('Tidak ada siswa aktif di kelas ini.');
      return;
    }

    setSubmitting(true);
    setErrorFeedback(null);
    let successCount = 0;

    try {
      for (const st of classStudents) {
        const scoreVal = batchScores[st.id] ?? 0;
        const notesVal = batchNotes[st.id] || '';
        await createGradeRecord({
          student: st,
          classId: selectedClassId,
          className: selectedClass ? `Kelas ${selectedClass.name}` : st.className,
          subject: selectedSubject,
          assessmentType: batchAssessmentType,
          title: batchTitle.trim(),
          score: scoreVal,
          maxScore: 100,
          notes: notesVal,
          semester: selectedSemester,
          teacherUid: firebaseUser.uid,
          teacherName: profile?.displayName || 'Guru Madrasah',
          teacherUids: classTeacherUidsMap[selectedClassId || st.classId],
        });
        successCount += 1;
      }
      setFeedback(`Berhasil menyimpan ${successCount} nilai siswa untuk "${batchTitle}".`);
      setBatchEntryOpen(false);
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menyimpan nilai kelas.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSingleGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const targetStudent = students.find((s) => s.id === singleStudentId);
    if (!targetStudent) {
      setErrorFeedback('Pilih siswa terlebih dahulu.');
      return;
    }
    if (!singleTitle.trim()) {
      setErrorFeedback('Judul penilaian wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingGrade) {
        await updateGradeRecord(editingGrade.id, {
          subject: selectedSubject,
          assessmentType: singleAssessmentType,
          title: singleTitle.trim(),
          score: singleScore,
          notes: singleNotes.trim(),
          semester: selectedSemester,
        });
        setFeedback(`Nilai siswa ${targetStudent.fullName} berhasil diperbarui.`);
      } else {
        await createGradeRecord({
          student: targetStudent,
          classId: selectedClassId,
          className: selectedClass ? `Kelas ${selectedClass.name}` : targetStudent.className,
          subject: selectedSubject,
          assessmentType: singleAssessmentType,
          title: singleTitle.trim(),
          score: singleScore,
          maxScore: 100,
          notes: singleNotes.trim(),
          semester: selectedSemester,
          teacherUid: firebaseUser.uid,
          teacherName: profile?.displayName || 'Guru Madrasah',
          teacherUids: classTeacherUidsMap[selectedClassId || targetStudent.classId],
        });
        setFeedback(`Nilai siswa ${targetStudent.fullName} berhasil ditambahkan.`);
      }
      setSingleEntryOpen(false);
      setEditingGrade(null);
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menyimpan nilai.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEditGrade = (grade: GradeRecord) => {
    setEditingGrade(grade);
    setSingleStudentId(grade.studentId);
    setSingleAssessmentType(grade.assessmentType);
    setSingleTitle(grade.title);
    setSingleScore(grade.score);
    setSingleNotes(grade.notes);
    setSelectedSubject(grade.subject);
    setSelectedSemester(grade.semester);
    setSingleEntryOpen(true);
  };

  const handleDeleteGrade = async (gradeId: string) => {
    if (!window.confirm('Hapus data nilai ini?')) return;
    try {
      await deleteGradeRecord(gradeId);
      setFeedback('Data nilai berhasil dihapus.');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menghapus nilai.');
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const rows = filteredGrades.map((g, idx) => [
      idx + 1,
      g.studentName,
      g.className,
      g.subject,
      g.semester,
      g.assessmentType,
      g.title,
      g.score,
      100,
      g.score >= 75 ? 'Tuntas' : 'Remedial',
      g.teacherName,
      g.notes || '-',
    ]);

    const ws = XLSX.utils.aoa_to_sheet([
      ['REKAPITULASI BUKU NILAI AKADEMIK MADRASAH'],
      [`Kelas: ${selectedClass ? selectedClass.name : 'Semua Kelas'} | Mapel: ${selectedSubject} | Semester: ${selectedSemester}`],
      [`Tanggal Ekspor: ${new Date().toLocaleDateString('id-ID')}`],
      [],
      [
        'No',
        'Nama Siswa',
        'Kelas',
        'Mata Pelajaran',
        'Semester',
        'Jenis Asesmen',
        'Judul Penilaian',
        'Nilai',
        'Skala Maksimal',
        'Ketuntasan KKM',
        'Guru Pengampu',
        'Catatan Guru',
      ],
      ...rows,
    ]);

    ws['!cols'] = [
      { wch: 5 },
      { wch: 28 },
      { wch: 14 },
      { wch: 22 },
      { wch: 18 },
      { wch: 16 },
      { wch: 28 },
      { wch: 10 },
      { wch: 14 },
      { wch: 16 },
      { wch: 22 },
      { wch: 30 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Buku Nilai');
    XLSX.writeFile(wb, `Buku_Nilai_${selectedSubject.replace(/[^a-zA-Z0-9_-]/g, '_')}_${selectedSemester.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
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
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold mb-2">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Buku Nilai &amp; Asesmen Madrasah</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#111C18]">
            Pengelolaan Nilai Siswa
          </h1>
          <p className="text-sm text-[#5C6660] mt-1">
            Kelola nilai Ulangan Harian (UH), Sumatif Tengah Semester (STS / UTS), Sumatif Akhir Semester (SAS / UAS), Tugas, dan Praktik.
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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Rekap</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingGrade(null);
              setSingleStudentId(classStudents[0]?.id || '');
              setSingleTitle('');
              setSingleNotes('');
              setSingleEntryOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#064E3B]" />
            <span>Input Nilai Satuan</span>
          </button>

          <button
            type="button"
            onClick={handleOpenBatchEntry}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer shadow-sm"
          >
            <Users className="w-4 h-4 text-[#F3D88B]" />
            <span>Input Cepat 1 Kelas</span>
          </button>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-[#111C18] mb-1">Pilih Kelas</label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
            >
              {(!isScopedTeacherAccount || classes.length > 1) && (
                <option value="">{isScopedTeacherAccount ? 'Semua Kelas Diampu' : 'Semua Kelas'}</option>
              )}
              {isScopedTeacherAccount && classes.length === 0 && (
                <option value="">Belum ada kelas diampu</option>
              )}
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Kelas {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[#111C18] mb-1">Mata Pelajaran</label>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
            >
              {DEFAULT_SUBJECTS.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[#111C18] mb-1">Semester</label>
            <select
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value as SemesterType)}
              className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
            >
              <option value="Ganjil 2026/2027">Ganjil 2026/2027</option>
              <option value="Genap 2026/2027">Genap 2026/2027</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[#111C18] mb-1">Jenis Asesmen</label>
            <select
              value={filterAssessmentType}
              onChange={(e) => setFilterAssessmentType(e.target.value as AssessmentType | 'semua')}
              className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18]"
            >
              <option value="semua">Semua Asesmen</option>
              <option value="UH">Sumatif / Ulangan Harian (UH)</option>
              <option value="STS">Sumatif Tengah Semester (STS)</option>
              <option value="UTS">Sumatif Tengah Semester (STS/UTS)</option>
              <option value="SAS">Sumatif Akhir Semester (SAS)</option>
              <option value="UAS">Sumatif Akhir Semester (SAS/UAS)</option>
              <option value="TKA">Tes Kemampuan Akademik (TKA)</option>
              <option value="Tugas">Tugas</option>
              <option value="Praktik">Praktik</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#EAE6DB]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#8A928C] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa atau judul asesmen..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
            />
          </div>

          <p className="text-xs text-[#5C6660]">
            Menampilkan <strong>{filteredGrades.length}</strong> entri nilai siswa
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Rata-rata Nilai</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
            {stats.count > 0 ? stats.avg : '-'}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Nilai Tertinggi</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1">
            {stats.count > 0 ? stats.highest : '-'}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Nilai Terendah</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1">
            {stats.count > 0 ? stats.lowest : '-'}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-[#D4CFC2] bg-white">
          <p className="text-xs text-[#5C6660]">Ketuntasan KKM (&ge;75)</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
            {stats.count > 0 ? `${stats.passRate}%` : '-'}
          </p>
        </div>
      </div>

      {/* Table of Grades */}
      <div className="overflow-x-auto border border-[#DDD9CE] rounded-xl bg-white shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-semibold text-[#5C6660]">
              <th className="py-3 px-4">Nama Siswa</th>
              <th className="py-3 px-4">Mata Pelajaran</th>
              <th className="py-3 px-4">Jenis Asesmen</th>
              <th className="py-3 px-4">Judul Penilaian</th>
              <th className="py-3 px-4 text-center">Nilai</th>
              <th className="py-3 px-4 text-center">Status</th>
              <th className="py-3 px-4">Catatan Guru</th>
              <th className="py-3 px-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE2] text-sm">
            {filteredGrades.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-[#5C6660]">
                  Belum ada catatan nilai untuk filter ini. Klik &ldquo;Input Cepat 1 Kelas&rdquo; untuk memulai.
                </td>
              </tr>
            ) : (
              filteredGrades.map((g) => {
                const passed = g.score >= 75;
                return (
                  <tr key={g.id} className="hover:bg-[#FAF8F2] transition-colors">
                    <td className="py-3 px-4 font-medium text-[#111C18]">
                      {g.studentName}
                      <span className="block text-[11px] text-[#5C6660] font-normal">{g.className}</span>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-[#4A5550]">{g.subject}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${ASSESSMENT_TYPE_BADGES[g.assessmentType]}`}>
                        {g.assessmentType}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#111C18] max-w-xs truncate">{g.title}</td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums font-bold text-base text-[#111C18]">
                      {g.score}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${passed ? 'text-[#064E3B] bg-[#E4EFE9]' : 'text-red-700 bg-red-50'}`}>
                        {passed ? 'Tuntas' : 'Remedial'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#5C6660] max-w-xs truncate">
                      {g.notes || '-'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditGrade(g)}
                          className="p-1.5 rounded-lg border border-[#D4CFC2] bg-white text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
                          title="Edit Nilai"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGrade(g.id)}
                          className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                          title="Hapus Nilai"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Batch Entry Modal (Input 1 Kelas Sekaligus) */}
      {batchEntryOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-5 border border-[#DDD9CE] shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DB]">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111C18]">
                  Lembar Penilaian Cepat 1 Kelas
                </h3>
                <p className="text-xs text-[#5C6660]">
                  {selectedClass ? `Kelas ${selectedClass.name}` : 'Semua Siswa'} · {selectedSubject} · {selectedSemester}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchEntryOpen(false)}
                className="p-1 text-[#8A928C] hover:text-[#111C18] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBatchGrades} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                <div className="sm:col-span-4 space-y-1">
                  <label className="font-semibold text-[#111C18]">Jenis Penilaian</label>
                  <select
                    value={batchAssessmentType}
                    onChange={(e) => setBatchAssessmentType(e.target.value as AssessmentType)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18]"
                  >
                    <option value="UH">Sumatif / Ulangan Harian (UH)</option>
                    <option value="STS">Sumatif Tengah Semester (STS)</option>
                    <option value="UTS">Sumatif Tengah Semester (STS/UTS)</option>
                    <option value="SAS">Sumatif Akhir Semester (SAS)</option>
                    <option value="UAS">Sumatif Akhir Semester (SAS/UAS)</option>
                    <option value="TKA">Tes Kemampuan Akademik (TKA)</option>
                    <option value="Tugas">Tugas</option>
                    <option value="Praktik">Praktik</option>
                  </select>
                </div>
                <div className="sm:col-span-8 space-y-1">
                  <label className="font-semibold text-[#111C18]">Judul / Materi Asesmen</label>
                  <input
                    type="text"
                    required
                    value={batchTitle}
                    onChange={(e) => setBatchTitle(e.target.value)}
                    placeholder="Contoh: UH 1 Bab Wudhu & Shalat"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                  />
                </div>
              </div>

              <div className="border border-[#EAE6DB] rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F5F3EC] text-[#5C6660] font-semibold border-b border-[#EAE6DB]">
                    <tr>
                      <th className="py-2.5 px-3 w-8">No</th>
                      <th className="py-2.5 px-3">Nama Siswa</th>
                      <th className="py-2.5 px-3 w-28 text-center">Nilai (0-100)</th>
                      <th className="py-2.5 px-3">Catatan Guru (Opsional)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE2]">
                    {classStudents.map((st, idx) => (
                      <tr key={st.id} className="hover:bg-[#FAF8F2]">
                        <td className="py-2 px-3 font-mono text-[#5C6660]">{idx + 1}</td>
                        <td className="py-2 px-3 font-medium text-[#111C18]">{st.fullName}</td>
                        <td className="py-2 px-3 text-center">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            required
                            value={batchScores[st.id] ?? 80}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setBatchScores((prev) => ({ ...prev, [st.id]: val }));
                            }}
                            className="w-20 px-2 py-1 rounded border border-[#D4CFC2] bg-white text-center font-mono font-bold text-xs"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            maxLength={300}
                            value={batchNotes[st.id] || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBatchNotes((prev) => ({ ...prev, [st.id]: val }));
                            }}
                            placeholder="Catatan perkembangan..."
                            className="w-full px-2 py-1 rounded border border-[#D4CFC2] bg-white text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBatchEntryOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D4CFC2] text-xs font-medium text-[#4A5550]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Menyimpan Semua...' : 'Simpan Nilai 1 Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Entry Modal */}
      {singleEntryOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-[#DDD9CE] shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DB]">
              <h3 className="font-display text-base font-bold text-[#111C18]">
                {editingGrade ? 'Edit Data Nilai' : 'Input Nilai Siswa Satuan'}
              </h3>
              <button
                type="button"
                onClick={() => setSingleEntryOpen(false)}
                className="p-1 text-[#8A928C] hover:text-[#111C18] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSingleGrade} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#111C18] mb-1">Pilih Siswa</label>
                <select
                  disabled={!!editingGrade}
                  value={singleStudentId}
                  onChange={(e) => setSingleStudentId(e.target.value)}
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
                  <label className="block font-semibold text-[#111C18] mb-1">Jenis Asesmen</label>
                  <select
                    value={singleAssessmentType}
                    onChange={(e) => setSingleAssessmentType(e.target.value as AssessmentType)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                  >
                    <option value="UH">Sumatif / Ulangan Harian (UH)</option>
                    <option value="STS">Sumatif Tengah Semester (STS)</option>
                    <option value="UTS">STS / UTS</option>
                    <option value="SAS">Sumatif Akhir Semester (SAS)</option>
                    <option value="UAS">SAS / UAS</option>
                    <option value="TKA">Tes Kemampuan Akademik (TKA)</option>
                    <option value="Tugas">Tugas</option>
                    <option value="Praktik">Praktik</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#111C18] mb-1">Nilai (0-100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={singleScore}
                    onChange={(e) => setSingleScore(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white font-mono font-bold text-xs text-[#111C18]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#111C18] mb-1">Judul Penilaian</label>
                <input
                  type="text"
                  required
                  value={singleTitle}
                  onChange={(e) => setSingleTitle(e.target.value)}
                  placeholder="Contoh: Asesmen Fiqih Shalat Berjamaah"
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#111C18] mb-1">Catatan Guru (Opsional)</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={singleNotes}
                  onChange={(e) => setSingleNotes(e.target.value)}
                  placeholder="Catatan motivasi atau masukan perbaikan..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setSingleEntryOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] text-xs font-medium text-[#4A5550]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Nilai'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
