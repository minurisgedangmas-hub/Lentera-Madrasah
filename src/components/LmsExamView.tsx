import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flag,
  Image as ImageIcon,
  Maximize2,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Shuffle,
  Square,
  Timer,
  Trash2,
  Upload,
  User,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  createLmsExam,
  deleteLmsExam,
  deleteLmsSubmission,
  submitLmsExam,
  syncExamSubmissionsToGrades,
  updateLmsExam,
} from '../services/schoolService';
import {
  LmsAnswerValue,
  LmsExamRecord,
  LmsExamSubmissionRecord,
  LmsMatchingPair,
  LmsQuestion,
  LmsQuestionType,
  SchoolClass,
  StudentRecord,
} from '../types/school';
import {
  calculateExamItemAnalysis,
  downloadLmsQuestionTemplate,
  exportLmsExamResultsToExcel,
  getShuffledMatchingOptions,
  gradeLmsQuestion,
  isLmsQuestionAnswered,
  LMS_QUESTION_TYPE_LABELS,
  LMS_QUESTION_TYPE_SHORT,
  LmsItemAnalysis,
  LmsQuestionUploadResult,
  MAX_LMS_QUESTIONS,
  normalizeLmsQuestion,
  parseLmsQuestionsFile,
} from '../utils/lmsQuestionExcel';
import {
  LMS_ILLUSTRATED_TEMPLATE_PACKS,
  LMS_PRESET_IMAGES,
  LmsIllustratedTemplatePack,
} from '../utils/lmsQuestionMedia';
import { LmsQuestionImage } from './LmsQuestionImage';

type DraftQuestion = {
  id: string;
  questionType: LmsQuestionType;
  questionText: string;
  imageUrl?: string;
  options: string[];
  correctAnswer: number;
  correctAnswers: number[];
  matchingPairs: LmsMatchingPair[];
  acceptedAnswersText: string;
  points: number;
};

type ViewScreen = 'list' | 'create' | 'briefing' | 'exam_room' | 'exam_result' | 'results';

function createEmptyDraftQuestion(
  questionType: LmsQuestionType = 'pg',
  indexHint = 1
): DraftQuestion {
  const id = `q_${Date.now()}_${indexHint}`;
  if (questionType === 'pg_kompleks') {
    return {
      id,
      questionType: 'pg_kompleks',
      questionText: '',
      imageUrl: '',
      options: ['', '', '', ''],
      correctAnswer: 0,
      correctAnswers: [0, 1],
      matchingPairs: [
        { left: '', right: '' },
        { left: '', right: '' },
      ],
      acceptedAnswersText: '',
      points: 10,
    };
  }
  if (questionType === 'menjodohkan') {
    return {
      id,
      questionType: 'menjodohkan',
      questionText: 'Pasangkan pernyataan di sebelah kiri dengan pasangan yang tepat di sebelah kanan.',
      imageUrl: '',
      options: ['', '', '', ''],
      correctAnswer: 0,
      correctAnswers: [0],
      matchingPairs: [
        { left: '', right: '' },
        { left: '', right: '' },
        { left: '', right: '' },
      ],
      acceptedAnswersText: '',
      points: 15,
    };
  }
  if (questionType === 'salah_benar') {
    return {
      id,
      questionType: 'salah_benar',
      questionText: '',
      imageUrl: '',
      options: ['Benar', 'Salah'],
      correctAnswer: 0,
      correctAnswers: [0],
      matchingPairs: [
        { left: '', right: '' },
        { left: '', right: '' },
      ],
      acceptedAnswersText: '',
      points: 10,
    };
  }
  if (questionType === 'isian_singkat') {
    return {
      id,
      questionType: 'isian_singkat',
      questionText: '',
      imageUrl: '',
      options: ['', '', '', ''],
      correctAnswer: 0,
      correctAnswers: [0],
      matchingPairs: [
        { left: '', right: '' },
        { left: '', right: '' },
      ],
      acceptedAnswersText: '',
      points: 10,
    };
  }
  return {
    id,
    questionType: 'pg',
    questionText: '',
    imageUrl: '',
    options: ['', '', '', ''],
    correctAnswer: 0,
    correctAnswers: [0],
    matchingPairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    acceptedAnswersText: '',
    points: 10,
  };
}

function lmsQuestionToDraft(q: LmsQuestion): DraftQuestion {
  const nq = normalizeLmsQuestion(q);
  return {
    id: nq.id,
    questionType: nq.questionType,
    questionText: nq.questionText,
    imageUrl: nq.imageUrl || '',
    options:
      nq.questionType === 'pg' || nq.questionType === 'pg_kompleks'
        ? nq.options.length >= 2
          ? [...nq.options]
          : ['', '', '', '']
        : nq.questionType === 'salah_benar'
        ? ['Benar', 'Salah']
        : ['', '', '', ''],
    correctAnswer: nq.correctAnswer,
    correctAnswers: nq.correctAnswers.length > 0 ? [...nq.correctAnswers] : [0],
    matchingPairs:
      nq.matchingPairs.length >= 2
        ? nq.matchingPairs.map((p) => ({ left: p.left, right: p.right }))
        : [
            { left: '', right: '' },
            { left: '', right: '' },
          ],
    acceptedAnswersText: nq.acceptedAnswers.join(' | '),
    points: nq.points,
  };
}

function summarizeExamQuestionTypes(questions: LmsQuestion[]): string {
  const counts = new Map<LmsQuestionType, number>();
  for (const q of questions) {
    const t = q.questionType || 'pg';
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([t, c]) => `${LMS_QUESTION_TYPE_SHORT[t]} (${c})`)
    .join(', ');
}

// Deterministic permutation helper for randomizeQuestions & randomizeOptions
function deterministicShuffleArray<T>(items: T[], seedStr: string): T[] {
  if (items.length <= 1) return [...items];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function LmsExamView({
  exams = [],
  submissions = [],
  classes = [],
  students = [],
  isScopedTeacherAccount = false,
  classTeacherUidsMap = {},
}: {
  exams: LmsExamRecord[];
  submissions: LmsExamSubmissionRecord[];
  classes: SchoolClass[];
  students: StudentRecord[];
  isScopedTeacherAccount?: boolean;
  classTeacherUidsMap?: Record<string, string[]>;
}) {
  const { firebaseUser, profile, effectiveRole } = useAuth();
  const isTeacherMode = effectiveRole === 'admin' || effectiveRole === 'guru';
  const isStudentMode = effectiveRole === 'siswa';

  const [screen, setScreen] = useState<ViewScreen>('list');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Teacher filters & confirmations
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(null);
  const [confirmResetSubId, setConfirmResetSubId] = useState<string | null>(null);
  const [resultsExam, setResultsExam] = useState<LmsExamRecord | null>(null);

  // Student filters
  const [studentFilter, setStudentFilter] = useState<'all' | 'todo' | 'done'>('all');

  // Exam Builder State (Teacher)
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState("Al-Qur'an Hadis");
  const [classId, setClassId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [passingScore, setPassingScore] = useState(75);
  const [isPublished, setIsPublished] = useState(true);
  const [randomizeQuestions, setRandomizeQuestions] = useState(false);
  const [randomizeOptions, setRandomizeOptions] = useState(false);
  const [questions, setQuestions] = useState<DraftQuestion[]>([
    createEmptyDraftQuestion('pg', 1),
  ]);

  // Question Upload & Illustration Gallery State (Teacher)
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);
  const [uploadParsing, setUploadParsing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<LmsQuestionUploadResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [galleryTargetQuestionIdx, setGalleryTargetQuestionIdx] = useState<number | null>(null);
  const [copiedPresetId, setCopiedPresetId] = useState<string | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  // Student Exam Flow State
  const [activeExam, setActiveExam] = useState<LmsExamRecord | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<LmsQuestion[]>([]);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, LmsAnswerValue>>({});
  const [flaggedQuestionIds, setFlaggedQuestionIds] = useState<Set<string>>(new Set());
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(0);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [reviewSubmission, setReviewSubmission] = useState<LmsExamSubmissionRecord | null>(null);
  const autoSubmittedRef = useRef(false);

  // Anti-Cheat Proctoring State (Student side)
  const [tabSwitches, setTabSwitches] = useState(0);
  const [tabWarningOpen, setTabWarningOpen] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  // Reset state on role switch
  useEffect(() => {
    setScreen('list');
    setActiveExam(null);
    setResultsExam(null);
    setReviewSubmission(null);
    setEditingExamId(null);
    setConfirmDeleteExamId(null);
    setConfirmResetSubId(null);
    setConfirmSubmitOpen(false);
    setUploadPanelOpen(false);
    setTemplateModalOpen(false);
    setGalleryTargetQuestionIdx(null);
    setUploadResult(null);
    setUploadError(null);
    setFeedback(null);
    setErrorFeedback(null);
    setFlaggedQuestionIds(new Set());
    setTabSwitches(0);
    setTabWarningOpen(false);
  }, [effectiveRole]);

  const linkedStudent = useMemo(() => {
    if (!firebaseUser) return null;
    const matched = students.find(
      (s) =>
        s.studentUid === firebaseUser.uid ||
        (profile?.linkedStudentIds || []).includes(s.id)
    );
    if (matched) return matched;
    if (profile?.role === 'admin' && isStudentMode) {
      return students[0] || null;
    }
    return null;
  }, [firebaseUser, students, profile, isStudentMode]);

  const studentExams = useMemo(() => {
    const published = exams.filter((e) => e.isPublished);
    if (!linkedStudent?.classId) return published;
    return published.filter((e) => !e.classId || e.classId === linkedStudent.classId);
  }, [exams, linkedStudent]);

  const studentSubmissionByExamId = useMemo(() => {
    const map = new Map<string, LmsExamSubmissionRecord>();
    for (const sub of submissions) {
      if (linkedStudent && sub.studentId === linkedStudent.id) {
        map.set(sub.examId, sub);
      } else if (firebaseUser && sub.studentUid === firebaseUser.uid && !linkedStudent) {
        map.set(sub.examId, sub);
      }
    }
    return map;
  }, [submissions, linkedStudent, firebaseUser]);

  const filteredTeacherExams = useMemo(() => {
    return exams.filter((e) => {
      if (teacherStatusFilter === 'published') return e.isPublished;
      if (teacherStatusFilter === 'draft') return !e.isPublished;
      return true;
    });
  }, [exams, teacherStatusFilter]);

  const filteredStudentExams = useMemo(() => {
    return studentExams.filter((exam) => {
      const done = studentSubmissionByExamId.has(exam.id);
      if (studentFilter === 'todo') return !done;
      if (studentFilter === 'done') return done;
      return true;
    });
  }, [studentExams, studentSubmissionByExamId, studentFilter]);

  const studentStats = useMemo(() => {
    const total = studentExams.length;
    const completedSubs = studentExams
      .map((e) => studentSubmissionByExamId.get(e.id))
      .filter((s): s is LmsExamSubmissionRecord => Boolean(s));
    const avg =
      completedSubs.length > 0
        ? Math.round(
            completedSubs.reduce((sum, s) => sum + s.score, 0) / completedSubs.length
          )
        : 0;
    return { total, done: completedSubs.length, avg };
  }, [studentExams, studentSubmissionByExamId]);

  const totalDraftPoints = useMemo(
    () => questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0),
    [questions]
  );

  // Countdown timer during exam_room
  useEffect(() => {
    if (screen !== 'exam_room') return;
    if (timeLeftSeconds <= 0) return;

    const timer = window.setInterval(() => {
      setTimeLeftSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [screen, timeLeftSeconds]);

  // Auto-submit on timeout
  useEffect(() => {
    if (
      screen === 'exam_room' &&
      timeLeftSeconds === 0 &&
      activeExam &&
      !autoSubmittedRef.current &&
      !submitting
    ) {
      autoSubmittedRef.current = true;
      void executeSubmitExam(true, 'Waktu ujian telah berakhir');
    }
  }, [screen, timeLeftSeconds, activeExam, submitting]);

  // Anti-Cheat: Tab switch and blur listener
  useEffect(() => {
    if (screen !== 'exam_room' || !activeExam) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setTabSwitches((prev) => {
          const next = prev + 1;
          if (next >= 3) {
            // Reached limit, auto submit
            if (!autoSubmittedRef.current) {
              autoSubmittedRef.current = true;
              void executeSubmitExam(false, 'Pelanggaran batas pindah tab (3 kali)');
            }
          } else {
            setTabWarningOpen(true);
          }
          return next;
        });
      }
    };

    const handleWindowBlur = () => {
      // Blur can fire on dropdowns or iframes, so we pair with visibilityState or subtle warning
      if (document.visibilityState === 'hidden') {
        handleVisibilityChange();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [screen, activeExam]);

  const executeSubmitExam = async (isTimeout: boolean, violationReason?: string) => {
    if (!activeExam || !linkedStudent || !firebaseUser) return;
    setSubmitting(true);
    setFeedback(null);
    setErrorFeedback(null);

    try {
      const score = await submitLmsExam({
        exam: activeExam,
        student: linkedStudent,
        studentUid: firebaseUser.uid,
        answers,
        tabSwitches,
      });

      const syntheticSub: LmsExamSubmissionRecord = {
        id: `sub_${activeExam.id}_${linkedStudent.id}`,
        examId: activeExam.id,
        examTitle: activeExam.title,
        examCreatedBy: activeExam.createdBy,
        studentId: linkedStudent.id,
        studentName: linkedStudent.fullName,
        studentUid: firebaseUser.uid,
        answers: { ...answers },
        score: score ?? 0,
        maxScore: 100,
        status: 'Selesai',
        tabSwitches,
        createdAt: activeExam.createdAt,
        updatedAt: activeExam.updatedAt,
      };

      setReviewSubmission(syntheticSub);
      setConfirmSubmitOpen(false);
      setTabWarningOpen(false);
      setScreen('exam_result');

      if (violationReason) {
        setFeedback(
          `${violationReason}. Jawaban Anda telah otomatis dikumpulkan dengan nilai ${score ?? 0}.`
        );
      } else if (isTimeout) {
        setFeedback(`Waktu ujian habis! Jawaban Anda otomatis dikumpulkan dengan nilai ${score ?? 0}.`);
      } else {
        setFeedback(`Jawaban ujian berhasil dikumpulkan! Nilai akhir Anda: ${score ?? 0}.`);
      }
    } catch (err) {
      autoSubmittedRef.current = false;
      setErrorFeedback(
        err instanceof Error ? err.message : 'Gagal mengumpulkan jawaban ujian.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Teacher Actions
  const openCreateForm = () => {
    setEditingExamId(null);
    setTitle('');
    setSubject("Al-Qur'an Hadis");
    setClassId(isScopedTeacherAccount ? classes[0]?.id || '' : '');
    setDurationMinutes(45);
    setPassingScore(75);
    setIsPublished(true);
    setRandomizeQuestions(false);
    setRandomizeOptions(false);
    setQuestions([createEmptyDraftQuestion('pg', 1)]);
    setUploadPanelOpen(false);
    setUploadResult(null);
    setUploadError(null);
    setFeedback(null);
    setErrorFeedback(null);
    setScreen('create');
  };

  const openEditForm = (exam: LmsExamRecord) => {
    setEditingExamId(exam.id);
    setTitle(exam.title);
    setSubject(exam.subject);
    setClassId(exam.classId || (isScopedTeacherAccount ? classes[0]?.id || '' : ''));
    setDurationMinutes(exam.durationMinutes);
    setPassingScore(exam.passingScore);
    setIsPublished(exam.isPublished);
    setRandomizeQuestions(!!exam.randomizeQuestions);
    setRandomizeOptions(!!exam.randomizeOptions);
    setQuestions(
      exam.questions.length > 0
        ? exam.questions.map((q) => lmsQuestionToDraft(q))
        : [createEmptyDraftQuestion('pg', 1)]
    );
    setUploadPanelOpen(false);
    setUploadResult(null);
    setUploadError(null);
    setFeedback(null);
    setErrorFeedback(null);
    setScreen('create');
  };

  const handleAddQuestion = (qType: LmsQuestionType = 'pg') => {
    if (questions.length >= MAX_LMS_QUESTIONS) {
      setErrorFeedback(`Maksimal ${MAX_LMS_QUESTIONS} soal per ujian.`);
      return;
    }
    setQuestions((prev) => [...prev, createEmptyDraftQuestion(qType, prev.length + 1)]);
  };

  const handleRemoveQuestion = (index: number) => {
    if (questions.length <= 1) return;
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleChangeQuestionType = (qIdx: number, nextType: LmsQuestionType) => {
    setQuestions((prev) =>
      prev.map((item, idx) => {
        if (idx !== qIdx) return item;
        const fresh = createEmptyDraftQuestion(nextType, qIdx + 1);
        return {
          ...fresh,
          id: item.id,
          questionText: item.questionText,
          imageUrl: item.imageUrl,
          points: item.points,
        };
      })
    );
  };

  const handleUploadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploadParsing(true);
    setUploadResult(null);

    try {
      const parsed = await parseLmsQuestionsFile(file);
      setUploadResult(parsed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal membaca file soal.');
    } finally {
      setUploadParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadExcelTemplate = async () => {
    setDownloadingTemplate(true);
    setErrorFeedback(null);
    setUploadError(null);
    try {
      await downloadLmsQuestionTemplate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyiapkan template Excel bergambar.';
      setErrorFeedback(msg);
      setUploadError(msg);
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const applyUploadedQuestions = (mode: 'append' | 'replace') => {
    if (!uploadResult || uploadResult.validQuestions.length === 0) return;

    const importedDrafts: DraftQuestion[] = uploadResult.validQuestions.map((q, idx) =>
      lmsQuestionToDraft({
        ...q,
        id: `q_up_${Date.now()}_${idx + 1}`,
      })
    );

    if (mode === 'replace') {
      setQuestions(importedDrafts.slice(0, MAX_LMS_QUESTIONS));
      setFeedback(`Berhasil memuat ${importedDrafts.length} soal dari file ${uploadResult.fileName}.`);
    } else {
      const isInitialBlankOnly =
        questions.length === 1 &&
        !questions[0].questionText.trim() &&
        !questions[0].imageUrl?.trim() &&
        questions[0].options.every((o) => !o.trim());

      const base = isInitialBlankOnly ? [] : questions;
      const combined = [...base, ...importedDrafts].slice(0, MAX_LMS_QUESTIONS);
      const addedCount = combined.length - base.length;
      setQuestions(combined);
      setFeedback(`Berhasil menambahkan ${addedCount} soal baru.`);
    }
    setUploadPanelOpen(false);
    setUploadResult(null);
    setUploadError(null);
  };

  const applyIllustratedTemplatePack = (
    pack: LmsIllustratedTemplatePack,
    mode: 'append' | 'replace'
  ) => {
    const packDrafts: DraftQuestion[] = pack.questions.map((q, idx) =>
      lmsQuestionToDraft({
        ...q,
        id: `q_tpl_${Date.now()}_${idx + 1}`,
      })
    );

    if (mode === 'replace') {
      setQuestions(packDrafts.slice(0, MAX_LMS_QUESTIONS));
      if (!title.trim()) {
        setTitle(`Latihan ${pack.subject} Bergambar`);
      }
      setFeedback(`Berhasil memuat ${packDrafts.length} soal bergambar dari "${pack.title}".`);
    } else {
      const existingNonEmpty =
        questions.length === 1 &&
        !questions[0].questionText.trim() &&
        !questions[0].imageUrl?.trim() &&
        questions[0].options.every((o) => !o.trim())
          ? []
          : questions;
      const merged = [...existingNonEmpty, ...packDrafts].slice(0, MAX_LMS_QUESTIONS);
      setQuestions(merged);
      setFeedback(`Berhasil menambahkan ${packDrafts.length} soal bergambar dari "${pack.title}".`);
    }
    setTemplateModalOpen(false);
  };

  const handleSelectGalleryImage = (presetId: string) => {
    if (galleryTargetQuestionIdx === null) return;
    setQuestions((prev) =>
      prev.map((item, idx) =>
        idx === galleryTargetQuestionIdx ? { ...item, imageUrl: presetId } : item
      )
    );
    setGalleryTargetQuestionIdx(null);
  };

  const handleCopyPresetCode = async (presetId: string) => {
    try {
      await navigator.clipboard.writeText(presetId);
      setCopiedPresetId(presetId);
      window.setTimeout(() => {
        setCopiedPresetId((cur) => (cur === presetId ? null : cur));
      }, 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setFeedback(null);
    setErrorFeedback(null);

    const formattedQuestions: LmsQuestion[] = [];

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const qNum = i + 1;
      const cleanText = q.questionText.trim();
      const cleanImage = q.imageUrl ? q.imageUrl.trim() : undefined;
      const points = Math.max(1, Math.min(100, Math.round(Number(q.points) || 10)));

      if (!cleanText) {
        setErrorFeedback(`Pertanyaan nomor ${qNum} belum diisi.`);
        return;
      }

      if (q.questionType === 'pg') {
        const cleanOpts = q.options.map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) {
          setErrorFeedback(`Soal nomor ${qNum} (Pilihan Ganda) minimal memiliki 2 opsi jawaban.`);
          return;
        }
        formattedQuestions.push({
          id: q.id,
          questionType: 'pg',
          questionText: cleanText,
          imageUrl: cleanImage,
          options: cleanOpts,
          correctAnswer: Math.max(0, Math.min(cleanOpts.length - 1, q.correctAnswer || 0)),
          points,
        });
      } else if (q.questionType === 'pg_kompleks') {
        const cleanOpts = q.options.map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) {
          setErrorFeedback(`Soal nomor ${qNum} (PG Kompleks) minimal memiliki 2 opsi jawaban.`);
          return;
        }
        const validKeys = Array.from(
          new Set(q.correctAnswers.filter((n) => n >= 0 && n < cleanOpts.length))
        ).sort((a, b) => a - b);
        if (validKeys.length === 0) {
          setErrorFeedback(`Soal nomor ${qNum} (PG Kompleks) wajib memilih minimal satu kunci jawaban.`);
          return;
        }
        formattedQuestions.push({
          id: q.id,
          questionType: 'pg_kompleks',
          questionText: cleanText,
          imageUrl: cleanImage,
          options: cleanOpts,
          correctAnswer: validKeys[0],
          correctAnswers: validKeys,
          points,
        });
      } else if (q.questionType === 'menjodohkan') {
        const cleanPairs = q.matchingPairs.map((p) => ({
          left: p.left.trim(),
          right: p.right.trim(),
        })).filter((p) => p.left && p.right);
        if (cleanPairs.length < 2) {
          setErrorFeedback(
            `Soal nomor ${qNum} (Menjodohkan) minimal memiliki 2 pasangan pernyataan dan jawaban yang terisi.`
          );
          return;
        }
        formattedQuestions.push({
          id: q.id,
          questionType: 'menjodohkan',
          questionText: cleanText,
          imageUrl: cleanImage,
          options: [],
          correctAnswer: 0,
          matchingPairs: cleanPairs,
          points,
        });
      } else if (q.questionType === 'salah_benar') {
        formattedQuestions.push({
          id: q.id,
          questionType: 'salah_benar',
          questionText: cleanText,
          imageUrl: cleanImage,
          options: ['Benar', 'Salah'],
          correctAnswer: q.correctAnswer === 1 ? 1 : 0,
          points,
        });
      } else if (q.questionType === 'isian_singkat') {
        const accepted = Array.from(
          new Set(
            q.acceptedAnswersText
              .split(/[|;]/)
              .map((s) => s.trim())
              .filter(Boolean)
          )
        );
        if (accepted.length === 0) {
          setErrorFeedback(
            `Soal nomor ${qNum} (Isian Singkat) wajib mengisi minimal satu kunci jawaban yang diterima.`
          );
          return;
        }
        formattedQuestions.push({
          id: q.id,
          questionType: 'isian_singkat',
          questionText: cleanText,
          imageUrl: cleanImage,
          options: [],
          correctAnswer: 0,
          acceptedAnswers: accepted,
          points,
        });
      }
    }

    const targetClass = classes.find((c) => c.id === classId);
    if (isScopedTeacherAccount && !targetClass) {
      setErrorFeedback(
        classes.length === 0
          ? 'Akun Anda belum ditetapkan ke kelas manapun. Hubungi Administrator Madrasah terlebih dahulu.'
          : 'Pilih salah satu kelas yang Anda ampu sebagai target ujian.'
      );
      return;
    }
    const resolvedClassName = targetClass ? `Kelas ${targetClass.name}` : 'Semua Kelas MI';
    const targetTeacherUids = targetClass
      ? classTeacherUidsMap[targetClass.id] ||
        (targetClass.homeroomTeacherUid && targetClass.homeroomTeacherUid !== 'unassigned'
          ? [targetClass.homeroomTeacherUid]
          : undefined)
      : undefined;

    setSubmitting(true);
    try {
      if (editingExamId) {
        await updateLmsExam(editingExamId, {
          title,
          subject,
          classId,
          className: resolvedClassName,
          durationMinutes: Number(durationMinutes),
          passingScore: Number(passingScore),
          questions: formattedQuestions,
          randomizeQuestions,
          randomizeOptions,
          isPublished,
          actorUid: firebaseUser.uid,
          teacherUids: targetTeacherUids,
        });
        setFeedback(`Ujian "${title}" berhasil diperbarui.`);
      } else {
        await createLmsExam({
          title,
          subject,
          classId,
          className: resolvedClassName,
          durationMinutes: Number(durationMinutes),
          startTime: '',
          endTime: '',
          passingScore: Number(passingScore),
          questions: formattedQuestions,
          randomizeQuestions,
          randomizeOptions,
          isPublished,
          teacherUids: targetTeacherUids,
          actorUid: firebaseUser.uid,
          actorName: profile?.displayName || 'Guru Madrasah',
        });
        setFeedback(`Ujian baru "${title}" berhasil dibuat dan disimpan.`);
      }
      setScreen('list');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menyimpan ujian LMS.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePublish = async (exam: LmsExamRecord) => {
    try {
      await updateLmsExam(exam.id, { isPublished: !exam.isPublished });
      setFeedback(
        exam.isPublished
          ? `Ujian "${exam.title}" dialihkan ke draf (tidak tampil untuk siswa).`
          : `Ujian "${exam.title}" berhasil dipublikasikan!`
      );
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal mengubah status publikasi.');
    }
  };

  const handleDeleteExam = async (examId: string) => {
    try {
      await deleteLmsExam(examId);
      setConfirmDeleteExamId(null);
      setFeedback('Ujian LMS berhasil dihapus.');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menghapus ujian.');
    }
  };

  const handleResetSubmission = async (submissionId: string) => {
    try {
      await deleteLmsSubmission(submissionId);
      setConfirmResetSubId(null);
      setFeedback('Data ujian siswa telah direset. Siswa kini dapat mengerjakan ulang.');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal mereset nilai siswa.');
    }
  };

  const handleOpenBriefing = (exam: LmsExamRecord) => {
    setActiveExam(exam);
    setAnswers({});
    setCurrentQuestionIdx(0);
    setFlaggedQuestionIds(new Set());
    setTabSwitches(0);
    setTabWarningOpen(false);
    autoSubmittedRef.current = false;
    setTimeLeftSeconds(exam.durationMinutes * 60);
    setScreen('briefing');
  };

  const handleBeginExam = () => {
    if (!activeExam) return;

    // Optional fullscreen entry
    try {
      if (document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {}

    // Prepare questions with randomization if enabled
    let preparedQuestions = [...activeExam.questions];
    if (activeExam.randomizeQuestions) {
      preparedQuestions = deterministicShuffleArray(
        activeExam.questions,
        `${activeExam.id}_${linkedStudent?.id || 'std'}`
      );
    }

    setActiveQuestions(preparedQuestions);
    setAnswers({});
    setCurrentQuestionIdx(0);
    setFlaggedQuestionIds(new Set());
    setTabSwitches(0);
    setTabWarningOpen(false);
    autoSubmittedRef.current = false;
    setTimeLeftSeconds(activeExam.durationMinutes * 60);
    setScreen('exam_room');
  };

  const handleToggleFlagQuestion = (qId: string) => {
    setFlaggedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(qId)) next.delete(qId);
      else next.add(qId);
      return next;
    });
  };

  const handleOpenReview = (exam: LmsExamRecord, sub: LmsExamSubmissionRecord) => {
    setActiveExam(exam);
    setActiveQuestions(exam.questions);
    setReviewSubmission(sub);
    setScreen('exam_result');
  };

  return (
    <div className="space-y-6">
      {/* Toast Feedbacks */}
      {feedback && (
        <div className="p-4 rounded-xl border border-[#9BC4B0] bg-[#E4EFE9] text-[#064E3B] flex items-center justify-between gap-3 text-sm font-medium">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-[#064E3B] shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[#064E3B] hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorFeedback && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-800 flex items-center justify-between gap-3 text-sm font-medium">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            <span>{errorFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorFeedback(null)}
            className="text-red-700 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Screen 1: Exam List */}
      {screen === 'list' && (
        <div className="space-y-6">
          {/* Header */}
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold mb-2">
                <BookOpen className="w-3.5 h-3.5" />
                <span>LMS CBT Madrasah</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-[#111C18]">
                Ujian Berbasis LMS
              </h1>
              <p className="text-sm text-[#5C6660] mt-1">
                {isTeacherMode
                  ? 'Kelola bank soal, ujian CBT madrasah, pengacakan soal, pemantauan anti-curang, dan rekap nilai otomatis.'
                  : `Ruang ujian CBT siswa madrasah. Selamat datang, ${
                      linkedStudent?.fullName || profile?.displayName || 'Siswa'
                    }.`}
              </p>
            </div>

            {isTeacherMode && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={handleDownloadExcelTemplate}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] disabled:opacity-60 transition-colors cursor-pointer"
                  title="Unduh template Excel (.xlsx) yang sudah berisi contoh gambar tertempel langsung di sel"
                >
                  <Download className="w-4 h-4 text-[#064E3B]" />
                  <span>{downloadingTemplate ? 'Menyiapkan Excel...' : 'Download Template Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] transition-colors shadow-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[#F3D88B]" />
                  <span>Buat Ujian Baru</span>
                </button>
              </div>
            )}
          </div>

          {/* Student Overview Cards */}
          {isStudentMode && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-5 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
                <p className="text-xs font-medium text-[#5C6660]">Total Ujian Tersedia</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#111C18] mt-1">
                  {studentStats.total}
                </p>
              </div>
              <div className="p-5 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
                <p className="text-xs font-medium text-[#5C6660]">Sudah Dikerjakan</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
                  {studentStats.done}
                </p>
              </div>
              <div className="p-5 rounded-xl border border-[#DDD9CE] bg-[#FCFBF8]">
                <p className="text-xs font-medium text-[#5C6660]">Rata-rata Nilai Anda</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#064E3B] mt-1">
                  {studentStats.done > 0 ? studentStats.avg : '-'}
                </p>
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EAE6DB] pb-3">
            <div className="flex items-center gap-2">
              {isTeacherMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setTeacherStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      teacherStatusFilter === 'all'
                        ? 'bg-[#064E3B] text-white'
                        : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    Semua ({exams.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherStatusFilter('published')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      teacherStatusFilter === 'published'
                        ? 'bg-[#064E3B] text-white'
                        : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    Terbit ({exams.filter((e) => e.isPublished).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherStatusFilter('draft')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      teacherStatusFilter === 'draft'
                        ? 'bg-[#064E3B] text-white'
                        : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    Draf ({exams.filter((e) => !e.isPublished).length})
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setStudentFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      studentFilter === 'all'
                        ? 'bg-[#064E3B] text-white'
                        : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    Semua Ujian ({studentExams.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentFilter('todo')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      studentFilter === 'todo'
                        ? 'bg-[#064E3B] text-white'
                        : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    Belum Dikerjakan (
                    {studentExams.filter((e) => !studentSubmissionByExamId.has(e.id)).length}
                    )
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentFilter('done')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      studentFilter === 'done'
                        ? 'bg-[#064E3B] text-white'
                        : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    Sudah Selesai (
                    {studentExams.filter((e) => studentSubmissionByExamId.has(e.id)).length}
                    )
                  </button>
                </>
              )}
            </div>

            <p className="text-xs text-[#5C6660]">
              Menampilkan {isTeacherMode ? filteredTeacherExams.length : filteredStudentExams.length} ujian
            </p>
          </div>

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {isTeacherMode && filteredTeacherExams.length === 0 && (
              <div className="col-span-full p-12 text-center rounded-xl border border-dashed border-[#DDD9CE] bg-[#FCFBF8]">
                <FileText className="w-10 h-10 text-[#5C6660] mx-auto mb-3" />
                <h3 className="font-display text-base font-bold text-[#111C18]">
                  Belum Ada Ujian Dibuat
                </h3>
                <p className="text-xs text-[#5C6660] max-w-md mx-auto mt-1 mb-4">
                  Klik tombol &ldquo;Buat Ujian Baru&rdquo; atau gunakan file Excel untuk mengunggah soal dalam jumlah banyak sekaligus.
                </p>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[#F3D88B]" />
                  <span>Mulai Buat Ujian</span>
                </button>
              </div>
            )}

            {isTeacherMode &&
              filteredTeacherExams.map((exam) => {
                const examSubs = submissions.filter((s) => s.examId === exam.id);
                const isConfirmingDelete = confirmDeleteExamId === exam.id;
                const typeSummary = summarizeExamQuestionTypes(exam.questions);

                return (
                  <div
                    key={exam.id}
                    className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[#B8B2A2] transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#064E3B] bg-[#E4EFE9] px-2.5 py-0.5 rounded-md">
                          {exam.subject}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {exam.randomizeQuestions && (
                            <span
                              className="text-[10px] font-medium text-[#4A5550] bg-[#F5F3EC] px-1.5 py-0.5 rounded flex items-center gap-1"
                              title="Soal diacak untuk tiap siswa"
                            >
                              <Shuffle className="w-3 h-3 text-[#064E3B]" />
                              <span>Acak Soal</span>
                            </span>
                          )}
                          <span
                            className={`text-xs font-medium px-2 py-0.5 rounded ${
                              exam.isPublished
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-stone-100 text-stone-600 border border-stone-200'
                            }`}
                          >
                            {exam.isPublished ? 'Terbit' : 'Draf'}
                          </span>
                        </div>
                      </div>

                      <div>
                        <h3 className="font-display text-base font-bold text-[#111C18] line-clamp-2">
                          {exam.title}
                        </h3>
                        <p className="text-xs text-[#5C6660] mt-1">
                          {exam.className} · Dibuat oleh {exam.createdByName}
                        </p>
                      </div>

                      <div className="grid grid-cols-3 gap-2 py-2 border-y border-[#EAE6DB] text-center text-xs">
                        <div>
                          <p className="text-[11px] text-[#5C6660]">Jumlah Soal</p>
                          <p className="font-mono tabular-nums font-bold text-[#111C18] mt-0.5">
                            {exam.questions.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#5C6660]">Durasi</p>
                          <p className="font-mono tabular-nums font-bold text-[#111C18] mt-0.5">
                            {exam.durationMinutes}m
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#5C6660]">KKM</p>
                          <p className="font-mono tabular-nums font-bold text-[#111C18] mt-0.5">
                            {exam.passingScore}
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-[#5C6660] leading-tight">
                        <strong className="font-medium text-[#4A5550]">Komposisi:</strong> {typeSummary}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-[#EAE6DB] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setResultsExam(exam);
                            setScreen('results');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold hover:bg-[#D5E6DC] cursor-pointer"
                          title="Lihat hasil nilai siswa & analisis butir soal"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>Hasil ({examSubs.length})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTogglePublish(exam)}
                          className="p-1.5 rounded-lg border border-[#D4CFC2] bg-white text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
                          title={exam.isPublished ? 'Tarik ke draf' : 'Publikasikan'}
                        >
                          {exam.isPublished ? (
                            <EyeOff className="w-3.5 h-3.5 text-stone-600" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-[#064E3B]" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditForm(exam)}
                          className="p-1.5 rounded-lg border border-[#D4CFC2] bg-white text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
                          title="Edit ujian"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExamId(null)}
                            className="px-2 py-1 rounded border border-[#D4CFC2] bg-white text-[#4A5550] cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExam(exam.id)}
                            className="px-2 py-1 rounded bg-red-700 text-white font-semibold cursor-pointer"
                          >
                            Hapus
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExamId(exam.id)}
                          className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                          title="Hapus ujian"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

            {isStudentMode && filteredStudentExams.length === 0 && (
              <div className="col-span-full p-12 text-center rounded-xl border border-dashed border-[#DDD9CE] bg-[#FCFBF8]">
                <BookOpen className="w-10 h-10 text-[#5C6660] mx-auto mb-3" />
                <h3 className="font-display text-base font-bold text-[#111C18]">
                  Tidak Ada Ujian yang Cocok
                </h3>
                <p className="text-xs text-[#5C6660] mt-1">
                  Saat ini belum ada jadwal ujian baru untuk kelas Anda.
                </p>
              </div>
            )}

            {isStudentMode &&
              filteredStudentExams.map((exam) => {
                const mySub = studentSubmissionByExamId.get(exam.id);
                const passed = mySub ? mySub.score >= exam.passingScore : false;
                const typeSummary = summarizeExamQuestionTypes(exam.questions);

                return (
                  <div
                    key={exam.id}
                    className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[#B8B2A2] transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#064E3B] bg-[#E4EFE9] px-2.5 py-0.5 rounded-md">
                          {exam.subject}
                        </span>
                        {mySub ? (
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded ${
                              passed
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-red-50 text-red-800 border border-red-200'
                            }`}
                          >
                            Nilai: {mySub.score} ({passed ? 'Lulus' : 'Remidi'})
                          </span>
                        ) : (
                          <span className="text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded">
                            Siap Dikerjakan
                          </span>
                        )}
                      </div>

                      <div>
                        <h3 className="font-display text-base font-bold text-[#111C18] line-clamp-2">
                          {exam.title}
                        </h3>
                        <p className="text-xs text-[#5C6660] mt-1">
                          {exam.className} · Pengampu: {exam.createdByName}
                        </p>
                      </div>

                      <div className="grid grid-cols-3 gap-2 py-2 border-y border-[#EAE6DB] text-center text-xs">
                        <div>
                          <p className="text-[11px] text-[#5C6660]">Jumlah Soal</p>
                          <p className="font-mono tabular-nums font-bold text-[#111C18] mt-0.5">
                            {exam.questions.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#5C6660]">Waktu</p>
                          <p className="font-mono tabular-nums font-bold text-[#111C18] mt-0.5">
                            {exam.durationMinutes} Menit
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#5C6660]">KKM</p>
                          <p className="font-mono tabular-nums font-bold text-[#111C18] mt-0.5">
                            {exam.passingScore}
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-[#5C6660] leading-tight">
                        <strong className="font-medium text-[#4A5550]">Bentuk Soal:</strong> {typeSummary}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-[#EAE6DB]">
                      {mySub ? (
                        <button
                          type="button"
                          onClick={() => handleOpenReview(exam, mySub)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                        >
                          <Award className="w-3.5 h-3.5 text-[#064E3B]" />
                          <span>Lihat Hasil &amp; Pembahasan</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenBriefing(exam)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer shadow-sm"
                        >
                          <PlayIcon className="w-3.5 h-3.5 text-[#F3D88B]" />
                          <span>Mulai Kerjakan Ujian</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Screen 2: Exam Builder / Creator */}
      {screen === 'create' && (
        <form onSubmit={handleSaveExam} className="space-y-6">
          <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EAE6DB]">
              <div>
                <p className="text-xs font-medium text-[#5C6660]">LMS CBT Builder</p>
                <h2 className="font-display text-xl font-bold text-[#111C18] mt-0.5">
                  {editingExamId ? 'Edit Ujian LMS' : 'Buat Ujian LMS Baru'}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTemplateModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-950 hover:bg-amber-100 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-amber-700" />
                  <span>Template Soal Bergambar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadPanelOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>Upload Soal (Excel/JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScreen('list')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
              </div>
            </div>

            {/* Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-6 space-y-1.5">
                <label className="block text-xs font-semibold text-[#111C18]">
                  Judul Ujian <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Asesmen Harian Fiqih Bab Wudhu & Shalat"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              <div className="md:col-span-3 space-y-1.5">
                <label className="block text-xs font-semibold text-[#111C18]">
                  Mata Pelajaran <span className="text-red-600">*</span>
                </label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                >
                  <option value="Al-Qur'an Hadis">Al-Qur&apos;an Hadis</option>
                  <option value="Aqidah Akhlak">Aqidah Akhlak</option>
                  <option value="Fiqih">Fiqih</option>
                  <option value="Sejarah Kebudayaan Islam (SKI)">SKI</option>
                  <option value="Bahasa Arab">Bahasa Arab</option>
                  <option value="Bahasa Indonesia">Bahasa Indonesia</option>
                  <option value="Matematika">Matematika</option>
                  <option value="IPA (Ilmu Pengetahuan Alam)">IPA</option>
                  <option value="IPS (Ilmu Pengetahuan Sosial)">IPS</option>
                  <option value="Pendidikan Pancasila">Pendidikan Pancasila</option>
                  <option value="Seni Budaya">Seni Budaya</option>
                  <option value="PJOK">PJOK</option>
                  <option value="Bahasa Inggris">Bahasa Inggris</option>
                </select>
              </div>

              <div className="md:col-span-3 space-y-1.5">
                <label className="block text-xs font-semibold text-[#111C18]">Target Kelas</label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                >
                  {!isScopedTeacherAccount && <option value="">Semua Kelas MI</option>}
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

              <div className="md:col-span-3 space-y-1.5">
                <label className="block text-xs font-semibold text-[#111C18]">
                  Durasi Pengerjaan (Menit)
                </label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  required
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              <div className="md:col-span-3 space-y-1.5">
                <label className="block text-xs font-semibold text-[#111C18]">
                  KKM / Nilai Kelulusan
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={passingScore}
                  onChange={(e) => setPassingScore(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              <div className="md:col-span-6 flex flex-col justify-end">
                <label className="flex items-center gap-2.5 p-2 rounded-lg border border-[#D4CFC2] bg-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    className="rounded text-[#064E3B] focus:ring-[#064E3B] w-4 h-4 cursor-pointer"
                  />
                  <div>
                    <p className="text-xs font-semibold text-[#111C18]">Publikasikan Sekarang</p>
                    <p className="text-[11px] text-[#5C6660]">
                      Jika dicentang, ujian langsung dapat diakses oleh siswa di kelas yang dituju.
                    </p>
                  </div>
                </label>
              </div>
            </div>

            {/* Anti-Cheat & Randomization Options */}
            <div className="p-4 rounded-xl border border-[#D4CFC2] bg-[#FAF8F2] space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#064E3B]" />
                <h4 className="text-xs font-bold text-[#111C18] uppercase tracking-wide">
                  Pengaturan Integritas &amp; Pengacakan Ujian
                </h4>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#EAE6DB] bg-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={randomizeQuestions}
                    onChange={(e) => setRandomizeQuestions(e.target.checked)}
                    className="rounded text-[#064E3B] focus:ring-[#064E3B] w-4 h-4 mt-0.5 cursor-pointer"
                  />
                  <div>
                    <p className="font-semibold text-[#111C18] flex items-center gap-1.5">
                      <Shuffle className="w-3.5 h-3.5 text-[#064E3B]" />
                      <span>Acak Urutan Soal</span>
                    </p>
                    <p className="text-[#5C6660] text-[11px] mt-0.5">
                      Setiap siswa akan menerima susunan nomor soal yang berbeda untuk mencegah saling contek.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#EAE6DB] bg-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={randomizeOptions}
                    onChange={(e) => setRandomizeOptions(e.target.checked)}
                    className="rounded text-[#064E3B] focus:ring-[#064E3B] w-4 h-4 mt-0.5 cursor-pointer"
                  />
                  <div>
                    <p className="font-semibold text-[#111C18] flex items-center gap-1.5">
                      <Shuffle className="w-3.5 h-3.5 text-[#064E3B]" />
                      <span>Acak Opsi Pilihan Ganda</span>
                    </p>
                    <p className="text-[#5C6660] text-[11px] mt-0.5">
                      Urutan pilihan A, B, C, D akan diacak otomatis untuk tiap siswa (kunci jawaban tetap terjaga).
                    </p>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* Questions Section */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111C18]">
                  Daftar Butir Soal ({questions.length})
                </h3>
                <p className="text-xs text-[#5C6660]">
                  Total bobot: <span className="font-mono font-bold text-[#064E3B]">{totalDraftPoints} poin</span>. Nilai akhir dihitung proporsional skala 100.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddQuestion('pg')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>Tambah PG</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('pg_kompleks')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>PG Kompleks</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('menjodohkan')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>Menjodohkan</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('salah_benar')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>Salah/Benar</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('isian_singkat')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>Isian</span>
                </button>
              </div>
            </div>

            {/* Questions List */}
            <div className="space-y-4">
              {questions.map((q, qIdx) => (
                <div
                  key={q.id}
                  className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EAE6DB]">
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-lg bg-[#064E3B] text-white flex items-center justify-center font-mono font-bold text-xs">
                        {qIdx + 1}
                      </span>
                      <select
                        value={q.questionType}
                        onChange={(e) =>
                          handleChangeQuestionType(qIdx, e.target.value as LmsQuestionType)
                        }
                        className="px-2.5 py-1 rounded-md border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18]"
                      >
                        <option value="pg">Pilihan Ganda (PG)</option>
                        <option value="pg_kompleks">Pilihan Ganda Kompleks</option>
                        <option value="menjodohkan">Menjodohkan</option>
                        <option value="salah_benar">Salah / Benar</option>
                        <option value="isian_singkat">Isian Singkat</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#5C6660]">
                        <span>Bobot:</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={q.points}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(100, Number(e.target.value) || 10));
                            setQuestions((prev) =>
                              prev.map((item, idx) => (idx === qIdx ? { ...item, points: val } : item))
                            );
                          }}
                          className="w-16 px-2 py-1 rounded border border-[#D4CFC2] bg-white font-mono text-center text-xs text-[#111C18]"
                        />
                        <span>poin</span>
                      </div>

                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQuestion(qIdx)}
                          className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                          title="Hapus soal ini"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Question Text */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#111C18]">
                      Teks Pertanyaan / Soal <span className="text-red-600">*</span>
                    </label>
                    <textarea
                      required
                      rows={3}
                      maxLength={1000}
                      value={q.questionText}
                      onChange={(e) => {
                        const val = e.target.value;
                        setQuestions((prev) =>
                          prev.map((item, idx) => (idx === qIdx ? { ...item, questionText: val } : item))
                        );
                      }}
                      placeholder="Tuliskan teks pertanyaan di sini..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                    />
                  </div>

                  {/* Optional Image URL & Built-in Gallery Picker */}
                  <div className="p-3.5 rounded-lg border border-[#EAE6DB] bg-[#FAF8F2] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#4A5550] flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#064E3B]" />
                        <span>Gambar / Ilustrasi Soal (Opsional)</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setGalleryTargetQuestionIdx(qIdx)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#064E3B]/30 bg-emerald-50 text-[11px] font-semibold text-[#064E3B] hover:bg-emerald-100 cursor-pointer"
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>Pilih dari Galeri Ilustrasi</span>
                        </button>
                        {q.imageUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuestions((prev) =>
                                prev.map((item, idx) => (idx === qIdx ? { ...item, imageUrl: '' } : item))
                              );
                            }}
                            className="text-[11px] text-red-700 hover:underline cursor-pointer"
                          >
                            Hapus Gambar
                          </button>
                        )}
                      </div>
                    </div>
                    {q.imageUrl &&
                    (q.imageUrl.startsWith('data:image/') ||
                      q.imageUrl.toLowerCase().startsWith('lmsmedia:')) ? (
                      <div className="px-3 py-2 rounded-md border border-emerald-200 bg-emerald-50/70 text-[11px] font-medium text-[#064E3B] flex items-center justify-between gap-2">
                        <span>
                          {q.imageUrl.startsWith('data:image/')
                            ? 'Gambar ditempel langsung dari file Excel (siap disimpan ke ujian).'
                            : 'Gambar soal tersimpan aman di Bank Media Ujian.'}
                        </span>
                      </div>
                    ) : (
                      <input
                        type="text"
                        maxLength={500}
                        value={q.imageUrl || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setQuestions((prev) =>
                            prev.map((item, idx) => (idx === qIdx ? { ...item, imageUrl: val } : item))
                          );
                        }}
                        placeholder="Pilih dari Galeri Ilustrasi atau tempel kode preset:wudhu / tautan Google Drive / URL HTTPS"
                        className="w-full px-3 py-1.5 rounded-md border border-[#D4CFC2] bg-white text-xs font-mono text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                      />
                    )}
                    {q.imageUrl && (
                      <div className="pt-1 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setLightboxImageUrl(q.imageUrl!)}
                          className="relative group shrink-0 cursor-pointer"
                          title="Klik untuk memperbesar pratinjau"
                        >
                          <LmsQuestionImage
                            imageUrl={q.imageUrl}
                            alt={`Preview Soal ${qIdx + 1}`}
                            className="w-24 h-16 object-cover rounded border border-[#D4CFC2] bg-white"
                          />
                        </button>
                        <p className="text-[11px] text-[#5C6660]">
                          Ilustrasi soal terpasang. Klik gambar untuk memperbesar atau ganti kapan saja.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* 1. PG */}
                  {q.questionType === 'pg' && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#111C18]">
                        Pilihan Jawaban &amp; Kunci (Pilih radio untuk jawaban benar):
                      </p>
                      <div className="space-y-2">
                        {q.options.map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`pg_key_${q.id}`}
                              checked={q.correctAnswer === optIdx}
                              onChange={() => {
                                setQuestions((prev) =>
                                  prev.map((item, idx) =>
                                    idx === qIdx ? { ...item, correctAnswer: optIdx } : item
                                  )
                                );
                              }}
                              className="w-4 h-4 text-[#064E3B] focus:ring-[#064E3B] cursor-pointer"
                              title="Tandai sebagai kunci jawaban"
                            />
                            <span className="w-6 font-mono text-xs font-bold text-[#4A5550]">
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <input
                              type="text"
                              value={opt}
                              maxLength={200}
                              onChange={(e) => {
                                const val = e.target.value;
                                setQuestions((prev) =>
                                  prev.map((item, idx) => {
                                    if (idx !== qIdx) return item;
                                    const nextOpts = [...item.options];
                                    nextOpts[optIdx] = val;
                                    return { ...item, options: nextOpts };
                                  })
                                );
                              }}
                              placeholder={`Pilihan ${String.fromCharCode(65 + optIdx)}`}
                              className="flex-1 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                            />
                            {q.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setQuestions((prev) =>
                                    prev.map((item, idx) => {
                                      if (idx !== qIdx) return item;
                                      const nextOpts = item.options.filter((_, o) => o !== optIdx);
                                      const nextCorrect =
                                        item.correctAnswer >= nextOpts.length ? 0 : item.correctAnswer;
                                      return { ...item, options: nextOpts, correctAnswer: nextCorrect };
                                    })
                                  );
                                }}
                                className="p-1 text-[#8A928C] hover:text-red-700 cursor-pointer"
                                title="Hapus opsi"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {q.options.length < 6 && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuestions((prev) =>
                              prev.map((item, idx) =>
                                idx === qIdx ? { ...item, options: [...item.options, ''] } : item
                              )
                            );
                          }}
                          className="text-xs text-[#064E3B] font-semibold hover:underline cursor-pointer inline-flex items-center gap-1 pt-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Tambah Opsi Jawaban</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 2. PG Kompleks */}
                  {q.questionType === 'pg_kompleks' && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#111C18]">
                        Pilihan Jawaban &amp; Kunci Ganda (Centang semua jawaban benar):
                      </p>
                      <div className="space-y-2">
                        {q.options.map((opt, optIdx) => {
                          const isChecked = q.correctAnswers.includes(optIdx);
                          return (
                            <div key={optIdx} className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setQuestions((prev) =>
                                    prev.map((item, idx) => {
                                      if (idx !== qIdx) return item;
                                      const next = item.correctAnswers.includes(optIdx)
                                        ? item.correctAnswers.filter((i) => i !== optIdx)
                                        : [...item.correctAnswers, optIdx].sort((a, b) => a - b);
                                      return { ...item, correctAnswers: next };
                                    })
                                  );
                                }}
                                className="w-4 h-4 text-[#064E3B] rounded focus:ring-[#064E3B] cursor-pointer"
                                title="Tandai sebagai kunci jawaban"
                              />
                              <span className="w-6 font-mono text-xs font-bold text-[#4A5550]">
                                {String.fromCharCode(65 + optIdx)}.
                              </span>
                              <input
                                type="text"
                                value={opt}
                                maxLength={200}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQuestions((prev) =>
                                    prev.map((item, idx) => {
                                      if (idx !== qIdx) return item;
                                      const nextOpts = [...item.options];
                                      nextOpts[optIdx] = val;
                                      return { ...item, options: nextOpts };
                                    })
                                  );
                                }}
                                placeholder={`Pilihan ${String.fromCharCode(65 + optIdx)}`}
                                className="flex-1 px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                              />
                              {q.options.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuestions((prev) =>
                                      prev.map((item, idx) => {
                                        if (idx !== qIdx) return item;
                                        const nextOpts = item.options.filter((_, o) => o !== optIdx);
                                        const nextCorrect = item.correctAnswers
                                          .filter((i) => i !== optIdx)
                                          .map((i) => (i > optIdx ? i - 1 : i));
                                        return {
                                          ...item,
                                          options: nextOpts,
                                          correctAnswers: nextCorrect.length > 0 ? nextCorrect : [0],
                                        };
                                      })
                                    );
                                  }}
                                  className="p-1 text-[#8A928C] hover:text-red-700 cursor-pointer"
                                  title="Hapus opsi"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {q.options.length < 6 && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuestions((prev) =>
                              prev.map((item, idx) =>
                                idx === qIdx ? { ...item, options: [...item.options, ''] } : item
                              )
                            );
                          }}
                          className="text-xs text-[#064E3B] font-semibold hover:underline cursor-pointer inline-flex items-center gap-1 pt-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Tambah Opsi Jawaban</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 3. Menjodohkan */}
                  {q.questionType === 'menjodohkan' && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#111C18]">
                        Pasangan Menjodohkan (Kiri = Pernyataan, Kanan = Pasangan Benar):
                      </p>
                      <div className="space-y-2">
                        {q.matchingPairs.map((pair, pIdx) => (
                          <div key={pIdx} className="grid grid-cols-12 gap-2 items-center">
                            <span className="col-span-1 font-mono text-xs text-[#5C6660] text-center">
                              {pIdx + 1}
                            </span>
                            <div className="col-span-5">
                              <input
                                type="text"
                                value={pair.left}
                                maxLength={200}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQuestions((prev) =>
                                    prev.map((item, idx) => {
                                      if (idx !== qIdx) return item;
                                      const next = item.matchingPairs.map((mp, idx2) =>
                                        idx2 === pIdx ? { ...mp, left: val } : mp
                                      );
                                      return { ...item, matchingPairs: next };
                                    })
                                  );
                                }}
                                placeholder="Pernyataan di sebelah kiri"
                                className="w-full px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                              />
                            </div>
                            <div className="col-span-5">
                              <input
                                type="text"
                                value={pair.right}
                                maxLength={200}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQuestions((prev) =>
                                    prev.map((item, idx) => {
                                      if (idx !== qIdx) return item;
                                      const next = item.matchingPairs.map((mp, idx2) =>
                                        idx2 === pIdx ? { ...mp, right: val } : mp
                                      );
                                      return { ...item, matchingPairs: next };
                                    })
                                  );
                                }}
                                placeholder="Pasangan jawaban benar di sebelah kanan"
                                className="w-full px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                              />
                            </div>
                            <div className="col-span-1 text-center">
                              {q.matchingPairs.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuestions((prev) =>
                                      prev.map((item, idx) => {
                                        if (idx !== qIdx) return item;
                                        return {
                                          ...item,
                                          matchingPairs: item.matchingPairs.filter((_, idx2) => idx2 !== pIdx),
                                        };
                                      })
                                    );
                                  }}
                                  className="p-1 text-[#8A928C] hover:text-red-700 cursor-pointer"
                                  title="Hapus baris pasangan"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      {q.matchingPairs.length < 8 && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuestions((prev) =>
                              prev.map((item, idx) =>
                                idx === qIdx
                                  ? {
                                      ...item,
                                      matchingPairs: [...item.matchingPairs, { left: '', right: '' }],
                                    }
                                  : item
                              )
                            );
                          }}
                          className="text-xs text-[#064E3B] font-semibold hover:underline cursor-pointer inline-flex items-center gap-1 pt-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Tambah Pasangan Menjodohkan</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 4. Salah / Benar */}
                  {q.questionType === 'salah_benar' && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#111C18]">Kunci Jawaban Pernyataan:</p>
                      <div className="flex items-center gap-4">
                        {(['Benar', 'Salah'] as const).map((label, idx) => {
                          const active = q.correctAnswer === idx;
                          return (
                            <label
                              key={label}
                              className={`flex items-center gap-2 px-4 py-2 rounded-lg border cursor-pointer ${
                                active
                                  ? 'border-[#064E3B] bg-[#E4EFE9] text-[#064E3B] font-semibold'
                                  : 'border-[#D4CFC2] bg-white text-[#4A5550]'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`sb_${q.id}`}
                                checked={active}
                                onChange={() => {
                                  setQuestions((prev) =>
                                    prev.map((item, i) =>
                                      i === qIdx ? { ...item, correctAnswer: idx } : item
                                    )
                                  );
                                }}
                                className="w-4 h-4 text-[#064E3B] focus:ring-[#064E3B]"
                              />
                              <span className="text-xs">{label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 5. Isian Singkat */}
                  {q.questionType === 'isian_singkat' && (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#111C18]">
                        Kunci Jawaban yang Diterima (Pisahkan beberapa variasi dengan tanda pipa &ldquo;|&rdquo;)
                      </label>
                      <input
                        type="text"
                        value={q.acceptedAnswersText}
                        maxLength={300}
                        onChange={(e) => {
                          const val = e.target.value;
                          setQuestions((prev) =>
                            prev.map((item, idx) =>
                              idx === qIdx ? { ...item, acceptedAnswersText: val } : item
                            )
                          );
                        }}
                        placeholder="Contoh: Muhammad | Nabi Muhammad | Muhammad SAW"
                        className="w-full px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs text-[#111C18] focus:outline-none focus:border-[#064E3B]"
                      />
                      <p className="text-[11px] text-[#5C6660]">
                        Sistem tidak membedakan huruf besar dan kecil saat mencocokkan jawaban siswa.
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#EAE6DB]">
            <button
              type="button"
              onClick={() => setScreen('list')}
              className="px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-6 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : editingExamId ? 'Simpan Perubahan' : 'Simpan & Terbitkan Ujian'}
            </button>
          </div>
        </form>
      )}

      {/* Upload Soal Modal */}
      {uploadPanelOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-5 border border-[#DDD9CE] shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DB]">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111C18]">
                  Unggah Soal dari Excel atau JSON
                </h3>
                <p className="text-xs text-[#5C6660]">
                  Mendukung format .xlsx, .xls, .csv, dan .json dengan aneka ragam jenis soal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadPanelOpen(false)}
                className="p-1 text-[#8A928C] hover:text-[#111C18] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-xl border border-dashed border-[#B8B2A2] bg-[#FAF8F2] text-center space-y-3">
              <Upload className="w-8 h-8 text-[#064E3B] mx-auto" />
              <div>
                <p className="text-xs font-semibold text-[#111C18]">
                  Pilih file soal dari komputer Anda
                </p>
                <p className="text-[11px] text-[#5C6660]">
                  Format .xlsx (mendukung gambar tertempel langsung di dalam Excel), .xls, .csv, .json (maks. 8 MB)
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.json"
                onChange={handleUploadFileChange}
                className="hidden"
                id="lms-file-input"
              />
              <div className="flex items-center justify-center gap-2 pt-1">
                <label
                  htmlFor="lms-file-input"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Pilih File</span>
                </label>
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={handleDownloadExcelTemplate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] disabled:opacity-60 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#064E3B]" />
                  <span>{downloadingTemplate ? 'Menyiapkan Excel...' : 'Download Format Excel'}</span>
                </button>
              </div>
            </div>

            {uploadParsing && (
              <p className="text-xs text-center text-[#5C6660] animate-pulse">
                Sedang memproses butir soal &amp; mengekstrak gambar dari Excel...
              </p>
            )}

            {uploadError && (
              <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{uploadError}</span>
              </div>
            )}

            {uploadResult && (
              <div className="space-y-3 p-4 rounded-xl border border-[#D4CFC2] bg-[#FAF8F2]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#111C18]">Hasil Pembacaan File:</span>
                  <span className="font-mono text-[#064E3B] font-bold">
                    {uploadResult.validQuestions.length} Soal Valid
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-2 text-center text-[11px]">
                  <div className="p-2 rounded bg-white border border-[#EAE6DB]">
                    <p className="text-[#5C6660]">PG</p>
                    <p className="font-mono font-bold text-[#111C18] mt-0.5">
                      {uploadResult.typeCounts.pg}
                    </p>
                  </div>
                  <div className="p-2 rounded bg-white border border-[#EAE6DB]">
                    <p className="text-[#5C6660]">PGK</p>
                    <p className="font-mono font-bold text-[#111C18] mt-0.5">
                      {uploadResult.typeCounts.pg_kompleks}
                    </p>
                  </div>
                  <div className="p-2 rounded bg-white border border-[#EAE6DB]">
                    <p className="text-[#5C6660]">Jodoh</p>
                    <p className="font-mono font-bold text-[#111C18] mt-0.5">
                      {uploadResult.typeCounts.menjodohkan}
                    </p>
                  </div>
                  <div className="p-2 rounded bg-white border border-[#EAE6DB]">
                    <p className="text-[#5C6660]">S/B</p>
                    <p className="font-mono font-bold text-[#111C18] mt-0.5">
                      {uploadResult.typeCounts.salah_benar}
                    </p>
                  </div>
                  <div className="p-2 rounded bg-white border border-[#EAE6DB]">
                    <p className="text-[#5C6660]">Isian</p>
                    <p className="font-mono font-bold text-[#111C18] mt-0.5">
                      {uploadResult.typeCounts.isian_singkat}
                    </p>
                  </div>
                </div>

                {uploadResult.validQuestions.some((q) => Boolean(q.imageUrl)) && (
                  <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-[#064E3B] space-y-2">
                    <p className="font-semibold">
                      {uploadResult.validQuestions.filter((q) => Boolean(q.imageUrl)).length} soal memiliki gambar tertempel / terlampir yang berhasil diekstrak:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {uploadResult.validQuestions
                        .filter((q) => Boolean(q.imageUrl))
                        .slice(0, 8)
                        .map((q, idx) => (
                          <LmsQuestionImage
                            key={idx}
                            imageUrl={q.imageUrl}
                            alt={`Ekstrak Gambar ${idx + 1}`}
                            className="w-12 h-9 rounded object-cover border border-emerald-300 bg-white"
                          />
                        ))}
                    </div>
                  </div>
                )}

                {uploadResult.invalidCount > 0 && (
                  <p className="text-[11px] text-amber-800">
                    Perhatian: Ditemukan {uploadResult.invalidCount} baris tidak valid yang akan dilewati.
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                  <button
                    type="button"
                    onClick={() => applyUploadedQuestions('append')}
                    className="px-3 py-1.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
                  >
                    Tambahkan ke Soal Saat Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => applyUploadedQuestions('replace')}
                    className="px-3.5 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                  >
                    Gantikan Semua Soal
                  </button>
                </div>
              </div>
            )}

            {/* Info & optional code reference for Excel */}
            <div className="pt-3 border-t border-[#EAE6DB] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#111C18]">
                  Cara Menyertakan Gambar di Excel: langsung tempel gambar di kolom D atau klik kode bawaan
                </p>
                <span className="text-[11px] text-[#5C6660]">Klik kode untuk menyalin (opsional)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {LMS_PRESET_IMAGES.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => handleCopyPresetCode(img.id)}
                    className="flex items-center gap-2 p-2 rounded-lg border border-[#EAE6DB] bg-[#FAF8F2] hover:border-[#064E3B]/40 text-left cursor-pointer"
                  >
                    <img
                      src={img.src}
                      alt={img.title}
                      className="w-10 h-8 rounded object-cover border border-[#DDD9CE] shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-bold text-[#064E3B] truncate">
                        {copiedPresetId === img.id ? 'Tersalin!' : img.id}
                      </p>
                      <p className="text-[10px] text-[#5C6660] truncate">{img.title}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Illustrated Question Template Packs */}
      {templateModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setTemplateModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-5 border border-[#DDD9CE] shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DB]">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111C18]">
                  Template Paket Soal Bergambar Siap Pakai
                </h3>
                <p className="text-xs text-[#5C6660] mt-0.5">
                  Pilih paket soal lengkap dengan ilustrasi menarik agar siswa lebih antusias mengerjakan ujian. Anda tetap dapat mengedit teks, poin, atau gambar setelah dimuat.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="p-1 text-[#8A928C] hover:text-[#111C18] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {LMS_ILLUSTRATED_TEMPLATE_PACKS.map((pack) => {
                const previewAsset =
                  LMS_PRESET_IMAGES.find((img) => img.id === pack.previewImageId) ||
                  LMS_PRESET_IMAGES[0];
                return (
                  <div
                    key={pack.id}
                    className="rounded-xl border border-[#DDD9CE] bg-[#FAF8F2] p-4 flex flex-col sm:flex-row gap-4 items-start"
                  >
                    <img
                      src={previewAsset.src}
                      alt={pack.title}
                      className="w-full sm:w-40 h-28 object-cover rounded-lg border border-[#D4CFC2] bg-white shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-2">
                      <div>
                        <p className="text-[11px] font-semibold text-[#064E3B]">
                          {pack.subject} · {pack.questions.length} Butir Soal Bergambar
                        </p>
                        <h4 className="font-display text-base font-bold text-[#111C18]">
                          {pack.title}
                        </h4>
                        <p className="text-xs text-[#5C6660] mt-1 leading-relaxed">
                          {pack.description}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => applyIllustratedTemplatePack(pack, 'append')}
                          className="px-3.5 py-1.5 rounded-lg border border-[#064E3B] bg-white text-xs font-semibold text-[#064E3B] hover:bg-emerald-50 cursor-pointer"
                        >
                          Tambahkan ke Daftar Soal
                        </button>
                        <button
                          type="button"
                          onClick={() => applyIllustratedTemplatePack(pack, 'replace')}
                          className="px-3.5 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
                        >
                          Gunakan sebagai Soal Utama
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Built-in Question Illustration Gallery Picker */}
      {galleryTargetQuestionIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setGalleryTargetQuestionIdx(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-5 border border-[#DDD9CE] shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DB]">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111C18]">
                  Galeri Ilustrasi Soal Nomor {galleryTargetQuestionIdx + 1}
                </h3>
                <p className="text-xs text-[#5C6660] mt-0.5">
                  Klik salah satu ilustrasi edukatif di bawah untuk langsung menampilkannya pada soal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryTargetQuestionIdx(null)}
                className="p-1 text-[#8A928C] hover:text-[#111C18] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {LMS_PRESET_IMAGES.map((img) => {
                const isSelected =
                  questions[galleryTargetQuestionIdx]?.imageUrl?.trim().toLowerCase() ===
                  img.id.toLowerCase();
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => handleSelectGalleryImage(img.id)}
                    className={`text-left rounded-xl border overflow-hidden transition-all cursor-pointer flex flex-col ${
                      isSelected
                        ? 'border-[#064E3B] ring-2 ring-[#064E3B]/30 bg-emerald-50/40'
                        : 'border-[#DDD9CE] bg-[#FAF8F2] hover:border-[#064E3B]/50'
                    }`}
                  >
                    <div className="aspect-[4/3] w-full bg-white border-b border-[#EAE6DB] overflow-hidden">
                      <img
                        src={img.src}
                        alt={img.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-3 space-y-1 flex-1">
                      <p className="text-[11px] font-semibold text-[#064E3B]">{img.subject}</p>
                      <p className="text-xs font-bold text-[#111C18]">{img.title}</p>
                      <p className="text-[11px] text-[#5C6660] line-clamp-2">{img.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Modal for Teacher Question Editor */}
      {screen === 'create' && lightboxImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImageUrl(null)}
        >
          <div
            className="relative max-w-3xl w-full bg-white rounded-xl p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImageUrl(null)}
              className="absolute top-3 right-3 p-2 rounded-full bg-black/70 text-white hover:bg-black cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <LmsQuestionImage
              imageUrl={lightboxImageUrl}
              alt="Pratinjau Gambar Soal"
              className="max-h-[85vh] w-auto mx-auto object-contain rounded"
            />
          </div>
        </div>
      )}

      {/* Screen 3: Student Briefing Screen */}
      {screen === 'briefing' && activeExam && (
        <div className="max-w-2xl mx-auto bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2 pb-5 border-b border-[#EAE6DB]">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#E4EFE9] text-[#064E3B] text-xs font-semibold">
              <BookOpen className="w-3.5 h-3.5" />
              <span>{activeExam.subject}</span>
            </span>
            <h2 className="font-display text-2xl font-bold text-[#111C18]">
              {activeExam.title}
            </h2>
            <p className="text-xs text-[#5C6660]">
              {activeExam.className} · Pengampu: {activeExam.createdByName}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3.5 rounded-xl border border-[#EAE6DB] bg-white">
              <p className="text-xs text-[#5C6660]">Jumlah Soal</p>
              <p className="font-mono text-xl font-bold text-[#111C18] mt-1">
                {activeExam.questions.length}
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-[#EAE6DB] bg-white">
              <p className="text-xs text-[#5C6660]">Waktu</p>
              <p className="font-mono text-xl font-bold text-[#064E3B] mt-1">
                {activeExam.durationMinutes}m
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-[#EAE6DB] bg-white">
              <p className="text-xs text-[#5C6660]">KKM</p>
              <p className="font-mono text-xl font-bold text-[#111C18] mt-1">
                {activeExam.passingScore}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2 text-xs text-amber-950">
            <p className="font-bold flex items-center gap-1.5 text-amber-900">
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <span>Tata Tertib &amp; Sistem Pengawasan Ujian:</span>
            </p>
            <ul className="list-disc list-inside space-y-1 text-[11px] leading-relaxed">
              <li>Pastikan koneksi internet stabil sebelum menekan tombol mulai.</li>
              <li>
                <strong>Sistem Anti-Curang Aktif:</strong> Dilarang berpindah tab browser atau meminimalkan layar. Batas toleransi adalah <strong>3 kali pelanggaran</strong>; melebihi batas ini ujian akan langsung dikumpulkan secara otomatis.
              </li>
              <li>Gunakan tombol <strong>&ldquo;Tandai Ragu-Ragu&rdquo;</strong> berwarna kuning jika Anda belum yakin dengan jawaban yang dipilih.</li>
              <li>Waktu ujian akan otomatis berjalan mundur dan ujian selesai ketika waktu habis.</li>
            </ul>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setScreen('list')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Batal &amp; Kembali</span>
            </button>
            <button
              type="button"
              onClick={handleBeginExam}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer shadow-md"
            >
              <Maximize2 className="w-4 h-4 text-[#F3D88B]" />
              <span>Mulai Kerjakan Ujian Sekarang</span>
            </button>
          </div>
        </div>
      )}

      {/* Screen 4: Student Exam Room */}
      {screen === 'exam_room' && activeExam && (
        <StudentExamRoom
          exam={activeExam}
          questions={activeQuestions.length > 0 ? activeQuestions : activeExam.questions}
          studentName={linkedStudent?.fullName || profile?.displayName || 'Siswa'}
          studentClass={linkedStudent?.className || activeExam.className}
          currentQuestionIdx={currentQuestionIdx}
          answers={answers}
          flaggedQuestionIds={flaggedQuestionIds}
          tabSwitches={tabSwitches}
          timeLeftSeconds={timeLeftSeconds}
          submitting={submitting}
          confirmSubmitOpen={confirmSubmitOpen}
          tabWarningOpen={tabWarningOpen}
          lightboxImageUrl={lightboxImageUrl}
          onSelectQuestion={(idx) => setCurrentQuestionIdx(idx)}
          onChangeAnswer={(qId, val) => setAnswers((prev) => ({ ...prev, [qId]: val }))}
          onToggleFlag={handleToggleFlagQuestion}
          onRequestSubmit={() => setConfirmSubmitOpen(true)}
          onCancelSubmit={() => setConfirmSubmitOpen(false)}
          onConfirmSubmit={() => void executeSubmitExam(false)}
          onCloseTabWarning={() => setTabWarningOpen(false)}
          onOpenLightbox={(url) => setLightboxImageUrl(url)}
          onCloseLightbox={() => setLightboxImageUrl(null)}
        />
      )}

      {/* Screen 5: Student Exam Result / Review */}
      {screen === 'exam_result' && activeExam && reviewSubmission && (
        <StudentResultReview
          exam={activeExam}
          submission={reviewSubmission}
          onBackToList={() => {
            setScreen('list');
            setActiveExam(null);
            setReviewSubmission(null);
          }}
        />
      )}

      {/* Screen 6: Teacher Results & Proctoring Panel */}
      {screen === 'results' && resultsExam && (
        <TeacherExamResultsPanel
          exam={resultsExam}
          submissions={submissions.filter((s) => s.examId === resultsExam.id)}
          allStudents={students}
          confirmResetSubId={confirmResetSubId}
          onAskReset={(id) => setConfirmResetSubId(id)}
          onConfirmReset={handleResetSubmission}
          onBack={() => {
            setScreen('list');
            setResultsExam(null);
          }}
        />
      )}
    </div>
  );
}

// =============================================================================
// Component: Student Exam Room (CBT Interface)
// =============================================================================

function StudentExamRoom({
  exam,
  questions,
  studentName,
  studentClass,
  currentQuestionIdx,
  answers,
  flaggedQuestionIds,
  tabSwitches,
  timeLeftSeconds,
  submitting,
  confirmSubmitOpen,
  tabWarningOpen,
  lightboxImageUrl,
  onSelectQuestion,
  onChangeAnswer,
  onToggleFlag,
  onRequestSubmit,
  onCancelSubmit,
  onConfirmSubmit,
  onCloseTabWarning,
  onOpenLightbox,
  onCloseLightbox,
}: {
  exam: LmsExamRecord;
  questions: LmsQuestion[];
  studentName: string;
  studentClass: string;
  currentQuestionIdx: number;
  answers: Record<string, LmsAnswerValue>;
  flaggedQuestionIds: Set<string>;
  tabSwitches: number;
  timeLeftSeconds: number;
  submitting: boolean;
  confirmSubmitOpen: boolean;
  tabWarningOpen: boolean;
  lightboxImageUrl: string | null;
  onSelectQuestion: (idx: number) => void;
  onChangeAnswer: (qId: string, value: LmsAnswerValue) => void;
  onToggleFlag: (qId: string) => void;
  onRequestSubmit: () => void;
  onCancelSubmit: () => void;
  onConfirmSubmit: () => void;
  onCloseTabWarning: () => void;
  onOpenLightbox: (url: string) => void;
  onCloseLightbox: () => void;
}) {
  const rawQuestion = questions[currentQuestionIdx];
  const question = rawQuestion ? normalizeLmsQuestion(rawQuestion) : null;
  const answeredCount = questions.filter((q) => isLmsQuestionAnswered(q, answers[q.id])).length;
  const unansweredCount = questions.length - answeredCount;
  const flaggedCount = flaggedQuestionIds.size;
  const isLowTime = timeLeftSeconds > 0 && timeLeftSeconds < 300;

  const mins = Math.floor(timeLeftSeconds / 60);
  const secs = (timeLeftSeconds % 60).toString().padStart(2, '0');

  // Deterministic shuffle for matching right-side choices
  const shuffledMatchingRight = useMemo(() => {
    if (!question || question.questionType !== 'menjodohkan') return [];
    return getShuffledMatchingOptions(question.matchingPairs, `${exam.id}_${question.id}`);
  }, [exam.id, question]);

  // Option permutation if exam.randomizeOptions is enabled
  const displayedOptions = useMemo(() => {
    if (!question || (question.questionType !== 'pg' && question.questionType !== 'pg_kompleks')) {
      return [];
    }
    const original = question.options.map((text, idx) => ({ text, originalIdx: idx }));
    if (!exam.randomizeOptions) return original;
    return deterministicShuffleArray(original, `${exam.id}_${question.id}_opts`);
  }, [exam.randomizeOptions, exam.id, question]);

  if (!question) return null;

  const currentAns = answers[question.id];
  const isFlagged = flaggedQuestionIds.has(question.id);

  return (
    <div className="space-y-5">
      {/* Lightbox Modal */}
      {lightboxImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={onCloseLightbox}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-white rounded-xl p-2 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onCloseLightbox}
              className="absolute top-3 right-3 p-2 rounded-full bg-black/70 text-white hover:bg-black cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <LmsQuestionImage
              imageUrl={lightboxImageUrl}
              alt="Gambar Soal Diperbesar"
              className="max-h-[85vh] w-auto mx-auto object-contain rounded"
            />
          </div>
        </div>
      )}

      {/* Tab Switch Warning Modal */}
      {tabWarningOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl border-2 border-red-500">
            <div className="w-14 h-14 rounded-full bg-red-100 text-red-700 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-red-900">
                Peringatan Pindah Tab!
              </h3>
              <p className="text-xs text-[#5C6660] mt-1">
                Anda terdeteksi meninggalkan layar ujian.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium">
              Pelanggaran ke-<strong>{tabSwitches}</strong> dari <strong>3</strong> batas maksimal. Jika mencapai 3 kali, ujian akan otomatis dikumpulkan dan nilai dibekukan.
            </div>
            <button
              type="button"
              onClick={onCloseTabWarning}
              className="w-full py-2.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
            >
              Saya Mengerti &amp; Kembali Mengerjakan
            </button>
          </div>
        </div>
      )}

      {/* Exam Room Top Bar */}
      <div className="bg-[#062C21] border border-[#144D3C] rounded-xl p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#C6DDD4]">
            {exam.subject} · {studentName} ({studentClass})
          </p>
          <h2 className="font-display text-lg font-bold text-white mt-0.5">{exam.title}</h2>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <p className="text-[11px] text-[#C6DDD4]">Terjawab</p>
            <p className="font-mono tabular-nums text-sm font-bold text-white">
              {answeredCount} / {questions.length}
            </p>
          </div>
          <div
            className={`flex items-center gap-2.5 px-4 py-2 rounded-lg border ${
              isLowTime
                ? 'bg-amber-900/60 border-amber-400 text-amber-100'
                : 'bg-[#0B3A2C] border-[#22624E] text-[#F3D88B]'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <div className="text-right">
              <p className="text-[10px] opacity-80 leading-none">Sisa Waktu</p>
              <p className="font-mono tabular-nums text-base font-bold mt-0.5">
                {mins}:{secs}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column CBT Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Active Question Card */}
        <div className="lg:col-span-8 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EAE6DB] text-xs text-[#5C6660]">
            <span>
              <strong className="font-bold text-[#064E3B] font-mono tabular-nums">
                Soal {currentQuestionIdx + 1} dari {questions.length}
              </strong>
              <span aria-hidden="true"> · </span>
              <span>{LMS_QUESTION_TYPE_LABELS[question.questionType]}</span>
            </span>

            <div className="flex items-center gap-3">
              <span className="font-mono tabular-nums">Bobot: {question.points} poin</span>
              <button
                type="button"
                onClick={() => onToggleFlag(question.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer transition-colors ${
                  isFlagged
                    ? 'bg-amber-100 border-amber-400 text-amber-900'
                    : 'bg-white border-[#D4CFC2] text-[#5C6660] hover:bg-[#F5F3EC]'
                }`}
                title="Tandai jika Anda ragu-ragu dengan jawaban soal ini"
              >
                <Flag
                  className={`w-3.5 h-3.5 ${
                    isFlagged ? 'fill-amber-600 text-amber-600' : 'text-[#5C6660]'
                  }`}
                />
                <span>{isFlagged ? 'Ragu-Ragu' : 'Tandai Ragu'}</span>
              </button>
            </div>
          </div>

          {/* Question Text */}
          <p className="text-base font-medium text-[#111C18] leading-relaxed whitespace-pre-line">
            {question.questionText}
          </p>

          {/* Question Image if present */}
          {question.imageUrl && (
            <div className="rounded-xl border border-[#D4CFC2] bg-white p-2 max-w-lg">
              <div className="relative group cursor-pointer" onClick={() => onOpenLightbox(question.imageUrl!)}>
                <LmsQuestionImage
                  imageUrl={question.imageUrl}
                  alt="Ilustrasi Soal"
                  className="rounded max-h-64 w-auto mx-auto object-contain"
                />
                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity rounded flex items-center justify-center gap-1.5 text-white text-xs font-semibold">
                  <ZoomIn className="w-4 h-4" />
                  <span>Klik untuk perbesar</span>
                </div>
              </div>
            </div>
          )}

          {/* 1. PG */}
          {question.questionType === 'pg' && (
            <div className="space-y-2.5">
              {displayedOptions.map((item, displayIdx) => {
                const selected = currentAns === item.originalIdx;
                return (
                  <button
                    key={item.originalIdx}
                    type="button"
                    onClick={() => onChangeAnswer(question.id, item.originalIdx)}
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors cursor-pointer flex items-center gap-3 ${
                      selected
                        ? 'bg-[#064E3B] text-white border-[#064E3B] font-medium'
                        : 'bg-white text-[#111C18] border-[#D4CFC2] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                        selected
                          ? 'border-[#F3D88B] text-[#F3D88B]'
                          : 'border-[#B8B2A2] text-[#4A5550]'
                      }`}
                    >
                      {String.fromCharCode(65 + displayIdx)}
                    </span>
                    <span>{item.text}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 2. PG Kompleks */}
          {question.questionType === 'pg_kompleks' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#5C6660]">
                Pilih lebih dari satu jawaban yang benar sesuai soal:
              </p>
              {(() => {
                const selectedList = Array.isArray(currentAns)
                  ? currentAns.map((v) => Number(v))
                  : [];
                return displayedOptions.map((item, displayIdx) => {
                  const isChecked = selectedList.includes(item.originalIdx);
                  return (
                    <button
                      key={item.originalIdx}
                      type="button"
                      onClick={() => {
                        const next = isChecked
                          ? selectedList.filter((i) => i !== item.originalIdx)
                          : [...selectedList, item.originalIdx].sort((a, b) => a - b);
                        onChangeAnswer(question.id, next);
                      }}
                      className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors cursor-pointer flex items-center gap-3 ${
                        isChecked
                          ? 'bg-[#064E3B] text-white border-[#064E3B] font-medium'
                          : 'bg-white text-[#111C18] border-[#D4CFC2] hover:bg-[#FAF8F2]'
                      }`}
                    >
                      {isChecked ? (
                        <CheckSquare className="w-5 h-5 text-[#F3D88B] shrink-0" />
                      ) : (
                        <Square className="w-5 h-5 text-[#8A928C] shrink-0" />
                      )}
                      <span className="font-mono font-semibold text-xs shrink-0">
                        {String.fromCharCode(65 + displayIdx)}.
                      </span>
                      <span>{item.text}</span>
                    </button>
                  );
                });
              })()}
            </div>
          )}

          {/* 3. Menjodohkan */}
          {question.questionType === 'menjodohkan' && (
            <div className="space-y-3">
              <p className="text-xs text-[#5C6660]">
                Pilih pasangan yang tepat di kolom kanan untuk setiap pernyataan di sebelah kiri:
              </p>
              <div className="space-y-2.5">
                {question.matchingPairs.map((pair, pIdx) => {
                  const currentPairs = Array.isArray(currentAns) ? (currentAns as string[]) : [];
                  const selectedRight = currentPairs[pIdx] || '';

                  return (
                    <div
                      key={pIdx}
                      className="p-3.5 rounded-xl border border-[#D4CFC2] bg-white grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                    >
                      <div className="sm:col-span-6 flex items-start gap-2.5 text-sm font-medium text-[#111C18]">
                        <span className="font-mono text-xs text-[#064E3B] font-bold mt-0.5 shrink-0">
                          {pIdx + 1}.
                        </span>
                        <span>{pair.left}</span>
                      </div>
                      <div className="sm:col-span-6">
                        <select
                          value={selectedRight}
                          onChange={(e) => {
                            const nextArr = question.matchingPairs.map((_, idx) =>
                              idx === pIdx ? e.target.value : currentPairs[idx] || ''
                            );
                            onChangeAnswer(question.id, nextArr);
                          }}
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-medium ${
                            selectedRight
                              ? 'border-[#064E3B] bg-[#E4EFE9] text-[#062C21]'
                              : 'border-[#D4CFC2] bg-[#FAF8F2] text-[#4A5550]'
                          }`}
                        >
                          <option value="">-- Pilih pasangan --</option>
                          {shuffledMatchingRight.map((rightOpt, rIdx) => (
                            <option key={rIdx} value={rightOpt}>
                              {rightOpt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Salah / Benar */}
          {question.questionType === 'salah_benar' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['Benar', 'Salah'] as const).map((label, optIdx) => {
                const selected = currentAns === optIdx;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => onChangeAnswer(question.id, optIdx)}
                    className={`px-5 py-4 rounded-xl border text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                      selected
                        ? 'bg-[#064E3B] text-white border-[#064E3B]'
                        : 'bg-white text-[#111C18] border-[#D4CFC2] hover:bg-[#FAF8F2]'
                    }`}
                  >
                    {selected && <Check className="w-4 h-4 text-[#F3D88B]" />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 5. Isian Singkat */}
          {question.questionType === 'isian_singkat' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#5C6660]">
                Ketik jawaban singkat Anda:
              </label>
              <input
                type="text"
                maxLength={200}
                value={typeof currentAns === 'string' ? currentAns : ''}
                onChange={(e) => onChangeAnswer(question.id, e.target.value)}
                placeholder="Tulis jawaban di sini..."
                className="w-full px-4 py-3 rounded-xl border border-[#D4CFC2] bg-white text-sm text-[#111C18] focus:outline-none focus:border-[#064E3B]"
              />
              <p className="text-[11px] text-[#5C6660]">
                Huruf besar maupun huruf kecil tidak membedakan penilaian.
              </p>
            </div>
          )}

          {/* Bottom Bar: Prev / Next / Submit */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#EAE6DB]">
            <button
              type="button"
              disabled={currentQuestionIdx === 0}
              onClick={() => onSelectQuestion(currentQuestionIdx - 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#111C18] hover:bg-[#F5F3EC] disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>

            {currentQuestionIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => onSelectQuestion(currentQuestionIdx + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
              >
                <span>Soal Berikutnya</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequestSubmit}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5 text-[#F3D88B]" />
                <span>Selesai &amp; Kumpulkan</span>
              </button>
            )}
          </div>
        </div>

        {/* Question Number Navigator + Submit Panel */}
        <div className="lg:col-span-4 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#111C18]">
              Navigasi Nomor Soal
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#5C6660]">
              {answeredCount}/{questions.length}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const isCurrent = idx === currentQuestionIdx;
              const isAnswered = isLmsQuestionAnswered(q, answers[q.id]);
              const qFlagged = flaggedQuestionIds.has(q.id);

              let badgeStyle = 'bg-white text-[#4A5550] border-[#D4CFC2] hover:bg-[#FAF8F2]';
              if (isCurrent) {
                badgeStyle = 'bg-[#062C21] text-[#F3D88B] border-[#062C21] ring-2 ring-[#064E3B]';
              } else if (qFlagged) {
                badgeStyle = 'bg-amber-100 text-amber-900 border-amber-400 font-bold';
              } else if (isAnswered) {
                badgeStyle = 'bg-[#E4EFE9] text-[#064E3B] border-[#9BC4B0]';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectQuestion(idx)}
                  className={`h-10 rounded-lg font-mono tabular-nums text-xs font-bold border transition-colors cursor-pointer relative ${badgeStyle}`}
                >
                  <span>{idx + 1}</span>
                  {qFlagged && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5C6660] pt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#E4EFE9] border border-[#9BC4B0]" />
              Terjawab
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-100 border border-amber-400" />
              Ragu-Ragu
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-white border border-[#D4CFC2]" />
              Belum
            </span>
          </div>

          <div className="pt-3 border-t border-[#EAE6DB] space-y-3">
            {confirmSubmitOpen ? (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-3 text-xs">
                <p className="text-amber-950 font-medium">
                  {unansweredCount > 0
                    ? `Masih ada ${unansweredCount} soal yang belum dijawab.`
                    : 'Semua soal sudah terjawab.'}
                  {flaggedCount > 0 && ` Ada ${flaggedCount} soal yang ditandai Ragu-Ragu.`}
                  <br />
                  Yakin ingin mengumpulkan jawaban sekarang?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onCancelSubmit}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-950 font-medium cursor-pointer"
                  >
                    Periksa Lagi
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onConfirmSubmit}
                    className="px-3.5 py-1.5 rounded-lg bg-[#064E3B] text-white font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? 'Mengirim...' : 'Ya, Kumpulkan'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={onRequestSubmit}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5 text-[#F3D88B]" />
                <span>Kumpulkan Jawaban Ujian</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Component: Student Result & Explanation Review
// =============================================================================

function StudentResultReview({
  exam,
  submission,
  onBackToList,
}: {
  exam: LmsExamRecord;
  submission: LmsExamSubmissionRecord;
  onBackToList: () => void;
}) {
  const passed = submission.score >= exam.passingScore;
  const gradedList = useMemo(
    () =>
      exam.questions.map((rawQ) => {
        const q = normalizeLmsQuestion(rawQ);
        const ans = submission.answers[q.id];
        return {
          question: q,
          answer: ans,
          result: gradeLmsQuestion(q, ans),
        };
      }),
    [exam.questions, submission.answers]
  );

  const fullCorrectCount = gradedList.filter((item) => item.result.status === 'correct').length;

  return (
    <div className="space-y-6">
      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#EAE6DB]">
          <div>
            <p className="text-xs font-semibold text-[#064E3B] uppercase tracking-wide">
              {exam.subject} · {exam.className}
            </p>
            <h2 className="font-display text-2xl font-bold text-[#111C18] mt-1">
              Hasil Ujian: {exam.title}
            </h2>
            <p className="text-xs text-[#5C6660] mt-0.5">
              Peserta: {submission.studentName} · Selesai dikerjakan
            </p>
          </div>

          <div
            className={`px-5 py-3 rounded-xl border text-center ${
              passed
                ? 'bg-[#E4EFE9] border-[#9BC4B0] text-[#064E3B]'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider">Nilai Akhir</p>
            <p className="font-mono tabular-nums text-3xl font-bold mt-0.5">
              {submission.score}
            </p>
            <p className="text-xs font-bold mt-0.5">
              {passed ? 'Lulus KKM' : 'Remedial (Di Bawah KKM)'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
          <div className="p-3 rounded-xl border border-[#EAE6DB] bg-white">
            <p className="text-[#5C6660]">Total Soal</p>
            <p className="font-mono text-lg font-bold text-[#111C18] mt-1">
              {exam.questions.length}
            </p>
          </div>
          <div className="p-3 rounded-xl border border-[#EAE6DB] bg-white">
            <p className="text-[#5C6660]">Jawaban Benar Penuh</p>
            <p className="font-mono text-lg font-bold text-[#064E3B] mt-1">
              {fullCorrectCount}
            </p>
          </div>
          <div className="p-3 rounded-xl border border-[#EAE6DB] bg-white">
            <p className="text-[#5C6660]">Nilai KKM</p>
            <p className="font-mono text-lg font-bold text-[#111C18] mt-1">
              {exam.passingScore}
            </p>
          </div>
          <div className="p-3 rounded-xl border border-[#EAE6DB] bg-white">
            <p className="text-[#5C6660]">Pelanggaran Tab</p>
            <p className="font-mono text-lg font-bold text-[#111C18] mt-1">
              {submission.tabSwitches || 0}x
            </p>
          </div>
        </div>

        {/* Detailed Breakdown */}
        <div className="space-y-4 pt-4 border-t border-[#EAE6DB]">
          <h3 className="font-display text-base font-bold text-[#111C18]">
            Rincian &amp; Pembahasan Soal
          </h3>

          <div className="space-y-4">
            {gradedList.map((item, idx) => {
              const q = item.question;
              const ans = item.answer;
              const res = item.result;
              const statusText =
                res.status === 'correct'
                  ? 'Benar Penuh'
                  : res.status === 'partial'
                  ? 'Benar Sebagian'
                  : 'Salah';
              const statusColor =
                res.status === 'correct'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : res.status === 'partial'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-red-50 text-red-800 border-red-200';

              return (
                <div
                  key={q.id}
                  className="p-5 rounded-xl border border-[#DDD9CE] bg-white space-y-3"
                >
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-[#EAE6DB]">
                    <span className="font-mono font-bold text-[#064E3B]">
                      Nomor {idx + 1} · {LMS_QUESTION_TYPE_LABELS[q.questionType]}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${statusColor}`}>
                        {statusText}
                      </span>
                      <span className="font-mono text-[#5C6660]">
                        {res.earnedPoints} / {res.maxPoints} poin
                      </span>
                    </div>
                  </div>

                  <p className="text-sm font-medium text-[#111C18] leading-relaxed">
                    {q.questionText}
                  </p>

                  {q.imageUrl && (
                    <div className="rounded-lg border border-[#EAE6DB] bg-[#FAF8F2] p-2 max-w-sm">
                      <LmsQuestionImage
                        imageUrl={q.imageUrl}
                        alt={`Ilustrasi Soal ${idx + 1}`}
                        className="rounded max-h-48 w-auto mx-auto object-contain"
                      />
                    </div>
                  )}

                  {/* PG Review */}
                  {q.questionType === 'pg' && (
                    <div className="space-y-1.5 pt-1 text-xs">
                      {q.options.map((opt, oIdx) => {
                        const isStudentChoice = ans === oIdx;
                        const isKey = q.correctAnswer === oIdx;
                        let itemStyle = 'border-[#EAE6DB] bg-white text-[#4A5550]';
                        if (isKey) {
                          itemStyle = 'border-[#9BC4B0] bg-[#E4EFE9] text-[#064E3B] font-semibold';
                        } else if (isStudentChoice && !isKey) {
                          itemStyle = 'border-red-300 bg-red-50 text-red-800';
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`p-2.5 rounded-lg border flex items-center justify-between ${itemStyle}`}
                          >
                            <span>
                              {String.fromCharCode(65 + oIdx)}. {opt}
                            </span>
                            <span className="text-[11px]">
                              {isKey && '(Kunci Benar)'}
                              {isStudentChoice && !isKey && '(Jawaban Anda)'}
                              {isStudentChoice && isKey && '(Pilihan Anda - Tepat)'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* PG Kompleks Review */}
                  {q.questionType === 'pg_kompleks' && (
                    <div className="space-y-1.5 pt-1 text-xs">
                      {q.options.map((opt, oIdx) => {
                        const selectedArr = Array.isArray(ans) ? ans.map((v) => Number(v)) : [];
                        const isStudentChoice = selectedArr.includes(oIdx);
                        const isKey = q.correctAnswers.includes(oIdx);
                        let itemStyle = 'border-[#EAE6DB] bg-white text-[#4A5550]';
                        if (isKey) {
                          itemStyle = 'border-[#9BC4B0] bg-[#E4EFE9] text-[#064E3B] font-semibold';
                        } else if (isStudentChoice && !isKey) {
                          itemStyle = 'border-red-300 bg-red-50 text-red-800';
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`p-2.5 rounded-lg border flex items-center justify-between ${itemStyle}`}
                          >
                            <span>
                              {String.fromCharCode(65 + oIdx)}. {opt}
                            </span>
                            <span className="text-[11px]">
                              {isKey && '(Kunci Benar)'}
                              {isStudentChoice && !isKey && '(Pilihan Anda - Keliru)'}
                              {isStudentChoice && isKey && '(Dipilih & Tepat)'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Menjodohkan Review */}
                  {q.questionType === 'menjodohkan' && (
                    <div className="space-y-1.5 pt-1 text-xs">
                      {q.matchingPairs.map((pair, pIdx) => {
                        const pickedArr = Array.isArray(ans) ? (ans as string[]) : [];
                        const picked = (pickedArr[pIdx] || '').trim();
                        const matched = picked === pair.right.trim();

                        return (
                          <div
                            key={pIdx}
                            className={`p-2.5 rounded-lg border flex items-center justify-between ${
                              matched
                                ? 'border-[#9BC4B0] bg-[#E4EFE9] text-[#064E3B]'
                                : 'border-red-200 bg-red-50 text-red-900'
                            }`}
                          >
                            <span>
                              <strong>{pair.left}</strong> &rarr; Jawaban Anda: &ldquo;{picked || 'Tidak dijawab'}&rdquo;
                            </span>
                            <span className="text-[11px]">
                              {matched ? 'Benar' : `Kunci: ${pair.right}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Salah / Benar Review */}
                  {q.questionType === 'salah_benar' && (
                    <div className="text-xs space-y-1">
                      <p className="text-[#4A5550]">
                        Jawaban Anda:{' '}
                        <strong>{ans === 0 ? 'Benar' : ans === 1 ? 'Salah' : 'Tidak dijawab'}</strong>
                      </p>
                      <p className="text-[#064E3B] font-semibold">
                        Kunci Jawaban yang Benar: {q.correctAnswer === 0 ? 'Benar' : 'Salah'}
                      </p>
                    </div>
                  )}

                  {/* Isian Singkat Review */}
                  {q.questionType === 'isian_singkat' && (
                    <div className="text-xs space-y-1">
                      <p className="text-[#4A5550]">
                        Jawaban Anda: <strong>&ldquo;{typeof ans === 'string' ? ans : '-'}&rdquo;</strong>
                      </p>
                      <p className="text-[#064E3B] font-semibold">
                        Kunci Jawaban: {q.acceptedAnswers.join(' / ')}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-3">
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Selesai &amp; Kembali ke Daftar</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Component: Teacher Results & Proctoring Panel
// =============================================================================

function TeacherExamResultsPanel({
  exam,
  submissions,
  allStudents = [],
  confirmResetSubId,
  onAskReset,
  onConfirmReset,
  onBack,
}: {
  exam: LmsExamRecord;
  submissions: LmsExamSubmissionRecord[];
  allStudents: StudentRecord[];
  confirmResetSubId: string | null;
  onAskReset: (id: string | null) => void;
  onConfirmReset: (id: string) => Promise<void>;
  onBack: () => void;
}) {
  const { firebaseUser, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<'grades' | 'item_analysis' | 'unsubmitted'>('grades');
  const [syncingGrades, setSyncingGrades] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState<string | null>(null);

  // Filter students belonging to this class
  const classStudents = useMemo(() => {
    if (!exam.classId) return allStudents;
    return allStudents.filter((s) => s.classId === exam.classId);
  }, [allStudents, exam.classId]);

  const submittedStudentIds = useMemo(
    () => new Set(submissions.map((s) => s.studentId)),
    [submissions]
  );

  const unsubmittedStudents = useMemo(
    () => classStudents.filter((s) => !submittedStudentIds.has(s.id)),
    [classStudents, submittedStudentIds]
  );

  const stats = useMemo(() => {
    const count = submissions.length;
    if (count === 0) return { count: 0, avg: 0, passed: 0, highest: 0, lowest: 0 };
    const total = submissions.reduce((sum, s) => sum + s.score, 0);
    const passed = submissions.filter((s) => s.score >= exam.passingScore).length;
    const highest = Math.max(...submissions.map((s) => s.score));
    const lowest = Math.min(...submissions.map((s) => s.score));
    return {
      count,
      avg: Math.round(total / count),
      passed,
      highest,
      lowest,
    };
  }, [submissions, exam.passingScore]);

  // Item Analysis calculations
  const itemAnalysis = useMemo(
    () => calculateExamItemAnalysis(exam.questions, submissions),
    [exam.questions, submissions]
  );

  // Sync to Grades handler
  const handleSyncGrades = async () => {
    if (!firebaseUser) return;
    setSyncingGrades(true);
    setSyncSuccess(null);
    try {
      const count = await syncExamSubmissionsToGrades({
        exam,
        submissions,
        allStudents,
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || 'Guru Madrasah',
      });
      setSyncSuccess(`Berhasil menyinkronkan ${count} nilai siswa ke Rekap Nilai Akademik Madrasah.`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal menyinkronkan nilai.');
    } finally {
      setSyncingGrades(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {syncSuccess && (
        <div className="p-4 rounded-xl border border-[#9BC4B0] bg-[#E4EFE9] text-[#064E3B] flex items-center justify-between text-sm font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            <span>{syncSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncSuccess(null)}
            className="text-[#064E3B] hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EAE6DB]">
          <div>
            <p className="text-xs font-medium text-[#5C6660]">
              {exam.subject} · {exam.className} · KKM {exam.passingScore} · Durasi {exam.durationMinutes}m
            </p>
            <h2 className="font-display text-lg font-bold text-[#111C18] mt-0.5">
              Rekap &amp; Pemantauan: {exam.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportLmsExamResultsToExcel(exam, submissions, classStudents)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
              title="Unduh rekap nilai & analisis butir soal ke file Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#064E3B]" />
              <span>Ekspor Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-semibold text-[#111C18] hover:bg-[#F5F3EC] cursor-pointer"
              title="Cetak rekap nilai ujian"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Hasil</span>
            </button>

            <button
              type="button"
              disabled={syncingGrades || submissions.length === 0}
              onClick={handleSyncGrades}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04392B] cursor-pointer disabled:opacity-50"
              title="Kirim nilai otomatis ke Buku Nilai Madrasah (Collection grades)"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#F3D88B] ${syncingGrades ? 'animate-spin' : ''}`} />
              <span>{syncingGrades ? 'Menyinkronkan...' : 'Sinkronkan ke Nilai Raport'}</span>
            </button>

            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-[#4A5550] hover:bg-[#F5F3EC] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali</span>
            </button>
          </div>
        </div>

        {/* Live Proctoring Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl border border-[#D4CFC2] bg-white">
            <p className="text-[11px] text-[#5C6660]">Selesai / Total Siswa</p>
            <p className="font-mono tabular-nums text-xl font-bold text-[#111C18] mt-1">
              {stats.count} / {classStudents.length || stats.count}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-[#D4CFC2] bg-white">
            <p className="text-[11px] text-[#5C6660]">Rata-rata Kelas</p>
            <p className="font-mono tabular-nums text-xl font-bold text-[#064E3B] mt-1">
              {stats.count > 0 ? stats.avg : '-'}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-[#D4CFC2] bg-white">
            <p className="text-[11px] text-[#5C6660]">Lulus KKM ({exam.passingScore})</p>
            <p className="font-mono tabular-nums text-xl font-bold text-[#064E3B] mt-1">
              {stats.passed}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-[#D4CFC2] bg-white">
            <p className="text-[11px] text-[#5C6660]">Tertinggi / Terendah</p>
            <p className="font-mono tabular-nums text-lg font-bold text-[#111C18] mt-1">
              {stats.count > 0 ? `${stats.highest} / ${stats.lowest}` : '-'}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-[#D4CFC2] bg-white">
            <p className="text-[11px] text-[#5C6660]">Belum Mengerjakan</p>
            <p className="font-mono tabular-nums text-xl font-bold text-amber-800 mt-1">
              {unsubmittedStudents.length}
            </p>
          </div>
        </div>

        {/* Sub-tabs: Daftar Nilai vs Analisis Butir Soal vs Belum Mengerjakan */}
        <div className="flex items-center gap-2 border-b border-[#EAE6DB] pb-2">
          <button
            type="button"
            onClick={() => setActiveTab('grades')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'grades'
                ? 'bg-[#064E3B] text-white'
                : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
            }`}
          >
            Rekap Nilai Siswa ({submissions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('item_analysis')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'item_analysis'
                ? 'bg-[#064E3B] text-white'
                : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
            }`}
          >
            Analisis Butir Soal ({exam.questions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('unsubmitted')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'unsubmitted'
                ? 'bg-[#064E3B] text-white'
                : 'bg-white text-[#5C6660] border border-[#DDD9CE] hover:bg-[#FAF8F2]'
            }`}
          >
            Siswa Belum Mengerjakan ({unsubmittedStudents.length})
          </button>
        </div>

        {/* Tab 1: Rekap Nilai Siswa */}
        {activeTab === 'grades' && (
          <div className="overflow-x-auto border border-[#EAE6DB] rounded-xl bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-medium text-[#5C6660]">
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4 text-center">Nilai Akhir</th>
                  <th className="py-3 px-4">Ketuntasan</th>
                  <th className="py-3 px-4 text-center">Pelanggaran Tab</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2] text-sm">
                {submissions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#5C6660]">
                      Belum ada siswa yang mengumpulkan ujian ini.
                    </td>
                  </tr>
                ) : (
                  submissions.map((sub) => {
                    const passed = sub.score >= exam.passingScore;
                    const isConfirming = confirmResetSubId === sub.id;
                    const tabCount = sub.tabSwitches || 0;

                    return (
                      <tr key={sub.id} className="hover:bg-[#FAF8F2]">
                        <td className="py-3 px-4 font-medium text-[#111C18]">
                          {sub.studentName}
                        </td>
                        <td className="py-3 px-4 text-center font-mono tabular-nums font-bold text-[#111C18]">
                          {sub.score}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold">
                          <span
                            className={`px-2 py-0.5 rounded ${
                              passed
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-red-50 text-red-800 border border-red-200'
                            }`}
                          >
                            {passed ? 'Lulus KKM' : 'Remedial'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          {tabCount > 0 ? (
                            <span className="font-mono text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-bold">
                              {tabCount}x Pindah Tab
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-[#5C6660]">Aman (0)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => onAskReset(null)}
                                className="px-2 py-1 rounded border border-[#D4CFC2] bg-white text-[#4A5550] cursor-pointer"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                onClick={() => void onConfirmReset(sub.id)}
                                className="px-2 py-1 rounded bg-red-700 text-white font-semibold cursor-pointer"
                              >
                                Ya, Reset
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onAskReset(sub.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4CFC2] bg-[#FAF8F2] text-xs font-medium text-[#4A5550] hover:text-[#111C18] cursor-pointer"
                              title="Izinkan siswa mengerjakan ulang ujian ini"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset Ujian</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Analisis Butir Soal */}
        {activeTab === 'item_analysis' && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg border border-[#EAE6DB] bg-[#FAF8F2] text-xs text-[#5C6660]">
              Tingkat Kesukaran dihitung dari persentase jawaban benar: <strong>&ge; 75%</strong> (Mudah), <strong>30% &ndash; 74%</strong> (Sedang), <strong>&lt; 30%</strong> (Sukar).
            </div>

            <div className="overflow-x-auto border border-[#EAE6DB] rounded-xl bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-medium text-[#5C6660]">
                    <th className="py-3 px-4">No</th>
                    <th className="py-3 px-4">Tipe Soal</th>
                    <th className="py-3 px-4">Pertanyaan</th>
                    <th className="py-3 px-4 text-center">Bobot</th>
                    <th className="py-3 px-4 text-center">Benar</th>
                    <th className="py-3 px-4 text-center">Salah</th>
                    <th className="py-3 px-4 text-center">% Benar</th>
                    <th className="py-3 px-4 text-center">Tingkat Kesukaran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE2] text-sm">
                  {itemAnalysis.map((item) => {
                    const diffBadge =
                      item.difficultyRating === 'Mudah'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : item.difficultyRating === 'Sedang'
                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                        : 'bg-red-50 text-red-800 border-red-200';

                    return (
                      <tr key={item.questionId} className="hover:bg-[#FAF8F2]">
                        <td className="py-3 px-4 font-mono font-bold text-xs text-[#064E3B]">
                          {item.questionIndex}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold text-[#4A5550]">
                          {LMS_QUESTION_TYPE_SHORT[item.questionType]}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#111C18] max-w-xs truncate">
                          {item.questionText}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs text-[#4A5550]">
                          {item.points}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs font-bold text-[#064E3B]">
                          {item.correctCount}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs text-red-700">
                          {item.wrongCount}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs font-bold text-[#111C18]">
                          {item.correctPercentage}%
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${diffBadge}`}>
                            {item.difficultyRating}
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

        {/* Tab 3: Siswa Belum Mengerjakan */}
        {activeTab === 'unsubmitted' && (
          <div className="overflow-x-auto border border-[#EAE6DB] rounded-xl bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EAE6DB] bg-[#F5F3EC]/70 text-xs font-medium text-[#5C6660]">
                  <th className="py-3 px-4">No</th>
                  <th className="py-3 px-4">NISN</th>
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2] text-sm">
                {unsubmittedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#064E3B] font-semibold">
                      Semua siswa di kelas ini telah menyelesaikan ujian!
                    </td>
                  </tr>
                ) : (
                  unsubmittedStudents.map((st, idx) => (
                    <tr key={st.id} className="hover:bg-[#FAF8F2]">
                      <td className="py-3 px-4 font-mono text-xs text-[#5C6660]">{idx + 1}</td>
                      <td className="py-3 px-4 font-mono text-xs text-[#111C18]">
                        {st.nisn || '-'}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111C18]">{st.fullName}</td>
                      <td className="py-3 px-4 text-xs text-[#5C6660]">{st.className}</td>
                      <td className="py-3 px-4 text-right">
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium">
                          Belum Mengumpulkan
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}
