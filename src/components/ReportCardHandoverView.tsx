import { useEffect, useMemo, useState } from 'react';
import {
  BookCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { LIMITS, todayIsoDate } from '../lib/validation';
import {
  deleteReportCardHandover,
  saveReportCardHandover,
  updateReportCardHandoverEntries,
} from '../services/reportCardHandoverService';
import {
  MadrasahIdentity,
  ReportCardHandoverEntry,
  ReportCardHandoverRecord,
  ReportCardPickupRelation,
  ReportCardPickupStatus,
  ReportCardReturnStatus,
  ReportCardSemester,
  SchoolClass,
  StudentRecord,
} from '../types/school';
import { resolveProofSignaturePlace } from '../utils/physicalProofPdf';
import { formatReceiptIndoDate } from '../utils/receiptPdf';
import {
  downloadReportCardHandoverPdf,
  exportReportCardHandoverExcel,
} from '../utils/reportCardHandoverPdf';

interface ReportCardHandoverViewProps {
  handovers: ReportCardHandoverRecord[];
  classes: SchoolClass[];
  students: StudentRecord[];
  madrasahIdentity?: MadrasahIdentity | null;
  classTeacherUidsMap?: Record<string, string[]>;
  isAdmin?: boolean;
}

type StatusFilter =
  | 'all'
  | 'belum_diambil'
  | 'sudah_diambil'
  | 'belum_dikembalikan'
  | 'sudah_diterima';

const RELATIONS: Array<{ value: ReportCardPickupRelation; label: string }> = [
  { value: '', label: '- Pilih Hubungan -' },
  { value: 'Ibu', label: 'Ibu Kandung' },
  { value: 'Ayah', label: 'Ayah Kandung' },
  { value: 'Wali', label: 'Wali Murid' },
  { value: 'Saudara', label: 'Saudara / Keluarga' },
  { value: 'Siswa', label: 'Siswa Sendiri' },
];

export function ReportCardHandoverView({
  handovers,
  classes,
  students,
  madrasahIdentity,
  classTeacherUidsMap = {},
  isAdmin = false,
}: ReportCardHandoverViewProps) {
  const { firebaseUser, profile } = useAuth();

  const [selectedHandoverId, setSelectedHandoverId] = useState<string>('');
  const [filterClassId, setFilterClassId] = useState<string>('all');
  const [filterSemester, setFilterSemester] = useState<'all' | ReportCardSemester>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [entryStatusFilter, setEntryStatusFilter] = useState<StatusFilter>('all');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [busyEntryStudentId, setBusyEntryStudentId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Create / Edit Handover Modal State
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [formClassId, setFormClassId] = useState('');
  const [formSemester, setFormSemester] = useState<ReportCardSemester>('Ganjil');
  const [formAcademicYear, setFormAcademicYear] = useState('2026/2027');
  const [formTitle, setFormTitle] = useState('');
  const [formScheduledPickupDate, setFormScheduledPickupDate] = useState(todayIsoDate());
  const [formScheduledReturnDate, setFormScheduledReturnDate] = useState('');
  const [formHomeroomTeacherUid, setFormHomeroomTeacherUid] = useState('');
  const [formHomeroomTeacherName, setFormHomeroomTeacherName] = useState('');
  const [formHeadmasterName, setFormHeadmasterName] = useState('');
  const [formSignaturePlace, setFormSignaturePlace] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formEntries, setFormEntries] = useState<ReportCardHandoverEntry[]>([]);

  // Inline Pickup / Return Entry Recording Modal State
  const [entryModal, setEntryModal] = useState<{
    handover: ReportCardHandoverRecord;
    entry: ReportCardHandoverEntry;
    mode: 'pickup' | 'return';
  } | null>(null);
  const [entryPickupStatus, setEntryPickupStatus] =
    useState<ReportCardPickupStatus>('Sudah Diambil');
  const [entryPickupDate, setEntryPickupDate] = useState(todayIsoDate());
  const [entryPickupPersonName, setEntryPickupPersonName] = useState('');
  const [entryPickupRelation, setEntryPickupRelation] = useState<ReportCardPickupRelation>('Ibu');
  const [entryReturnStatus, setEntryReturnStatus] =
    useState<ReportCardReturnStatus>('Sudah Diterima');
  const [entryReturnDate, setEntryReturnDate] = useState(todayIsoDate());
  const [entryReturnReceiverName, setEntryReturnReceiverName] = useState('');
  const [entryNotes, setEntryNotes] = useState('');
  const [savingEntryModal, setSavingEntryModal] = useState(false);

  // Print Preview Modal State
  const [previewRecord, setPreviewRecord] = useState<ReportCardHandoverRecord | null>(null);

  const activeClasses = useMemo(
    () =>
      [...classes]
        .filter((c) => c.isActive !== false)
        .sort((a, b) => a.name.localeCompare(b.name, 'id-ID')),
    [classes]
  );

  const filteredHandovers = useMemo(() => {
    return handovers.filter((h) => {
      if (filterClassId !== 'all' && h.classId !== filterClassId) return false;
      if (filterSemester !== 'all' && h.semester !== filterSemester) return false;
      return true;
    });
  }, [handovers, filterClassId, filterSemester]);

  useEffect(() => {
    if (filteredHandovers.length === 0) {
      setSelectedHandoverId('');
      return;
    }
    const stillExists = filteredHandovers.some((h) => h.id === selectedHandoverId);
    if (!stillExists) {
      setSelectedHandoverId(filteredHandovers[0].id);
    }
  }, [filteredHandovers, selectedHandoverId]);

  const activeHandover = useMemo(
    () => filteredHandovers.find((h) => h.id === selectedHandoverId) || null,
    [filteredHandovers, selectedHandoverId]
  );

  const studentsById = useMemo(() => {
    const map = new Map<string, StudentRecord>();
    students.forEach((s) => map.set(s.id, s));
    return map;
  }, [students]);

  const kpiSummary = useMemo(() => {
    return filteredHandovers.reduce(
      (acc, h) => {
        acc.lists += 1;
        acc.students += h.entryCount || h.entries.length;
        acc.pickedUp += h.pickedUpCount || 0;
        acc.returned += h.returnedCount || 0;
        return acc;
      },
      { lists: 0, students: 0, pickedUp: 0, returned: 0 }
    );
  }, [filteredHandovers]);

  const filteredEntries = useMemo(() => {
    if (!activeHandover) return [];
    const q = searchTerm.trim().toLowerCase();
    return activeHandover.entries
      .map((entry, originalIndex) => ({ entry, originalIndex }))
      .filter(({ entry }) => {
        if (entryStatusFilter === 'belum_diambil' && entry.pickupStatus !== 'Belum Diambil') {
          return false;
        }
        if (entryStatusFilter === 'sudah_diambil' && entry.pickupStatus !== 'Sudah Diambil') {
          return false;
        }
        if (
          entryStatusFilter === 'belum_dikembalikan' &&
          entry.returnStatus !== 'Belum Dikembalikan'
        ) {
          return false;
        }
        if (entryStatusFilter === 'sudah_diterima' && entry.returnStatus !== 'Sudah Diterima') {
          return false;
        }
        if (q) {
          const hay = `${entry.studentName} ${entry.nisn} ${entry.pickupPersonName} ${entry.returnReceiverName} ${entry.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [activeHandover, searchTerm, entryStatusFilter]);

  const buildEntriesFromClass = (
    targetClassId: string,
    existingEntries: ReportCardHandoverEntry[] = []
  ): ReportCardHandoverEntry[] => {
    const existingMap = new Map(existingEntries.map((e) => [e.studentId, e]));
    const classStudents = students
      .filter(
        (s) =>
          s.classId === targetClassId &&
          s.status !== 'Mutasi Keluar' &&
          s.status !== 'Alumni'
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id-ID'))
      .slice(0, LIMITS.RAPORT_ENTRIES_MAX);

    return classStudents.map((s) => {
      const prev = existingMap.get(s.id);
      if (prev) {
        return {
          ...prev,
          nisn: s.nisn || prev.nisn || '',
          studentName: s.fullName || prev.studentName,
        };
      }
      return {
        studentId: s.id,
        nisn: s.nisn || '',
        studentName: s.fullName,
        pickupStatus: 'Belum Diambil',
        pickupDate: '',
        pickupPersonName: '',
        pickupRelation: '',
        returnStatus: 'Belum Dikembalikan',
        returnDate: '',
        returnReceiverName: '',
        notes: '',
      };
    });
  };

  const openCreateModal = () => {
    const defaultClass = activeClasses[0];
    const defaultClassId =
      (filterClassId !== 'all' && activeClasses.find((c) => c.id === filterClassId)?.id) ||
      defaultClass?.id ||
      '';
    const classObj = activeClasses.find((c) => c.id === defaultClassId);
    const semester: ReportCardSemester = filterSemester === 'Genap' ? 'Genap' : 'Ganjil';
    const year = classObj?.academicYear || '2026/2027';

    setEditingId(null);
    setFormClassId(defaultClassId);
    setFormSemester(semester);
    setFormAcademicYear(year);
    setFormTitle(
      classObj
        ? `Daftar Pengambilan & Penerimaan Raport ${classObj.name} - Semester ${semester} ${year}`
        : `Daftar Pengambilan & Penerimaan Raport - Semester ${semester} ${year}`
    );
    setFormScheduledPickupDate(todayIsoDate());
    setFormScheduledReturnDate('');
    setFormHomeroomTeacherUid(classObj?.homeroomTeacherUid || firebaseUser?.uid || '');
    setFormHomeroomTeacherName(
      classObj?.homeroomTeacherName || profile?.displayName || 'Wali Kelas'
    );
    setFormHeadmasterName(madrasahIdentity?.namaKepalaMadrasah || '');
    setFormSignaturePlace(resolveProofSignaturePlace('', madrasahIdentity));
    setFormNotes('');
    setFormEntries(defaultClassId ? buildEntriesFromClass(defaultClassId) : []);
    setFeedback(null);
    setEditorOpen(true);
  };

  const openEditModal = (record: ReportCardHandoverRecord) => {
    setEditingId(record.id);
    setFormClassId(record.classId);
    setFormSemester(record.semester);
    setFormAcademicYear(record.academicYear);
    setFormTitle(record.title);
    setFormScheduledPickupDate(record.scheduledPickupDate);
    setFormScheduledReturnDate(record.scheduledReturnDate || '');
    setFormHomeroomTeacherUid(record.homeroomTeacherUid || '');
    setFormHomeroomTeacherName(record.homeroomTeacherName || '');
    setFormHeadmasterName(record.headmasterName || madrasahIdentity?.namaKepalaMadrasah || '');
    setFormSignaturePlace(
      record.signaturePlace || resolveProofSignaturePlace('', madrasahIdentity)
    );
    setFormNotes(record.notes || '');
    setFormEntries(record.entries.map((e) => ({ ...e })));
    setFeedback(null);
    setEditorOpen(true);
  };

  const handleClassSelectionChange = (nextClassId: string) => {
    setFormClassId(nextClassId);
    const classObj = activeClasses.find((c) => c.id === nextClassId);
    if (!classObj) return;
    if (!editingId) {
      setFormTitle(
        `Daftar Pengambilan & Penerimaan Raport ${classObj.name} - Semester ${formSemester} ${
          classObj.academicYear || formAcademicYear
        }`
      );
      setFormAcademicYear(classObj.academicYear || formAcademicYear);
      setFormHomeroomTeacherUid(classObj.homeroomTeacherUid || firebaseUser?.uid || '');
      setFormHomeroomTeacherName(
        classObj.homeroomTeacherName || profile?.displayName || 'Wali Kelas'
      );
      setFormEntries(buildEntriesFromClass(nextClassId));
    }
  };

  const handleSyncStudentsToForm = () => {
    if (!formClassId) return;
    const synced = buildEntriesFromClass(formClassId, formEntries);
    const syncedIds = new Set(synced.map((e) => e.studentId));
    const manualOnly = formEntries.filter(
      (e) => e.studentId.startsWith('manual_') && !syncedIds.has(e.studentId)
    );
    setFormEntries([...synced, ...manualOnly].slice(0, LIMITS.RAPORT_ENTRIES_MAX));
  };

  const handleAddManualRow = () => {
    if (formEntries.length >= LIMITS.RAPORT_ENTRIES_MAX) return;
    setFormEntries((prev) => [
      ...prev,
      {
        studentId: `manual_${Date.now()}_${prev.length + 1}`,
        nisn: '',
        studentName: '',
        pickupStatus: 'Belum Diambil',
        pickupDate: '',
        pickupPersonName: '',
        pickupRelation: '',
        returnStatus: 'Belum Dikembalikan',
        returnDate: '',
        returnReceiverName: '',
        notes: '',
      },
    ]);
  };

  const handleSaveForm = async () => {
    if (!firebaseUser) return;
    setSavingForm(true);
    setFeedback(null);
    try {
      const classObj = classes.find((c) => c.id === formClassId);
      const classTeacherUids = classTeacherUidsMap[formClassId] || [];
      const savedId = await saveReportCardHandover(
        {
          id: editingId || undefined,
          title: formTitle,
          classId: formClassId,
          className: classObj?.name || 'MI',
          semester: formSemester,
          academicYear: formAcademicYear,
          scheduledPickupDate: formScheduledPickupDate,
          scheduledReturnDate: formScheduledReturnDate,
          homeroomTeacherUid: formHomeroomTeacherUid,
          homeroomTeacherName: formHomeroomTeacherName,
          headmasterName: formHeadmasterName,
          signaturePlace: formSignaturePlace,
          notes: formNotes,
          teacherUids: classTeacherUids,
          entries: formEntries.filter((e) => e.studentName.trim().length > 0),
        },
        firebaseUser.uid,
        profile?.displayName || 'Wali Kelas'
      );
      setSelectedHandoverId(savedId);
      setEditorOpen(false);
      setFeedback({
        type: 'success',
        text: editingId
          ? 'Daftar pengambilan & penerimaan Raport berhasil diperbarui.'
          : 'Daftar pengambilan & penerimaan Raport baru berhasil dibuat.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal menyimpan daftar Raport.',
      });
    } finally {
      setSavingForm(false);
    }
  };

  const openEntryActionModal = (
    handover: ReportCardHandoverRecord,
    entry: ReportCardHandoverEntry,
    mode: 'pickup' | 'return'
  ) => {
    const studentInfo = studentsById.get(entry.studentId);
    const defaultParent =
      entry.pickupPersonName ||
      studentInfo?.motherName ||
      studentInfo?.fatherName ||
      studentInfo?.parentName ||
      '';

    setEntryModal({ handover, entry, mode });
    if (mode === 'pickup') {
      setEntryPickupStatus('Sudah Diambil');
      setEntryPickupDate(entry.pickupDate || handover.scheduledPickupDate || todayIsoDate());
      setEntryPickupPersonName(defaultParent);
      setEntryPickupRelation(entry.pickupRelation || 'Ibu');
    } else {
      setEntryReturnStatus('Sudah Diterima');
      setEntryReturnDate(entry.returnDate || handover.scheduledReturnDate || todayIsoDate());
      setEntryReturnReceiverName(
        entry.returnReceiverName ||
          handover.homeroomTeacherName ||
          profile?.displayName ||
          'Wali Kelas'
      );
    }
    setEntryNotes(entry.notes || '');
  };

  const handleSaveEntryModal = async () => {
    if (!entryModal) return;
    setSavingEntryModal(true);
    setFeedback(null);
    try {
      const { handover, entry, mode } = entryModal;
      const nextEntries = handover.entries.map((item) => {
        if (item.studentId !== entry.studentId) return item;
        if (mode === 'pickup') {
          return {
            ...item,
            pickupStatus: entryPickupStatus,
            pickupDate: entryPickupStatus === 'Sudah Diambil' ? entryPickupDate : '',
            pickupPersonName:
              entryPickupStatus === 'Sudah Diambil' ? entryPickupPersonName.trim() : '',
            pickupRelation: entryPickupStatus === 'Sudah Diambil' ? entryPickupRelation : '',
            notes: entryNotes.trim(),
          };
        }
        return {
          ...item,
          returnStatus: entryReturnStatus,
          returnDate: entryReturnStatus === 'Sudah Diterima' ? entryReturnDate : '',
          returnReceiverName:
            entryReturnStatus === 'Sudah Diterima' ? entryReturnReceiverName.trim() : '',
          notes: entryNotes.trim(),
        };
      });

      await updateReportCardHandoverEntries(handover, nextEntries);
      setEntryModal(null);
      setFeedback({
        type: 'success',
        text:
          mode === 'pickup'
            ? `Status pengambilan Raport ${entry.studentName} berhasil disimpan.`
            : `Status penerimaan kembali Raport ${entry.studentName} berhasil disimpan.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal memperbarui status Raport siswa.',
      });
    } finally {
      setSavingEntryModal(false);
    }
  };

  const handleQuickResetEntry = async (
    handover: ReportCardHandoverRecord,
    entry: ReportCardHandoverEntry,
    mode: 'pickup' | 'return'
  ) => {
    setBusyEntryStudentId(`${entry.studentId}_${mode}`);
    setFeedback(null);
    try {
      const nextEntries = handover.entries.map((item) => {
        if (item.studentId !== entry.studentId) return item;
        if (mode === 'pickup') {
          return {
            ...item,
            pickupStatus: 'Belum Diambil' as const,
            pickupDate: '',
            pickupPersonName: '',
            pickupRelation: '' as const,
          };
        }
        return {
          ...item,
          returnStatus: 'Belum Dikembalikan' as const,
          returnDate: '',
          returnReceiverName: '',
        };
      });
      await updateReportCardHandoverEntries(handover, nextEntries);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal mengubah status.',
      });
    } finally {
      setBusyEntryStudentId(null);
    }
  };

  const handleConfirmDelete = async (handoverId: string) => {
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteReportCardHandover(handoverId);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        text: 'Daftar pengambilan & penerimaan Raport berhasil dihapus.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal menghapus daftar Raport.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleBrowserPrint = () => {
    if (typeof document === 'undefined') return;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-raport-print-page', 'true');
    styleEl.textContent = '@page { size: A4 landscape; margin: 5mm 6mm; }';
    document.head.appendChild(styleEl);
    document.body.classList.add('printing-raport');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing-raport');
      styleEl.remove();
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1200);
    }, 60);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F3D88B]">
            Administrasi Akademik & Wali Kelas · Semester Ganjil / Genap
          </p>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-1">
            Daftar Pengambilan & Penerimaan Raport
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Buat daftar serah terima Raport per kelas, catat tanggal dan nama orang tua/wali pengambil
            serta penerimaan kembali Raport ke madrasah, lalu cetak atau unduh PDF & Excel resmi.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          disabled={activeClasses.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Daftar Raport</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs sm:text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Daftar Kelas Aktif</span>
            <ClipboardList className="w-4 h-4 text-[#064E3B]" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {kpiSummary.lists}
          </p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Total Siswa Terdaftar</span>
            <Users className="w-4 h-4 text-sky-700" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {kpiSummary.students}
          </p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Raport Sudah Diambil</span>
            <UserCheck className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
            {kpiSummary.pickedUp}
          </p>
        </div>
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Raport Diterima Kembali</span>
            <BookCheck className="w-4 h-4 text-amber-700" />
          </div>
          <p className="font-mono text-2xl font-bold text-amber-700 mt-1 tabular-nums">
            {kpiSummary.returned}
          </p>
        </div>
      </div>

      {/* Filter & Register Selector Bar */}
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:border-[#064E3B]"
            >
              <option value="all">Semua Kelas ({activeClasses.length})</option>
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value as 'all' | ReportCardSemester)}
              className="px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:border-[#064E3B]"
            >
              <option value="all">Semua Semester</option>
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
          </div>

          {!isAdmin && activeClasses.length === 0 && (
            <p className="text-xs text-amber-700 font-medium">
              Akun Anda belum ditetapkan sebagai Wali Kelas / pengampu kelas aktif.
            </p>
          )}
        </div>

        {filteredHandovers.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {filteredHandovers.map((h) => {
              const selected = h.id === activeHandover?.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setSelectedHandoverId(h.id)}
                  className={`px-3.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#064E3B] text-white border-[#064E3B]'
                      : 'bg-white text-slate-800 border-[#DDD9CE] hover:bg-[#F1F0EA]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold">{h.className}</span>
                    <span
                      className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${
                        selected
                          ? 'bg-white/15 text-[#F3D88B]'
                          : 'bg-[#E4EFE9] text-[#064E3B]'
                      }`}
                    >
                      {h.semester} {h.academicYear}
                    </span>
                  </div>
                  <p
                    className={`text-[11px] font-mono tabular-nums mt-1 ${
                      selected ? 'text-[#C6DDD4]' : 'text-slate-500'
                    }`}
                  >
                    Ambil {h.pickedUpCount}/{h.entryCount} · Kembali {h.returnedCount}/{h.entryCount}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty State or Active Register Table */}
      {!activeHandover ? (
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#E4EFE9] text-[#064E3B] flex items-center justify-center mx-auto">
            <ClipboardList className="w-6 h-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Belum Ada Daftar Pengambilan & Penerimaan Raport
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
            Klik tombol di bawah untuk membuat daftar Raport kelas secara otomatis dari data siswa
            aktif, lalu catat pengambilan maupun penerimaan kembali Raport dengan mudah.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={activeClasses.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-sm font-semibold hover:bg-[#04392B] disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Daftar Raport Pertama</span>
          </button>
        </div>
      ) : (
        <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl overflow-hidden">
          {/* Active Register Metadata & Export Bar */}
          <div className="p-5 border-b border-[#DDD9CE] space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold">
                    {activeHandover.className}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#F1F0EA] text-slate-700 text-xs font-semibold">
                    Semester {activeHandover.semester} · {activeHandover.academicYear}
                  </span>
                </div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                  {activeHandover.title}
                </h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>
                    Wali Kelas:{' '}
                    <strong className="text-slate-900">{activeHandover.homeroomTeacherName}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="w-3.5 h-3.5 text-[#064E3B]" />
                    Jadwal Ambil:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {formatReceiptIndoDate(activeHandover.scheduledPickupDate)}
                    </strong>
                  </span>
                  <span>
                    Jadwal Kembali:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {activeHandover.scheduledReturnDate
                        ? formatReceiptIndoDate(activeHandover.scheduledReturnDate)
                        : '-'}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditModal(activeHandover)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-800 text-xs font-semibold hover:bg-[#F1F0EA] cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Daftar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRecord(activeHandover)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-800 text-xs font-semibold hover:bg-[#F1F0EA] cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Pratinjau & Cetak</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReportCardHandoverPdf(activeHandover, madrasahIdentity)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportReportCardHandoverExcel(activeHandover, madrasahIdentity)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>

                {confirmDeleteId === activeHandover.id ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => handleConfirmDelete(activeHandover.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                    >
                      {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-700 text-xs font-medium hover:bg-slate-100 cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeHandover.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
            </div>

            {/* Search & Entry Filter Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama siswa, NISN, atau pengambil..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `Semua (${activeHandover.entryCount})` },
                    {
                      id: 'belum_diambil',
                      label: `Belum Diambil (${
                        activeHandover.entryCount - activeHandover.pickedUpCount
                      })`,
                    },
                    {
                      id: 'sudah_diambil',
                      label: `Sudah Diambil (${activeHandover.pickedUpCount})`,
                    },
                    {
                      id: 'belum_dikembalikan',
                      label: `Belum Kembali (${
                        activeHandover.entryCount - activeHandover.returnedCount
                      })`,
                    },
                    {
                      id: 'sudah_diterima',
                      label: `Sudah Diterima (${activeHandover.returnedCount})`,
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEntryStatusFilter(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      entryStatusFilter === opt.id
                        ? 'bg-[#064E3B] text-white border-[#064E3B]'
                        : 'bg-white text-slate-700 border-[#DDD9CE] hover:bg-[#F1F0EA]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Register Data Grid */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F1F0EA] border-b border-[#DDD9CE] text-[11px] uppercase tracking-wide text-slate-600">
                  <th className="py-3 px-3 w-12 text-center font-semibold">No</th>
                  <th className="py-3 px-3 font-semibold">Siswa & NISN</th>
                  <th className="py-3 px-3 font-semibold">Pengambilan Raport (Ortu / Wali)</th>
                  <th className="py-3 px-3 font-semibold">Penerimaan / Kembali ke Madrasah</th>
                  <th className="py-3 px-3 font-semibold">Catatan</th>
                  <th className="py-3 px-3 text-right font-semibold">Aksi Catat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE6DC] text-xs sm:text-sm">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-xs sm:text-sm">
                      Tidak ada baris siswa yang cocok dengan pencarian atau filter status.
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map(({ entry, originalIndex }) => {
                    const isPicked = entry.pickupStatus === 'Sudah Diambil';
                    const isReturned = entry.returnStatus === 'Sudah Diterima';

                    return (
                      <tr
                        key={entry.studentId}
                        className="hover:bg-[#F7F5EE] transition-colors align-top"
                      >
                        <td className="py-3 px-3 text-center font-mono text-xs text-slate-500 tabular-nums">
                          {originalIndex + 1}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-900">{entry.studentName}</p>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            NISN: {entry.nisn || '-'}
                          </p>
                        </td>
                        <td className="py-3 px-3">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                                isPicked
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {isPicked ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock3 className="w-3 h-3" />
                              )}
                              <span>{entry.pickupStatus}</span>
                            </span>
                            {isPicked && (
                              <div className="text-xs text-slate-700 space-y-0.5">
                                <p className="font-medium">
                                  {entry.pickupPersonName || '-'}{' '}
                                  {entry.pickupRelation ? `(${entry.pickupRelation})` : ''}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  Tgl: {entry.pickupDate ? formatReceiptIndoDate(entry.pickupDate) : '-'}
                                </p>
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                                isReturned
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {isReturned ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Clock3 className="w-3 h-3" />
                              )}
                              <span>{entry.returnStatus}</span>
                            </span>
                            {isReturned && (
                              <div className="text-xs text-slate-700 space-y-0.5">
                                <p className="font-medium">
                                  Diterima: {entry.returnReceiverName || '-'}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  Tgl: {entry.returnDate ? formatReceiptIndoDate(entry.returnDate) : '-'}
                                </p>
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 max-w-[180px]">
                          {entry.notes || <span className="text-slate-400">-</span>}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEntryActionModal(activeHandover, entry, 'pickup')}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                                isPicked
                                  ? 'border-[#D4CFC2] bg-white text-slate-700 hover:bg-[#F1F0EA]'
                                  : 'border-[#064E3B] bg-[#064E3B] text-white hover:bg-[#04392B]'
                              }`}
                            >
                              {isPicked ? 'Ubah Ambil' : 'Catat Ambil'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEntryActionModal(activeHandover, entry, 'return')}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                                isReturned
                                  ? 'border-[#D4CFC2] bg-white text-slate-700 hover:bg-[#F1F0EA]'
                                  : 'border-amber-600 bg-amber-50 text-amber-900 hover:bg-amber-100'
                              }`}
                            >
                              {isReturned ? 'Ubah Terima' : 'Catat Terima'}
                            </button>
                            {(isPicked || isReturned) && (
                              <button
                                type="button"
                                disabled={
                                  busyEntryStudentId === `${entry.studentId}_pickup` ||
                                  busyEntryStudentId === `${entry.studentId}_return`
                                }
                                title="Reset status pengambilan/penerimaan baris ini"
                                onClick={() =>
                                  handleQuickResetEntry(
                                    activeHandover,
                                    entry,
                                    isReturned ? 'return' : 'pickup'
                                  )
                                }
                                className="px-2 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-slate-600 text-xs hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Daftar Raport */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#062C21] text-[#FAF8F2] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold">
                  {editingId
                    ? 'Edit Daftar Pengambilan & Penerimaan Raport'
                    : 'Buat Daftar Pengambilan & Penerimaan Raport'}
                </h3>
                <p className="text-xs text-[#C6DDD4]">
                  Pilih kelas, muat daftar siswa aktif, dan lengkapi jadwal pembagian maupun
                  pengembalian Raport.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kelas / Rombel
                  </label>
                  <select
                    value={formClassId}
                    disabled={Boolean(editingId)}
                    onChange={(e) => handleClassSelectionChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900 disabled:bg-slate-100"
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {activeClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Semester
                  </label>
                  <select
                    value={formSemester}
                    onChange={(e) => {
                      const nextSem = e.target.value as ReportCardSemester;
                      setFormSemester(nextSem);
                      if (!editingId) {
                        const cls = activeClasses.find((c) => c.id === formClassId);
                        if (cls) {
                          setFormTitle(
                            `Daftar Pengambilan & Penerimaan Raport ${cls.name} - Semester ${nextSem} ${formAcademicYear}`
                          );
                        }
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tahun Ajaran
                  </label>
                  <input
                    type="text"
                    value={formAcademicYear}
                    onChange={(e) => setFormAcademicYear(e.target.value)}
                    maxLength={LIMITS.ACADEMIC_YEAR_MAX}
                    placeholder="2026/2027"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Judul Daftar
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  maxLength={LIMITS.RAPORT_TITLE_MAX}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Pengambilan
                  </label>
                  <input
                    type="date"
                    value={formScheduledPickupDate}
                    onChange={(e) => setFormScheduledPickupDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jadwal Penerimaan Kembali
                  </label>
                  <input
                    type="date"
                    value={formScheduledReturnDate}
                    onChange={(e) => setFormScheduledReturnDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Wali Kelas
                  </label>
                  <input
                    type="text"
                    value={formHomeroomTeacherName}
                    onChange={(e) => setFormHomeroomTeacherName(e.target.value)}
                    maxLength={LIMITS.DISPLAY_NAME_MAX}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tempat Tanda Tangan
                  </label>
                  <input
                    type="text"
                    value={formSignaturePlace}
                    onChange={(e) => setFormSignaturePlace(e.target.value)}
                    maxLength={LIMITS.RAPORT_PLACE_MAX}
                    placeholder="Lumajang"
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Kepala Madrasah (untuk PDF/Cetak)
                  </label>
                  <input
                    type="text"
                    value={formHeadmasterName}
                    onChange={(e) => setFormHeadmasterName(e.target.value)}
                    maxLength={LIMITS.HEADMASTER_MAX}
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Umum (Opsional)
                  </label>
                  <input
                    type="text"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    maxLength={LIMITS.RAPORT_NOTES_MAX}
                    placeholder="Contoh: Raport diambil oleh orang tua/wali murid."
                    className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                  />
                </div>
              </div>

              {/* Student List Section inside Modal */}
              <div className="border border-[#DDD9CE] rounded-xl overflow-hidden bg-white">
                <div className="px-4 py-3 bg-[#F1F0EA] border-b border-[#DDD9CE] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Daftar Siswa ({formEntries.length}/{LIMITS.RAPORT_ENTRIES_MAX})
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Muat otomatis dari siswa kelas atau tambah baris manual jika diperlukan.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncStudentsToForm}
                      disabled={!formClassId}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#064E3B] bg-white text-[#064E3B] text-xs font-semibold hover:bg-[#E4EFE9] disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Muat / Sinkron Siswa Kelas</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddManualRow}
                      disabled={formEntries.length >= LIMITS.RAPORT_ENTRIES_MAX}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Baris Manual</span>
                    </button>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto divide-y divide-[#EAE6DC]">
                  {formEntries.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Belum ada siswa pada daftar ini. Klik &ldquo;Muat / Sinkron Siswa Kelas&rdquo; atau
                      &ldquo;Tambah Baris Manual&rdquo;.
                    </div>
                  ) : (
                    formEntries.map((entry, idx) => (
                      <div
                        key={`${entry.studentId}_${idx}`}
                        className="px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5 text-xs"
                      >
                        <span className="font-mono text-slate-400 w-6 text-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={entry.nisn}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormEntries((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, nisn: val } : item))
                            );
                          }}
                          placeholder="NISN"
                          maxLength={LIMITS.NISN_MAX}
                          className="w-28 px-2.5 py-1.5 rounded border border-[#D4CFC2] font-mono text-xs text-slate-800 shrink-0"
                        />
                        <input
                          type="text"
                          value={entry.studentName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormEntries((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, studentName: val } : item
                              )
                            );
                          }}
                          placeholder="Nama Lengkap Siswa"
                          maxLength={LIMITS.DISPLAY_NAME_MAX}
                          className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border border-[#D4CFC2] text-xs font-medium text-slate-900"
                        />
                        <span className="text-[11px] text-slate-500 shrink-0 hidden md:inline">
                          {entry.pickupStatus} · {entry.returnStatus}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setFormEntries((prev) => prev.filter((_, i) => i !== idx))
                          }
                          title="Hapus baris siswa"
                          className="p-1.5 rounded text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#DDD9CE] bg-[#F1F0EA] flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingForm || !formClassId || formEntries.length === 0}
                onClick={handleSaveForm}
                className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-[#04392B] disabled:opacity-50 cursor-pointer"
              >
                {savingForm ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Simpan Daftar Raport'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Record Pickup or Return for a Student */}
      {entryModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#062C21] text-[#FAF8F2] flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold">
                  {entryModal.mode === 'pickup'
                    ? 'Catat Pengambilan Raport'
                    : 'Catat Penerimaan Kembali Raport'}
                </h3>
                <p className="text-xs text-[#C6DDD4] mt-0.5">
                  {entryModal.entry.studentName} · NISN {entryModal.entry.nisn || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEntryModal(null)}
                className="p-1 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {entryModal.mode === 'pickup' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status Pengambilan
                    </label>
                    <select
                      value={entryPickupStatus}
                      onChange={(e) =>
                        setEntryPickupStatus(e.target.value as ReportCardPickupStatus)
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                    >
                      <option value="Sudah Diambil">Sudah Diambil</option>
                      <option value="Belum Diambil">Belum Diambil</option>
                    </select>
                  </div>

                  {entryPickupStatus === 'Sudah Diambil' && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tanggal Pengambilan
                        </label>
                        <input
                          type="date"
                          value={entryPickupDate}
                          onChange={(e) => setEntryPickupDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nama Pengambil (Orang Tua / Wali)
                        </label>
                        <input
                          type="text"
                          value={entryPickupPersonName}
                          onChange={(e) => setEntryPickupPersonName(e.target.value)}
                          maxLength={LIMITS.RAPORT_PERSON_MAX}
                          placeholder="Nama lengkap orang tua / wali..."
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Hubungan dengan Siswa
                        </label>
                        <select
                          value={entryPickupRelation}
                          onChange={(e) =>
                            setEntryPickupRelation(e.target.value as ReportCardPickupRelation)
                          }
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                        >
                          {RELATIONS.map((r) => (
                            <option key={r.value || 'empty'} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status Penerimaan / Pengembalian
                    </label>
                    <select
                      value={entryReturnStatus}
                      onChange={(e) =>
                        setEntryReturnStatus(e.target.value as ReportCardReturnStatus)
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                    >
                      <option value="Sudah Diterima">Sudah Diterima</option>
                      <option value="Belum Dikembalikan">Belum Dikembalikan</option>
                    </select>
                  </div>

                  {entryReturnStatus === 'Sudah Diterima' && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tanggal Penerimaan Kembali
                        </label>
                        <input
                          type="date"
                          value={entryReturnDate}
                          onChange={(e) => setEntryReturnDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nama Penerima (Wali Kelas / Petugas)
                        </label>
                        <input
                          type="text"
                          value={entryReturnReceiverName}
                          onChange={(e) => setEntryReturnReceiverName(e.target.value)}
                          maxLength={LIMITS.RAPORT_PERSON_MAX}
                          placeholder="Nama Wali Kelas / Penerima..."
                          className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan / Keterangan (Opsional)
                </label>
                <input
                  type="text"
                  value={entryNotes}
                  onChange={(e) => setEntryNotes(e.target.value)}
                  maxLength={LIMITS.RAPORT_ENTRY_NOTES_MAX}
                  placeholder="Contoh: Sudah ditandatangani wali murid"
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#DDD9CE] bg-[#F1F0EA] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEntryModal(null)}
                className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingEntryModal}
                onClick={handleSaveEntryModal}
                className="px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-[#04392B] disabled:opacity-50 cursor-pointer"
              >
                {savingEntryModal ? 'Menyimpan...' : 'Simpan Status'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Print Preview (A4 Landscape) */}
      {previewRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="no-print px-5 py-3.5 bg-[#062C21] text-[#FAF8F2] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="font-display text-base font-bold">
                  Pratinjau Cetak Daftar Pengambilan & Penerimaan Raport
                </h3>
                <p className="text-xs text-[#C6DDD4]">
                  Siap dicetak A4 Landscape lengkap dengan kolom tanda tangan orang tua dan wali kelas.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBrowserPrint}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D4A74A] text-[#062C21] text-xs font-semibold hover:bg-[#DFB763] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Sekarang</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadReportCardHandoverPdf(previewRecord, madrasahIdentity)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F533F] text-white text-xs font-semibold hover:bg-[#146B52] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRecord(null)}
                  className="p-1.5 rounded-lg text-[#C6DDD4] hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto flex-1 bg-slate-100">
              <div
                className={`print-raport-sheet print-raport-onepage ${
                  previewRecord.entries.length > 22 ? 'print-raport-dense' : ''
                } bg-white p-6 mx-auto shadow-sm border border-slate-200 max-w-[1060px] text-slate-900`}
              >
                <div className="text-center border-b-2 border-[#064E3B] pb-2.5 mb-3">
                  <h4 className="font-display text-base font-bold uppercase tracking-wide">
                    {previewRecord.title}
                  </h4>
                  <p className="text-sm font-bold uppercase text-slate-800">
                    {madrasahIdentity?.namaMadrasah || 'LENTERA MADRASAH'}
                  </p>
                  {(madrasahIdentity?.namaYayasan || madrasahIdentity?.alamat) && (
                    <p className="text-xs text-slate-600 mt-0.5">
                      {[madrasahIdentity.namaYayasan, madrasahIdentity.alamat]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs mb-4">
                  <div className="space-y-1">
                    <p>
                      <span className="font-semibold">Kelas / Rombel:</span>{' '}
                      {previewRecord.className}
                    </p>
                    <p>
                      <span className="font-semibold">Semester / TA:</span> {previewRecord.semester}{' '}
                      · {previewRecord.academicYear}
                    </p>
                    <p>
                      <span className="font-semibold">Wali Kelas:</span>{' '}
                      {previewRecord.homeroomTeacherName}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p>
                      <span className="font-semibold">Jadwal Pengambilan:</span>{' '}
                      {formatReceiptIndoDate(previewRecord.scheduledPickupDate)}
                    </p>
                    <p>
                      <span className="font-semibold">Jadwal Penerimaan:</span>{' '}
                      {previewRecord.scheduledReturnDate
                        ? formatReceiptIndoDate(previewRecord.scheduledReturnDate)
                        : '........................'}
                    </p>
                    {previewRecord.pickedUpCount > 0 || previewRecord.returnedCount > 0 ? (
                      <p className="font-mono tabular-nums">
                        <span className="font-sans font-semibold">Rekap:</span>{' '}
                        {previewRecord.pickedUpCount}/{previewRecord.entryCount} Diambil ·{' '}
                        {previewRecord.returnedCount}/{previewRecord.entryCount} Diterima
                      </p>
                    ) : (
                      <p>
                        <span className="font-semibold">Jumlah Siswa:</span>{' '}
                        {previewRecord.entryCount} Siswa
                      </p>
                    )}
                  </div>
                </div>

                <table className="w-full border-collapse border border-slate-500 text-[11px]">
                  <thead>
                    <tr className="bg-[#E4EFE9] text-slate-900">
                      <th rowSpan={2} className="border border-slate-500 px-2 py-1.5 w-8 text-center">
                        No
                      </th>
                      <th rowSpan={2} className="border border-slate-500 px-2 py-1.5 w-24 text-center">
                        NISN
                      </th>
                      <th rowSpan={2} className="border border-slate-500 px-2 py-1.5 text-left">
                        Nama Peserta Didik
                      </th>
                      <th colSpan={3} className="border border-slate-500 px-2 py-1 text-center bg-[#DCECE5]">
                        PENGAMBILAN RAPORT (ORTU / WALI)
                      </th>
                      <th colSpan={3} className="border border-slate-500 px-2 py-1 text-center bg-[#E8F0F8]">
                        PENERIMAAN / PENGEMBALIAN RAPORT
                      </th>
                      <th rowSpan={2} className="border border-slate-500 px-2 py-1.5 w-20 text-center">
                        Ket
                      </th>
                    </tr>
                    <tr className="bg-slate-50 text-slate-800">
                      <th className="border border-slate-500 px-2 py-1 text-center w-20">Tgl Ambil</th>
                      <th className="border border-slate-500 px-2 py-1 text-left">Nama Pengambil</th>
                      <th className="border border-slate-500 px-2 py-1 text-center w-24">TTD Ambil</th>
                      <th className="border border-slate-500 px-2 py-1 text-center w-20">Tgl Terima</th>
                      <th className="border border-slate-500 px-2 py-1 text-left">Nama Penerima</th>
                      <th className="border border-slate-500 px-2 py-1 text-center w-24">TTD Terima</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRecord.entries.map((entry, idx) => (
                      <tr key={entry.studentId} className={idx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                        <td className="border border-slate-400 px-2 py-1.5 text-center font-mono tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 text-center font-mono tabular-nums">
                          {entry.nisn || '-'}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 font-semibold">
                          {entry.studentName}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 text-center font-mono tabular-nums">
                          {entry.pickupStatus === 'Sudah Diambil' ? entry.pickupDate || '' : ''}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5">
                          {entry.pickupStatus === 'Sudah Diambil'
                            ? [
                                entry.pickupPersonName || '',
                                entry.pickupRelation ? `(${entry.pickupRelation})` : '',
                              ]
                                .filter(Boolean)
                                .join(' ')
                            : ''}
                        </td>
                        <td
                          className={`border border-slate-400 px-2 py-1.5 text-slate-400 font-mono text-[10px] ${
                            idx % 2 === 0 ? 'text-left' : 'text-right pr-4'
                          }`}
                        >
                          {idx + 1}. ......
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 text-center font-mono tabular-nums">
                          {entry.returnStatus === 'Sudah Diterima' ? entry.returnDate || '' : ''}
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5">
                          {entry.returnStatus === 'Sudah Diterima'
                            ? entry.returnReceiverName || previewRecord.homeroomTeacherName || ''
                            : ''}
                        </td>
                        <td
                          className={`border border-slate-400 px-2 py-1.5 text-slate-400 font-mono text-[10px] ${
                            idx % 2 === 0 ? 'text-left' : 'text-right pr-4'
                          }`}
                        >
                          {idx + 1}. ......
                        </td>
                        <td className="border border-slate-400 px-2 py-1.5 text-center">
                          {entry.notes ||
                            (entry.pickupStatus === 'Sudah Diambil' &&
                            entry.returnStatus === 'Sudah Diterima'
                              ? 'Selesai'
                              : entry.pickupStatus === 'Sudah Diambil'
                              ? 'Diambil'
                              : '')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {previewRecord.notes && (
                  <p className="text-[11px] italic text-slate-600 mt-3">
                    Catatan: {previewRecord.notes}
                  </p>
                )}

                <div className="print-raport-sig grid grid-cols-2 gap-8 mt-5 text-xs">
                  <div className="pl-8">
                    <p>Mengetahui,</p>
                    <p>Kepala Madrasah,</p>
                    <div className="print-raport-sig-gap h-12" />
                    <p className="font-bold">
                      {previewRecord.headmasterName ||
                        madrasahIdentity?.namaKepalaMadrasah ||
                        'Kepala Madrasah'}
                    </p>
                  </div>
                  <div className="pl-24">
                    <p>
                      {resolveProofSignaturePlace(previewRecord.signaturePlace, madrasahIdentity)},{' '}
                      {formatReceiptIndoDate(previewRecord.scheduledPickupDate)}
                    </p>
                    <p>Wali Kelas {previewRecord.className},</p>
                    <div className="print-raport-sig-gap h-12" />
                    <p className="font-bold">{previewRecord.homeroomTeacherName}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
