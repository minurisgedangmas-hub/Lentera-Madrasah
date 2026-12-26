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
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flag,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Upload,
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
  LmsExamType,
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
  LmsQuestionUploadResult,
  MAX_LMS_QUESTIONS,
  normalizeLmsQuestion,
  parseLmsQuestionsFile,
} from '../utils/lmsQuestionExcel';
import { LMS_PRESET_IMAGES } from '../utils/lmsQuestionMedia';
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

export const KURIKULUM_MERDEKA_SUBJECTS: Array<{ value: string; label: string }> = [
  { value: "Al-Qur'an Hadis", label: "Al-Qur'an Hadis" },
  { value: 'Aqidah Akhlak', label: 'Aqidah Akhlak' },
  { value: 'Fiqih', label: 'Fiqih' },
  { value: 'Sejarah Kebudayaan Islam (SKI)', label: 'Sejarah Kebudayaan Islam (SKI)' },
  { value: 'Bahasa Arab', label: 'Bahasa Arab' },
  { value: 'Pendidikan Pancasila', label: 'Pendidikan Pancasila' },
  { value: 'Bahasa Indonesia', label: 'Bahasa Indonesia' },
  { value: 'Matematika', label: 'Matematika' },
  {
    value: 'IPAS (Ilmu Pengetahuan Alam dan Sosial)',
    label: 'IPAS (Ilmu Pengetahuan Alam dan Sosial)',
  },
  { value: 'Bahasa Inggris', label: 'Bahasa Inggris' },
  { value: 'PJOK', label: 'PJOK' },
  { value: 'Seni Budaya', label: 'Seni Budaya' },
  { value: 'TKA (Tes Kemampuan Akademik)', label: 'TKA (Tes Kemampuan Akademik)' },
];

export const EXAM_TYPE_OPTIONS: Array<{ value: LmsExamType; label: string; shortLabel: string }> = [
  { value: 'Sumatif Harian', label: 'Sumatif Harian / Lingkup Materi', shortLabel: 'Sumatif Harian' },
  { value: 'STS', label: 'STS (Sumatif Tengah Semester)', shortLabel: 'STS' },
  { value: 'SAS', label: 'SAS (Sumatif Akhir Semester)', shortLabel: 'SAS' },
  { value: 'SAT', label: 'SAT (Sumatif Akhir Tahun)', shortLabel: 'SAT' },
  { value: 'TKA', label: 'TKA (Tes Kemampuan Akademik)', shortLabel: 'TKA' },
  { value: 'Try Out TKA', label: 'Try Out TKA', shortLabel: 'Try Out TKA' },
  { value: 'Ujian Madrasah', label: 'Ujian Madrasah (UM)', shortLabel: 'Ujian Madrasah' },
];

function normalizeKurikulumMerdekaSubject(rawSubject: string): string {
  const s = (rawSubject || '').trim();
  const lower = s.toLowerCase();
  if (
    lower === 'ipa' ||
    lower === 'ips' ||
    lower.includes('ilmu pengetahuan alam (') ||
    lower.includes('ilmu pengetahuan sosial (') ||
    lower.startsWith('ipa (') ||
    lower.startsWith('ips (')
  ) {
    return 'IPAS (Ilmu Pengetahuan Alam dan Sosial)';
  }
  return s || "Al-Qur'an Hadis";
}

interface SubjectColorTheme {
  headerStrip: string;
  cardBg: string;
  cardBorder: string;
  badge: string;
  metricBg: string;
  metricAccent: string;
  actionBtn: string;
  softBtn: string;
}

function getSubjectTheme(subject: string): SubjectColorTheme {
  const s = (subject || '').toLowerCase();
  if (s.includes('ipas') || s.includes('ipa') || s.includes('alam')) {
    return {
      headerStrip: 'from-teal-500 via-emerald-500 to-cyan-500',
      cardBg: 'bg-gradient-to-br from-teal-50/90 via-white to-emerald-50/75',
      cardBorder: 'border-teal-200 hover:border-teal-400',
      badge: 'bg-teal-600 text-white',
      metricBg: 'bg-teal-50/90 border-teal-200/80',
      metricAccent: 'text-teal-800',
      actionBtn: 'bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white',
      softBtn: 'bg-teal-100/80 text-teal-900 hover:bg-teal-200/80 border border-teal-200',
    };
  }
  if (s.includes('matematika')) {
    return {
      headerStrip: 'from-indigo-500 via-blue-500 to-sky-500',
      cardBg: 'bg-gradient-to-br from-indigo-50/90 via-white to-sky-50/75',
      cardBorder: 'border-indigo-200 hover:border-indigo-400',
      badge: 'bg-indigo-600 text-white',
      metricBg: 'bg-indigo-50/90 border-indigo-200/80',
      metricAccent: 'text-indigo-800',
      actionBtn: 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white',
      softBtn: 'bg-indigo-100/80 text-indigo-900 hover:bg-indigo-200/80 border border-indigo-200',
    };
  }
  if (s.includes('tka')) {
    return {
      headerStrip: 'from-fuchsia-600 via-purple-600 to-indigo-600',
      cardBg: 'bg-gradient-to-br from-fuchsia-50/90 via-white to-violet-50/80',
      cardBorder: 'border-fuchsia-200 hover:border-fuchsia-400',
      badge: 'bg-fuchsia-600 text-white',
      metricBg: 'bg-fuchsia-50/90 border-fuchsia-200/80',
      metricAccent: 'text-fuchsia-800',
      actionBtn: 'bg-gradient-to-r from-fuchsia-600 to-purple-600 hover:from-fuchsia-700 hover:to-purple-700 text-white',
      softBtn: 'bg-fuchsia-100/80 text-fuchsia-900 hover:bg-fuchsia-200/80 border border-fuchsia-200',
    };
  }
  if (s.includes('indonesia')) {
    return {
      headerStrip: 'from-rose-500 via-pink-500 to-orange-400',
      cardBg: 'bg-gradient-to-br from-rose-50/90 via-white to-pink-50/75',
      cardBorder: 'border-rose-200 hover:border-rose-400',
      badge: 'bg-rose-600 text-white',
      metricBg: 'bg-rose-50/90 border-rose-200/80',
      metricAccent: 'text-rose-800',
      actionBtn: 'bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 text-white',
      softBtn: 'bg-rose-100/80 text-rose-900 hover:bg-rose-200/80 border border-rose-200',
    };
  }
  if (s.includes('fiqih') || s.includes('fikih')) {
    return {
      headerStrip: 'from-cyan-500 via-sky-500 to-blue-500',
      cardBg: 'bg-gradient-to-br from-cyan-50/90 via-white to-sky-50/75',
      cardBorder: 'border-cyan-200 hover:border-cyan-400',
      badge: 'bg-cyan-600 text-white',
      metricBg: 'bg-cyan-50/90 border-cyan-200/80',
      metricAccent: 'text-cyan-800',
      actionBtn: 'bg-gradient-to-r from-cyan-600 to-sky-600 hover:from-cyan-700 hover:to-sky-700 text-white',
      softBtn: 'bg-cyan-100/80 text-cyan-900 hover:bg-cyan-200/80 border border-cyan-200',
    };
  }
  if (s.includes('aqidah')) {
    return {
      headerStrip: 'from-amber-500 via-orange-500 to-yellow-500',
      cardBg: 'bg-gradient-to-br from-amber-50/90 via-white to-orange-50/75',
      cardBorder: 'border-amber-200 hover:border-amber-400',
      badge: 'bg-amber-600 text-white',
      metricBg: 'bg-amber-50/90 border-amber-200/80',
      metricAccent: 'text-amber-900',
      actionBtn: 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white',
      softBtn: 'bg-amber-100/80 text-amber-900 hover:bg-amber-200/80 border border-amber-200',
    };
  }
  if (s.includes('ski') || s.includes('sejarah')) {
    return {
      headerStrip: 'from-violet-500 via-purple-500 to-indigo-500',
      cardBg: 'bg-gradient-to-br from-violet-50/90 via-white to-purple-50/75',
      cardBorder: 'border-violet-200 hover:border-violet-400',
      badge: 'bg-violet-600 text-white',
      metricBg: 'bg-violet-50/90 border-violet-200/80',
      metricAccent: 'text-violet-900',
      actionBtn: 'bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-white',
      softBtn: 'bg-violet-100/80 text-violet-900 hover:bg-violet-200/80 border border-violet-200',
    };
  }
  if (s.includes('arab')) {
    return {
      headerStrip: 'from-pink-500 via-fuchsia-500 to-rose-500',
      cardBg: 'bg-gradient-to-br from-pink-50/90 via-white to-fuchsia-50/75',
      cardBorder: 'border-pink-200 hover:border-pink-400',
      badge: 'bg-pink-600 text-white',
      metricBg: 'bg-pink-50/90 border-pink-200/80',
      metricAccent: 'text-pink-900',
      actionBtn: 'bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-700 hover:to-fuchsia-700 text-white',
      softBtn: 'bg-pink-100/80 text-pink-900 hover:bg-pink-200/80 border border-pink-200',
    };
  }
  if (s.includes('pancasila')) {
    return {
      headerStrip: 'from-red-500 via-orange-500 to-amber-500',
      cardBg: 'bg-gradient-to-br from-red-50/85 via-white to-amber-50/75',
      cardBorder: 'border-red-200 hover:border-red-400',
      badge: 'bg-red-600 text-white',
      metricBg: 'bg-red-50/90 border-red-200/80',
      metricAccent: 'text-red-900',
      actionBtn: 'bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-700 hover:to-orange-700 text-white',
      softBtn: 'bg-red-100/80 text-red-900 hover:bg-red-200/80 border border-red-200',
    };
  }
  if (s.includes('inggris')) {
    return {
      headerStrip: 'from-sky-500 via-blue-500 to-cyan-500',
      cardBg: 'bg-gradient-to-br from-sky-50/90 via-white to-blue-50/75',
      cardBorder: 'border-sky-200 hover:border-sky-400',
      badge: 'bg-sky-600 text-white',
      metricBg: 'bg-sky-50/90 border-sky-200/80',
      metricAccent: 'text-sky-900',
      actionBtn: 'bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-700 hover:to-blue-700 text-white',
      softBtn: 'bg-sky-100/80 text-sky-900 hover:bg-sky-200/80 border border-sky-200',
    };
  }
  if (s.includes('pjok')) {
    return {
      headerStrip: 'from-lime-500 via-green-500 to-emerald-500',
      cardBg: 'bg-gradient-to-br from-lime-50/90 via-white to-green-50/75',
      cardBorder: 'border-lime-300 hover:border-lime-500',
      badge: 'bg-green-600 text-white',
      metricBg: 'bg-lime-50/90 border-lime-200/80',
      metricAccent: 'text-green-900',
      actionBtn: 'bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white',
      softBtn: 'bg-lime-100/80 text-green-900 hover:bg-lime-200/80 border border-lime-300',
    };
  }
  if (s.includes('seni')) {
    return {
      headerStrip: 'from-purple-500 via-pink-500 to-rose-400',
      cardBg: 'bg-gradient-to-br from-purple-50/90 via-white to-pink-50/75',
      cardBorder: 'border-purple-200 hover:border-purple-400',
      badge: 'bg-purple-600 text-white',
      metricBg: 'bg-purple-50/90 border-purple-200/80',
      metricAccent: 'text-purple-900',
      actionBtn: 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white',
      softBtn: 'bg-purple-100/80 text-purple-900 hover:bg-purple-200/80 border border-purple-200',
    };
  }
  return {
    headerStrip: 'from-emerald-500 via-teal-500 to-green-500',
    cardBg: 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/75',
    cardBorder: 'border-emerald-200 hover:border-emerald-400',
    badge: 'bg-emerald-600 text-white',
    metricBg: 'bg-emerald-50/90 border-emerald-200/80',
    metricAccent: 'text-emerald-800',
    actionBtn: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white',
    softBtn: 'bg-emerald-100/80 text-emerald-900 hover:bg-emerald-200/80 border border-emerald-200',
  };
}

function getExamTypeTheme(examType?: LmsExamType): {
  label: string;
  badgeClass: string;
} {
  switch (examType) {
    case 'TKA':
      return {
        label: 'TKA',
        badgeClass: 'bg-gradient-to-r from-fuchsia-600 to-violet-600 text-white shadow-xs',
      };
    case 'Try Out TKA':
      return {
        label: 'Try Out TKA',
        badgeClass: 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-xs',
      };
    case 'STS':
      return {
        label: 'STS',
        badgeClass: 'bg-amber-500 text-white',
      };
    case 'SAS':
      return {
        label: 'SAS',
        badgeClass: 'bg-sky-600 text-white',
      };
    case 'SAT':
      return {
        label: 'SAT',
        badgeClass: 'bg-cyan-600 text-white',
      };
    case 'Ujian Madrasah':
      return {
        label: 'Ujian Madrasah',
        badgeClass: 'bg-rose-600 text-white',
      };
    case 'Sumatif Harian':
    default:
      return {
        label: examType || 'Sumatif Harian',
        badgeClass: 'bg-emerald-600 text-white',
      };
  }
}

function getQuestionTypeTheme(type: LmsQuestionType) {
  switch (type) {
    case 'pg_kompleks':
      return {
        card: 'bg-gradient-to-br from-violet-50/80 via-white to-indigo-50/55 border-violet-200',
        numberBadge: 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white',
        chip: 'bg-violet-100 text-violet-900 border-violet-300',
        button: 'bg-violet-50 border-violet-300 text-violet-900 hover:bg-violet-100',
      };
    case 'menjodohkan':
      return {
        card: 'bg-gradient-to-br from-teal-50/80 via-white to-cyan-50/55 border-teal-200',
        numberBadge: 'bg-gradient-to-br from-teal-600 to-cyan-600 text-white',
        chip: 'bg-teal-100 text-teal-900 border-teal-300',
        button: 'bg-teal-50 border-teal-300 text-teal-900 hover:bg-teal-100',
      };
    case 'salah_benar':
      return {
        card: 'bg-gradient-to-br from-amber-50/80 via-white to-orange-50/55 border-amber-200',
        numberBadge: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white',
        chip: 'bg-amber-100 text-amber-900 border-amber-300',
        button: 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100',
      };
    case 'isian_singkat':
      return {
        card: 'bg-gradient-to-br from-rose-50/80 via-white to-pink-50/55 border-rose-200',
        numberBadge: 'bg-gradient-to-br from-rose-600 to-pink-600 text-white',
        chip: 'bg-rose-100 text-rose-900 border-rose-300',
        button: 'bg-rose-50 border-rose-300 text-rose-900 hover:bg-rose-100',
      };
    case 'pg':
    default:
      return {
        card: 'bg-gradient-to-br from-sky-50/80 via-white to-blue-50/55 border-sky-200',
        numberBadge: 'bg-gradient-to-br from-sky-600 to-blue-600 text-white',
        chip: 'bg-sky-100 text-sky-900 border-sky-300',
        button: 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100',
      };
  }
}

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

  // Filters & confirmations
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [examTypeFilter, setExamTypeFilter] = useState<'all' | LmsExamType>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(null);
  const [confirmResetSubId, setConfirmResetSubId] = useState<string | null>(null);
  const [resultsExam, setResultsExam] = useState<LmsExamRecord | null>(null);

  // Student filters
  const [studentFilter, setStudentFilter] = useState<'all' | 'todo' | 'done'>('all');

  // Exam Builder State (Teacher)
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState("Al-Qur'an Hadis");
  const [examType, setExamType] = useState<LmsExamType>('Sumatif Harian');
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
      if (teacherStatusFilter === 'published' && !e.isPublished) return false;
      if (teacherStatusFilter === 'draft' && e.isPublished) return false;
      const effectiveType: LmsExamType = e.examType || 'Sumatif Harian';
      if (examTypeFilter !== 'all' && effectiveType !== examTypeFilter) return false;
      if (subjectFilter !== 'all' && normalizeKurikulumMerdekaSubject(e.subject) !== subjectFilter) {
        return false;
      }
      return true;
    });
  }, [exams, teacherStatusFilter, examTypeFilter, subjectFilter]);

  const filteredStudentExams = useMemo(() => {
    return studentExams.filter((exam) => {
      const done = studentSubmissionByExamId.has(exam.id);
      if (studentFilter === 'todo' && done) return false;
      if (studentFilter === 'done' && !done) return false;
      const effectiveType: LmsExamType = exam.examType || 'Sumatif Harian';
      if (examTypeFilter !== 'all' && effectiveType !== examTypeFilter) return false;
      if (subjectFilter !== 'all' && normalizeKurikulumMerdekaSubject(exam.subject) !== subjectFilter) {
        return false;
      }
      return true;
    });
  }, [studentExams, studentSubmissionByExamId, studentFilter, examTypeFilter, subjectFilter]);

  const teacherStats = useMemo(() => {
    const total = exams.length;
    const published = exams.filter((e) => e.isPublished).length;
    const tkaCount = exams.filter(
      (e) => e.examType === 'TKA' || e.examType === 'Try Out TKA'
    ).length;
    const totalSubmissions = submissions.length;
    return { total, published, tkaCount, totalSubmissions };
  }, [exams, submissions]);

  const studentStats = useMemo(() => {
    const total = studentExams.length;
    const tkaCount = studentExams.filter(
      (e) => e.examType === 'TKA' || e.examType === 'Try Out TKA'
    ).length;
    const completedSubs = studentExams
      .map((e) => studentSubmissionByExamId.get(e.id))
      .filter((s): s is LmsExamSubmissionRecord => Boolean(s));
    const avg =
      completedSubs.length > 0
        ? Math.round(
            completedSubs.reduce((sum, s) => sum + s.score, 0) / completedSubs.length
          )
        : 0;
    return { total, done: completedSubs.length, tkaCount, avg };
  }, [studentExams, studentSubmissionByExamId]);

  const availableSubjectsForFilter = useMemo(() => {
    const set = new Set<string>(KURIKULUM_MERDEKA_SUBJECTS.map((s) => s.value));
    exams.forEach((e) => {
      if (e.subject) set.add(normalizeKurikulumMerdekaSubject(e.subject));
    });
    return Array.from(set);
  }, [exams]);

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
        err instanceof Error ? err.message : 'Gagal mengumpulkan jawaban ujian CBT.'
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
    setExamType('Sumatif Harian');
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
    setSubject(normalizeKurikulumMerdekaSubject(exam.subject));
    setExamType(exam.examType || 'Sumatif Harian');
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
      const msg = err instanceof Error ? err.message : 'Gagal menyiapkan format Excel soal CBT.';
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
        const cleanPairs = q.matchingPairs
          .map((p) => ({
            left: p.left.trim(),
            right: p.right.trim(),
          }))
          .filter((p) => p.left && p.right);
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
          examType,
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
        setFeedback(`Ujian CBT "${title}" berhasil diperbarui.`);
      } else {
        await createLmsExam({
          title,
          subject,
          examType,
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
        setFeedback(`Ujian CBT baru "${title}" (${examType}) berhasil dibuat dan disimpan.`);
      }
      setScreen('list');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menyimpan Ujian CBT.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePublish = async (exam: LmsExamRecord) => {
    try {
      await updateLmsExam(exam.id, { isPublished: !exam.isPublished });
      setFeedback(
        exam.isPublished
          ? `Ujian CBT "${exam.title}" dialihkan ke draf (tidak tampil untuk siswa).`
          : `Ujian CBT "${exam.title}" berhasil dipublikasikan!`
      );
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal mengubah status publikasi.');
    }
  };

  const handleDeleteExam = async (examId: string) => {
    try {
      await deleteLmsExam(examId);
      setConfirmDeleteExamId(null);
      setFeedback('Ujian CBT berhasil dihapus.');
    } catch (err) {
      setErrorFeedback(err instanceof Error ? err.message : 'Gagal menghapus Ujian CBT.');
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

    try {
      if (document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {}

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

  const builderSubjectTheme = useMemo(() => getSubjectTheme(subject), [subject]);

  return (
    <div className="space-y-6">
      {/* Toast Feedbacks */}
      {feedback && (
        <div className="p-4 rounded-xl border border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50 text-emerald-950 flex items-center justify-between gap-3 text-sm font-medium shadow-xs">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-emerald-800 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorFeedback && (
        <div className="p-4 rounded-xl border border-rose-300 bg-gradient-to-r from-rose-50 to-red-50 text-rose-900 flex items-center justify-between gap-3 text-sm font-medium shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{errorFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorFeedback(null)}
            className="text-rose-700 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Screen 1: Exam List */}
      {screen === 'list' && (
        <div className="space-y-6">
          {/* Colorful Hero Header */}
          <div className="bg-gradient-to-r from-emerald-700 via-teal-600 to-indigo-700 text-white rounded-2xl p-6 sm:p-8 border border-teal-400/30 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative overflow-hidden">
            <div className="absolute -top-10 -right-10 w-64 h-64 bg-fuchsia-400/20 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-12 left-1/3 w-56 h-56 bg-amber-300/15 rounded-full blur-3xl pointer-events-none" />

            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-white/15 border border-white/25 text-amber-200 text-xs font-bold mb-2 shadow-xs">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Kurikulum Merdeka · IPAS &amp; TKA Terintegrasi</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-0.5 tracking-tight">
                Ujian CBT &amp; TKA Madrasah
              </h1>
              <p className="text-xs sm:text-sm text-teal-50/95 mt-1.5 max-w-2xl leading-relaxed">
                {isTeacherMode
                  ? 'Kelola Ujian CBT, Sumatif Harian, STS/SAS, dan Tes Kemampuan Akademik (TKA) sesuai Kurikulum Merdeka dengan IPAS terpadu dan rekap nilai otomatis.'
                  : `Ruang Ujian CBT & TKA Kurikulum Merdeka. Selamat mengerjakan, ${
                      linkedStudent?.fullName || profile?.displayName || 'Siswa'
                    }.`}
              </p>
            </div>

            {isTeacherMode && (
              <div className="relative z-10 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={handleDownloadExcelTemplate}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-xs font-semibold text-white disabled:opacity-60 transition-colors cursor-pointer backdrop-blur-xs"
                  title="Unduh format Excel (.xlsx) untuk unggah soal CBT secara massal"
                >
                  <Download className="w-4 h-4 text-amber-200" />
                  <span>{downloadingTemplate ? 'Menyiapkan Excel...' : 'Unduh Format Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 text-slate-950 text-xs font-bold transition-all shadow-md cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Buat Ujian CBT Baru</span>
                </button>
              </div>
            )}
          </div>

          {/* Colorful KPI Summary Row (Teacher) */}
          {isTeacherMode && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 sm:p-5 rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-teal-50 shadow-xs">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-emerald-800">Total Paket CBT</p>
                  <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <Layers className="w-4 h-4" />
                  </span>
                </div>
                <p className="font-mono tabular-nums text-2xl font-bold text-emerald-950 mt-2">
                  {teacherStats.total}
                </p>
                <p className="text-[11px] text-emerald-700 mt-0.5">Paket soal terdaftar</p>
              </div>

              <div className="p-4 sm:p-5 rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50 via-white to-blue-50 shadow-xs">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-sky-800">Ujian Aktif / Terbit</p>
                  <span className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shadow-xs">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                </div>
                <p className="font-mono tabular-nums text-2xl font-bold text-sky-950 mt-2">
                  {teacherStats.published}
                </p>
                <p className="text-[11px] text-sky-700 mt-0.5">Siap dikerjakan siswa</p>
              </div>

              <div className="p-4 sm:p-5 rounded-xl border border-fuchsia-200 bg-gradient-to-br from-fuchsia-50 via-white to-violet-50 shadow-xs">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-fuchsia-800">Paket TKA &amp; Try Out</p>
                  <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-fuchsia-600 to-violet-600 text-white flex items-center justify-center shadow-xs">
                    <Trophy className="w-4 h-4" />
                  </span>
                </div>
                <p className="font-mono tabular-nums text-2xl font-bold text-fuchsia-950 mt-2">
                  {teacherStats.tkaCount}
                </p>
                <p className="text-[11px] text-fuchsia-700 mt-0.5">Tes Kemampuan Akademik</p>
              </div>

              <div className="p-4 sm:p-5 rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 shadow-xs">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-amber-800">Total Pengerjaan</p>
                  <span className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shadow-xs">
                    <BarChart3 className="w-4 h-4" />
                  </span>
                </div>
                <p className="font-mono tabular-nums text-2xl font-bold text-amber-950 mt-2">
                  {teacherStats.totalSubmissions}
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">Jawaban siswa masuk</p>
              </div>
            </div>
          )}

          {/* Colorful Student Overview Cards */}
          {isStudentMode && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 sm:p-5 rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-sky-50 shadow-xs">
                <p className="text-xs font-semibold text-indigo-800">Total Ujian CBT</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-indigo-950 mt-1.5">
                  {studentStats.total}
                </p>
                <p className="text-[11px] text-indigo-700 mt-0.5">Jadwal ujian kelas Anda</p>
              </div>
              <div className="p-4 sm:p-5 rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-teal-50 shadow-xs">
                <p className="text-xs font-semibold text-emerald-800">Sudah Dikerjakan</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-emerald-950 mt-1.5">
                  {studentStats.done}
                </p>
                <p className="text-[11px] text-emerald-700 mt-0.5">Ujian selesai dikumpulkan</p>
              </div>
              <div className="p-4 sm:p-5 rounded-xl border border-fuchsia-200 bg-gradient-to-br from-fuchsia-50 via-white to-violet-50 shadow-xs">
                <p className="text-xs font-semibold text-fuchsia-800">Paket TKA Tersedia</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-fuchsia-950 mt-1.5">
                  {studentStats.tkaCount}
                </p>
                <p className="text-[11px] text-fuchsia-700 mt-0.5">Tes Kemampuan Akademik</p>
              </div>
              <div className="p-4 sm:p-5 rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 shadow-xs">
                <p className="text-xs font-semibold text-amber-800">Rata-rata Nilai Anda</p>
                <p className="font-mono tabular-nums text-2xl font-bold text-amber-950 mt-1.5">
                  {studentStats.done > 0 ? studentStats.avg : '-'}
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">Skala nilai 0–100</p>
              </div>
            </div>
          )}

          {/* Colorful Filter Bar */}
          <div className="p-4 rounded-xl border border-teal-200/80 bg-gradient-to-r from-emerald-50/70 via-sky-50/60 to-violet-50/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {isTeacherMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => setTeacherStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      teacherStatusFilter === 'all'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    Semua ({exams.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherStatusFilter('published')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      teacherStatusFilter === 'published'
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'bg-white text-sky-900 border border-sky-200 hover:bg-sky-50'
                    }`}
                  >
                    Terbit ({exams.filter((e) => e.isPublished).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherStatusFilter('draft')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      teacherStatusFilter === 'draft'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white text-amber-900 border border-amber-200 hover:bg-amber-50'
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
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      studentFilter === 'all'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-white text-indigo-900 border border-indigo-200 hover:bg-indigo-50'
                    }`}
                  >
                    Semua Ujian ({studentExams.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentFilter('todo')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      studentFilter === 'todo'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white text-amber-900 border border-amber-200 hover:bg-amber-50'
                    }`}
                  >
                    Belum Dikerjakan (
                    {studentExams.filter((e) => !studentSubmissionByExamId.has(e.id)).length}
                    )
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentFilter('done')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      studentFilter === 'done'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    Sudah Selesai (
                    {studentExams.filter((e) => studentSubmissionByExamId.has(e.id)).length}
                    )
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filter Jenis Ujian"
                value={examTypeFilter}
                onChange={(e) => setExamTypeFilter(e.target.value as 'all' | LmsExamType)}
                className="px-3 py-1.5 rounded-lg border border-fuchsia-300 bg-white text-xs font-semibold text-fuchsia-950 focus:outline-none focus:border-fuchsia-500"
              >
                <option value="all">Semua Jenis Ujian</option>
                {EXAM_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.shortLabel}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter Mata Pelajaran"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-teal-300 bg-white text-xs font-semibold text-teal-950 focus:outline-none focus:border-teal-500"
              >
                <option value="all">Semua Mapel (Kurikulum Merdeka)</option>
                {availableSubjectsForFilter.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>

              <span className="text-xs font-semibold text-teal-900 bg-white/80 px-2.5 py-1.5 rounded-lg border border-teal-200">
                {isTeacherMode ? filteredTeacherExams.length : filteredStudentExams.length} paket
              </span>
            </div>
          </div>

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {isTeacherMode && filteredTeacherExams.length === 0 && (
              <div className="col-span-full p-12 text-center rounded-2xl border-2 border-dashed border-teal-300 bg-gradient-to-br from-emerald-50/70 via-white to-sky-50/70">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center mx-auto mb-3 shadow-sm">
                  <FileText className="w-6 h-6" />
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Belum Ada Paket Ujian CBT yang Cocok
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto mt-1 mb-4">
                  Klik tombol &ldquo;Buat Ujian CBT Baru&rdquo; atau unggah file Excel untuk membuat soal Sumatif, STS, SAS, maupun TKA Kurikulum Merdeka.
                </p>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold shadow-sm cursor-pointer hover:from-emerald-700 hover:to-teal-700"
                >
                  <Plus className="w-4 h-4 text-amber-200" />
                  <span>Mulai Buat Ujian CBT</span>
                </button>
              </div>
            )}

            {isTeacherMode &&
              filteredTeacherExams.map((exam) => {
                const examSubs = submissions.filter((s) => s.examId === exam.id);
                const isConfirmingDelete = confirmDeleteExamId === exam.id;
                const typeSummary = summarizeExamQuestionTypes(exam.questions);
                const displaySubject = normalizeKurikulumMerdekaSubject(exam.subject);
                const theme = getSubjectTheme(displaySubject);
                const examTypeMeta = getExamTypeTheme(exam.examType);

                return (
                  <div
                    key={exam.id}
                    className={`${theme.cardBg} border ${theme.cardBorder} rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md transition-all`}
                  >
                    <div className={`h-2 w-full bg-gradient-to-r ${theme.headerStrip}`} />

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${examTypeMeta.badgeClass}`}>
                              {examTypeMeta.label}
                            </span>
                            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md ${theme.badge}`}>
                              {displaySubject}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {exam.randomizeQuestions && (
                              <span
                                className="text-[10px] font-semibold text-indigo-800 bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 rounded flex items-center gap-1"
                                title="Soal diacak untuk tiap siswa"
                              >
                                <Shuffle className="w-3 h-3" />
                                <span>Acak</span>
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                                exam.isPublished
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-amber-100 text-amber-800 border border-amber-300'
                              }`}
                            >
                              {exam.isPublished ? 'Terbit' : 'Draf'}
                            </span>
                          </div>
                        </div>

                        <div>
                          <h3 className="font-display text-base font-bold text-slate-900 line-clamp-2">
                            {exam.title}
                          </h3>
                          <p className="text-xs text-slate-600 mt-1">
                            {exam.className} · Oleh {exam.createdByName}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className={`p-2 rounded-lg border ${theme.metricBg}`}>
                            <p className="text-[10px] font-medium text-slate-600">Soal</p>
                            <p className={`font-mono tabular-nums font-bold mt-0.5 ${theme.metricAccent}`}>
                              {exam.questions.length}
                            </p>
                          </div>
                          <div className={`p-2 rounded-lg border ${theme.metricBg}`}>
                            <p className="text-[10px] font-medium text-slate-600">Durasi</p>
                            <p className={`font-mono tabular-nums font-bold mt-0.5 ${theme.metricAccent}`}>
                              {exam.durationMinutes}m
                            </p>
                          </div>
                          <div className={`p-2 rounded-lg border ${theme.metricBg}`}>
                            <p className="text-[10px] font-medium text-slate-600">KKM</p>
                            <p className={`font-mono tabular-nums font-bold mt-0.5 ${theme.metricAccent}`}>
                              {exam.passingScore}
                            </p>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-600 leading-tight">
                          <strong className="font-semibold text-slate-800">Komposisi:</strong> {typeSummary}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-200/70 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setResultsExam(exam);
                              setScreen('results');
                            }}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${theme.softBtn}`}
                            title="Lihat hasil nilai siswa & analisis butir soal"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                            <span>Hasil ({examSubs.length})</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTogglePublish(exam)}
                            className="p-1.5 rounded-lg border border-sky-200 bg-white text-sky-700 hover:bg-sky-50 cursor-pointer"
                            title={exam.isPublished ? 'Tarik ke draf' : 'Publikasikan'}
                          >
                            {exam.isPublished ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5 text-emerald-700" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditForm(exam)}
                            className="p-1.5 rounded-lg border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                            title="Edit ujian CBT"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1 text-xs">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteExamId(null)}
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteExam(exam.id)}
                              className="px-2 py-1 rounded bg-rose-600 text-white font-semibold cursor-pointer"
                            >
                              Hapus
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExamId(exam.id)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                            title="Hapus ujian CBT"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

            {isStudentMode && filteredStudentExams.length === 0 && (
              <div className="col-span-full p-12 text-center rounded-2xl border-2 border-dashed border-indigo-300 bg-gradient-to-br from-indigo-50/70 via-white to-teal-50/70">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center mx-auto mb-3 shadow-sm">
                  <BookOpen className="w-6 h-6" />
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Belum Ada Ujian CBT yang Cocok
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Saat ini belum ada jadwal Ujian CBT atau TKA yang aktif untuk filter tersebut.
                </p>
              </div>
            )}

            {isStudentMode &&
              filteredStudentExams.map((exam) => {
                const mySub = studentSubmissionByExamId.get(exam.id);
                const passed = mySub ? mySub.score >= exam.passingScore : false;
                const typeSummary = summarizeExamQuestionTypes(exam.questions);
                const displaySubject = normalizeKurikulumMerdekaSubject(exam.subject);
                const theme = getSubjectTheme(displaySubject);
                const examTypeMeta = getExamTypeTheme(exam.examType);

                return (
                  <div
                    key={exam.id}
                    className={`${theme.cardBg} border ${theme.cardBorder} rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md transition-all`}
                  >
                    <div className={`h-2 w-full bg-gradient-to-r ${theme.headerStrip}`} />

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${examTypeMeta.badgeClass}`}>
                              {examTypeMeta.label}
                            </span>
                            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md ${theme.badge}`}>
                              {displaySubject}
                            </span>
                          </div>
                          {mySub ? (
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                                passed
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-rose-100 text-rose-800 border border-rose-300'
                              }`}
                            >
                              Nilai: {mySub.score} ({passed ? 'Lulus' : 'Remidi'})
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded">
                              Siap Dikerjakan
                            </span>
                          )}
                        </div>

                        <div>
                          <h3 className="font-display text-base font-bold text-slate-900 line-clamp-2">
                            {exam.title}
                          </h3>
                          <p className="text-xs text-slate-600 mt-1">
                            {exam.className} · Pengampu: {exam.createdByName}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className={`p-2 rounded-lg border ${theme.metricBg}`}>
                            <p className="text-[10px] font-medium text-slate-600">Soal</p>
                            <p className={`font-mono tabular-nums font-bold mt-0.5 ${theme.metricAccent}`}>
                              {exam.questions.length}
                            </p>
                          </div>
                          <div className={`p-2 rounded-lg border ${theme.metricBg}`}>
                            <p className="text-[10px] font-medium text-slate-600">Waktu</p>
                            <p className={`font-mono tabular-nums font-bold mt-0.5 ${theme.metricAccent}`}>
                              {exam.durationMinutes}m
                            </p>
                          </div>
                          <div className={`p-2 rounded-lg border ${theme.metricBg}`}>
                            <p className="text-[10px] font-medium text-slate-600">KKM</p>
                            <p className={`font-mono tabular-nums font-bold mt-0.5 ${theme.metricAccent}`}>
                              {exam.passingScore}
                            </p>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-600 leading-tight">
                          <strong className="font-semibold text-slate-800">Bentuk Soal:</strong> {typeSummary}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-200/70">
                        {mySub ? (
                          <button
                            type="button"
                            onClick={() => handleOpenReview(exam, mySub)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${theme.softBtn}`}
                          >
                            <Award className="w-4 h-4" />
                            <span>Lihat Hasil &amp; Pembahasan</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenBriefing(exam)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer shadow-sm transition-all ${theme.actionBtn}`}
                          >
                            <PlayIcon className="w-3.5 h-3.5 text-amber-200" />
                            <span>Mulai Kerjakan Ujian CBT</span>
                          </button>
                        )}
                      </div>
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
          <div className="bg-gradient-to-br from-white via-teal-50/40 to-indigo-50/50 border border-teal-200 rounded-2xl overflow-hidden shadow-sm">
            <div className={`h-2 w-full bg-gradient-to-r ${builderSubjectTheme.headerStrip}`} />

            <div className="p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-teal-200/70">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-md bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-[11px] font-bold mb-1">
                    Penyusun Soal Ujian CBT &amp; TKA
                  </span>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {editingExamId ? 'Edit Paket Ujian CBT' : 'Buat Paket Ujian CBT Baru'}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUploadPanelOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-300 bg-indigo-50 text-xs font-bold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Upload Soal (Excel/JSON)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreen('list')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Kembali</span>
                  </button>
                </div>
              </div>

              {/* Basic Info */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-6 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">
                    Judul Ujian CBT <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Try Out TKA Literasi & Numerasi / Sumatif IPAS Bab 3"
                    className="w-full px-3.5 py-2 rounded-xl border border-teal-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="md:col-span-3 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">
                    Jenis Ujian <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={examType}
                    onChange={(e) => setExamType(e.target.value as LmsExamType)}
                    className="w-full px-3 py-2 rounded-xl border border-fuchsia-300 bg-fuchsia-50/40 text-sm font-semibold text-fuchsia-950 focus:outline-none focus:border-fuchsia-600"
                  >
                    {EXAM_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">
                    Mata Pelajaran (Kurikulum Merdeka) <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-teal-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                  >
                    {KURIKULUM_MERDEKA_SUBJECTS.map((subj) => (
                      <option key={subj.value} value={subj.value}>
                        {subj.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">Target Kelas</label>
                  <select
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-sky-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-sky-600"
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
                  <label className="block text-xs font-bold text-slate-800">
                    Durasi Pengerjaan (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    required
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3.5 py-2 rounded-xl border border-indigo-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="md:col-span-2 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">
                    KKM / Batas Lulus
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={passingScore}
                    onChange={(e) => setPassingScore(Number(e.target.value))}
                    className="w-full px-3.5 py-2 rounded-xl border border-amber-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:border-amber-600"
                  />
                </div>

                <div className="md:col-span-4 flex flex-col justify-end">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-emerald-300 bg-emerald-50/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPublished}
                      onChange={(e) => setIsPublished(e.target.checked)}
                      className="rounded text-emerald-600 focus:ring-emerald-600 w-4 h-4 cursor-pointer"
                    />
                    <div>
                      <p className="text-xs font-bold text-emerald-950">Publikasikan Sekarang</p>
                      <p className="text-[11px] text-emerald-800">
                        Langsung tampil untuk siswa di kelas target.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {/* Anti-Cheat & Randomization Options */}
              <div className="p-4 rounded-xl border border-violet-200 bg-gradient-to-r from-violet-50/80 via-indigo-50/70 to-sky-50/80 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-violet-700" />
                  <h4 className="text-xs font-bold text-violet-950 uppercase tracking-wide">
                    Pengaturan Integritas &amp; Pengacakan CBT
                  </h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-violet-200 bg-white/90 cursor-pointer hover:border-violet-400 transition-colors">
                    <input
                      type="checkbox"
                      checked={randomizeQuestions}
                      onChange={(e) => setRandomizeQuestions(e.target.checked)}
                      className="rounded text-violet-600 focus:ring-violet-600 w-4 h-4 mt-0.5 cursor-pointer"
                    />
                    <div>
                      <p className="font-bold text-slate-900 flex items-center gap-1.5">
                        <Shuffle className="w-3.5 h-3.5 text-violet-600" />
                        <span>Acak Urutan Soal</span>
                      </p>
                      <p className="text-slate-600 text-[11px] mt-0.5">
                        Setiap siswa menerima susunan nomor soal berbeda untuk mencegah mencontek.
                      </p>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-indigo-200 bg-white/90 cursor-pointer hover:border-indigo-400 transition-colors">
                    <input
                      type="checkbox"
                      checked={randomizeOptions}
                      onChange={(e) => setRandomizeOptions(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-600 w-4 h-4 mt-0.5 cursor-pointer"
                    />
                    <div>
                      <p className="font-bold text-slate-900 flex items-center gap-1.5">
                        <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Acak Opsi Pilihan Ganda</span>
                      </p>
                      <p className="text-slate-600 text-[11px] mt-0.5">
                        Pilihan A, B, C, D diacak otomatis per siswa (kunci jawaban tetap akurat).
                      </p>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Questions Section */}
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50/70 via-white to-fuchsia-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Daftar Butir Soal ({questions.length})
                </h3>
                <p className="text-xs text-slate-600">
                  Total bobot: <span className="font-mono font-bold text-indigo-700">{totalDraftPoints} poin</span>. Nilai akhir dihitung proporsional skala 100.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddQuestion('pg')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 text-xs font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-sky-700" />
                  <span>Tambah PG</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('pg_kompleks')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-violet-300 bg-violet-50 text-xs font-bold text-violet-900 hover:bg-violet-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-violet-700" />
                  <span>PG Kompleks</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('menjodohkan')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50 text-xs font-bold text-teal-900 hover:bg-teal-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-teal-700" />
                  <span>Menjodohkan</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('salah_benar')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-700" />
                  <span>Salah/Benar</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('isian_singkat')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-xs font-bold text-rose-900 hover:bg-rose-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-rose-700" />
                  <span>Isian</span>
                </button>
              </div>
            </div>

            {/* Questions List */}
            <div className="space-y-4">
              {questions.map((q, qIdx) => {
                const qTheme = getQuestionTypeTheme(q.questionType);
                return (
                  <div
                    key={q.id}
                    className={`border rounded-2xl p-5 space-y-4 shadow-xs ${qTheme.card}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70">
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-bold text-xs shadow-xs ${qTheme.numberBadge}`}
                        >
                          {qIdx + 1}
                        </span>
                        <select
                          value={q.questionType}
                          onChange={(e) =>
                            handleChangeQuestionType(qIdx, e.target.value as LmsQuestionType)
                          }
                          className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${qTheme.chip}`}
                        >
                          <option value="pg">Pilihan Ganda (PG)</option>
                          <option value="pg_kompleks">Pilihan Ganda Kompleks</option>
                          <option value="menjodohkan">Menjodohkan</option>
                          <option value="salah_benar">Salah / Benar</option>
                          <option value="isian_singkat">Isian Singkat</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5 text-xs text-slate-700">
                          <span className="font-semibold">Bobot:</span>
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
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-center text-xs font-bold text-slate-900"
                          />
                          <span>poin</span>
                        </div>

                        {questions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(qIdx)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                            title="Hapus soal ini"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Question Text */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Teks Pertanyaan / Soal <span className="text-rose-600">*</span>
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
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    {/* Optional Image URL & Gallery Picker */}
                    <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-emerald-950 flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
                          <span>Lampiran Gambar Soal (Opsional)</span>
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setGalleryTargetQuestionIdx(qIdx)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-300 bg-white text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                          >
                            <ImageIcon className="w-3 h-3" />
                            <span>Sisipkan Ilustrasi</span>
                          </button>
                          {q.imageUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setQuestions((prev) =>
                                  prev.map((item, idx) => (idx === qIdx ? { ...item, imageUrl: '' } : item))
                                );
                              }}
                              className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
                            >
                              Hapus Gambar
                            </button>
                          )}
                        </div>
                      </div>
                      {q.imageUrl &&
                      (q.imageUrl.startsWith('data:image/') ||
                        q.imageUrl.toLowerCase().startsWith('lmsmedia:')) ? (
                        <div className="px-3 py-2 rounded-lg border border-emerald-200 bg-white text-[11px] font-medium text-emerald-800 flex items-center justify-between gap-2">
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
                          placeholder="Tempel tautan Google Drive / URL gambar HTTPS (opsional)"
                          className="w-full px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-600"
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
                              className="w-24 h-16 object-cover rounded-lg border border-emerald-300 bg-white"
                            />
                          </button>
                          <p className="text-[11px] text-emerald-900">
                            Ilustrasi soal terpasang. Klik gambar untuk memperbesar.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* 1. PG */}
                    {q.questionType === 'pg' && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-slate-800">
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
                                className="w-4 h-4 text-sky-600 focus:ring-sky-600 cursor-pointer"
                                title="Tandai sebagai kunci jawaban"
                              />
                              <span
                                className={`w-6 h-6 rounded-md flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                                  q.correctAnswer === optIdx
                                    ? 'bg-sky-600 text-white'
                                    : 'bg-sky-100 text-sky-900'
                                }`}
                              >
                                {String.fromCharCode(65 + optIdx)}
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
                                className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-sky-600"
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
                                  className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer"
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
                            className="text-xs text-sky-700 font-bold hover:underline cursor-pointer inline-flex items-center gap-1 pt-1"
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
                        <p className="text-xs font-bold text-slate-800">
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
                                  className="w-4 h-4 text-violet-600 rounded focus:ring-violet-600 cursor-pointer"
                                  title="Tandai sebagai kunci jawaban"
                                />
                                <span
                                  className={`w-6 h-6 rounded-md flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                                    isChecked
                                      ? 'bg-violet-600 text-white'
                                      : 'bg-violet-100 text-violet-900'
                                  }`}
                                >
                                  {String.fromCharCode(65 + optIdx)}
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
                                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-violet-600"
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
                                    className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer"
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
                            className="text-xs text-violet-700 font-bold hover:underline cursor-pointer inline-flex items-center gap-1 pt-1"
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
                        <p className="text-xs font-bold text-slate-800">
                          Pasangan Menjodohkan (Kiri = Pernyataan, Kanan = Pasangan Benar):
                        </p>
                        <div className="space-y-2">
                          {q.matchingPairs.map((pair, pIdx) => (
                            <div key={pIdx} className="grid grid-cols-12 gap-2 items-center">
                              <span className="col-span-1 font-mono text-xs font-bold text-teal-800 text-center">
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
                                  className="w-full px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-teal-600"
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
                                  className="w-full px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-teal-600"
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
                                    className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer"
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
                            className="text-xs text-teal-700 font-bold hover:underline cursor-pointer inline-flex items-center gap-1 pt-1"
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
                        <p className="text-xs font-bold text-slate-800">Kunci Jawaban Pernyataan:</p>
                        <div className="flex items-center gap-4">
                          {(['Benar', 'Salah'] as const).map((label, idx) => {
                            const active = q.correctAnswer === idx;
                            return (
                              <label
                                key={label}
                                className={`flex items-center gap-2 px-4 py-2 rounded-xl border cursor-pointer ${
                                  active
                                    ? idx === 0
                                      ? 'border-emerald-500 bg-emerald-100 text-emerald-900 font-bold'
                                      : 'border-rose-500 bg-rose-100 text-rose-900 font-bold'
                                    : 'border-slate-300 bg-white text-slate-700'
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
                                  className="w-4 h-4 text-amber-600 focus:ring-amber-600"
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
                        <label className="block text-xs font-bold text-slate-800">
                          Kunci Jawaban yang Diterima (Pisahkan variasi dengan tanda &ldquo;|&rdquo;)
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
                          placeholder="Contoh: Fotosintesis | fotosintesa"
                          className="w-full px-3 py-2 rounded-xl border border-rose-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                        />
                        <p className="text-[11px] text-slate-600">
                          Sistem tidak membedakan huruf besar dan kecil saat mencocokkan jawaban siswa.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-teal-200/70">
            <button
              type="button"
              onClick={() => setScreen('list')}
              className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold hover:from-emerald-700 hover:to-teal-700 cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {submitting ? 'Menyimpan...' : editingExamId ? 'Simpan Perubahan Ujian CBT' : 'Simpan & Terbitkan Ujian CBT'}
            </button>
          </div>
        </form>
      )}

      {/* Upload Soal Modal */}
      {uploadPanelOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-5 border border-teal-200 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-teal-100">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Unggah Soal Ujian CBT dari Excel atau JSON
                </h3>
                <p className="text-xs text-slate-600">
                  Mendukung format .xlsx, .xls, .csv, dan .json dengan berbagai jenis soal Kurikulum Merdeka.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadPanelOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 rounded-xl border-2 border-dashed border-teal-300 bg-gradient-to-br from-teal-50/70 via-white to-sky-50/70 text-center space-y-3">
              <Upload className="w-8 h-8 text-teal-700 mx-auto" />
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Pilih file soal dari perangkat Anda
                </p>
                <p className="text-[11px] text-slate-600">
                  Format .xlsx (mendukung gambar tertempel di Excel), .xls, .csv, .json (maks. 8 MB)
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
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <label
                  htmlFor="lms-file-input"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold hover:from-emerald-700 hover:to-teal-700 cursor-pointer shadow-xs"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Pilih File</span>
                </label>
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={handleDownloadExcelTemplate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-teal-300 bg-white text-xs font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-60 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-teal-700" />
                  <span>{downloadingTemplate ? 'Menyiapkan Excel...' : 'Unduh Format Excel'}</span>
                </button>
              </div>
            </div>

            {uploadParsing && (
              <p className="text-xs text-center text-teal-800 font-semibold animate-pulse">
                Sedang memproses butir soal &amp; mengekstrak lampiran file...
              </p>
            )}

            {uploadError && (
              <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{uploadError}</span>
              </div>
            )}

            {uploadResult && (
              <div className="space-y-3 p-4 rounded-xl border border-emerald-200 bg-emerald-50/50">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">Hasil Pembacaan File:</span>
                  <span className="font-mono text-emerald-700 font-bold">
                    {uploadResult.validQuestions.length} Soal Valid
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-2 text-center text-[11px]">
                  <div className="p-2 rounded-lg bg-sky-50 border border-sky-200">
                    <p className="text-sky-800 font-medium">PG</p>
                    <p className="font-mono font-bold text-sky-950 mt-0.5">
                      {uploadResult.typeCounts.pg}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-violet-50 border border-violet-200">
                    <p className="text-violet-800 font-medium">PGK</p>
                    <p className="font-mono font-bold text-violet-950 mt-0.5">
                      {uploadResult.typeCounts.pg_kompleks}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-teal-50 border border-teal-200">
                    <p className="text-teal-800 font-medium">Jodoh</p>
                    <p className="font-mono font-bold text-teal-950 mt-0.5">
                      {uploadResult.typeCounts.menjodohkan}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-amber-50 border border-amber-200">
                    <p className="text-amber-800 font-medium">S/B</p>
                    <p className="font-mono font-bold text-amber-950 mt-0.5">
                      {uploadResult.typeCounts.salah_benar}
                    </p>
                  </div>
                  <div className="p-2 rounded-lg bg-rose-50 border border-rose-200">
                    <p className="text-rose-800 font-medium">Isian</p>
                    <p className="font-mono font-bold text-rose-950 mt-0.5">
                      {uploadResult.typeCounts.isian_singkat}
                    </p>
                  </div>
                </div>

                {uploadResult.validQuestions.some((q) => Boolean(q.imageUrl)) && (
                  <div className="p-2.5 rounded-lg border border-emerald-200 bg-white text-xs text-emerald-900 space-y-2">
                    <p className="font-semibold">
                      {uploadResult.validQuestions.filter((q) => Boolean(q.imageUrl)).length} soal memiliki gambar terlampir:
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

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-emerald-200">
                  <button
                    type="button"
                    onClick={() => applyUploadedQuestions('append')}
                    className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                  >
                    Tambahkan ke Soal Saat Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => applyUploadedQuestions('replace')}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                  >
                    Gantikan Semua Soal
                  </button>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">
                  Kode Ilustrasi Opsional untuk Kolom Gambar Excel
                </p>
                <span className="text-[11px] text-slate-500">Klik untuk menyalin kode</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {LMS_PRESET_IMAGES.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => handleCopyPresetCode(img.id)}
                    className="flex items-center gap-2 p-2 rounded-lg border border-teal-200 bg-teal-50/40 hover:border-teal-400 text-left cursor-pointer"
                  >
                    <img
                      src={img.src}
                      alt={img.title}
                      className="w-10 h-8 rounded object-cover border border-teal-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-bold text-teal-800 truncate">
                        {copiedPresetId === img.id ? 'Tersalin!' : img.id}
                      </p>
                      <p className="text-[10px] text-slate-600 truncate">{img.title}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Question Illustration Picker */}
      {galleryTargetQuestionIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setGalleryTargetQuestionIdx(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-5 border border-teal-200 shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-teal-100">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Pilih Ilustrasi untuk Soal Nomor {galleryTargetQuestionIdx + 1}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Klik salah satu ilustrasi di bawah untuk menyematkannya ke soal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryTargetQuestionIdx(null)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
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
                        ? 'border-emerald-600 ring-2 ring-emerald-500/30 bg-emerald-50/70'
                        : 'border-teal-200 bg-teal-50/30 hover:border-teal-400'
                    }`}
                  >
                    <div className="aspect-[4/3] w-full bg-white border-b border-teal-100 overflow-hidden">
                      <img
                        src={img.src}
                        alt={img.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-3 space-y-1 flex-1">
                      <p className="text-[11px] font-bold text-teal-800">{img.subject}</p>
                      <p className="text-xs font-bold text-slate-900">{img.title}</p>
                      <p className="text-[11px] text-slate-600 line-clamp-2">{img.description}</p>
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
      {screen === 'briefing' && activeExam && (() => {
        const displaySubject = normalizeKurikulumMerdekaSubject(activeExam.subject);
        const theme = getSubjectTheme(displaySubject);
        const examTypeMeta = getExamTypeTheme(activeExam.examType);
        return (
          <div className={`${theme.cardBg} max-w-2xl mx-auto border ${theme.cardBorder} rounded-2xl overflow-hidden shadow-md`}>
            <div className={`h-2.5 w-full bg-gradient-to-r ${theme.headerStrip}`} />

            <div className="p-6 sm:p-8 space-y-6">
              <div className="text-center space-y-2 pb-5 border-b border-slate-200/70">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span className={`px-3 py-1 rounded-md text-xs font-bold ${examTypeMeta.badgeClass}`}>
                    {examTypeMeta.label}
                  </span>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold ${theme.badge}`}>
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{displaySubject}</span>
                  </span>
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900 pt-1">
                  {activeExam.title}
                </h2>
                <p className="text-xs text-slate-600">
                  {activeExam.className} · Pengampu: {activeExam.createdByName}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/70">
                  <p className="text-xs font-semibold text-indigo-800">Jumlah Soal</p>
                  <p className="font-mono text-xl font-bold text-indigo-950 mt-1">
                    {activeExam.questions.length}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70">
                  <p className="text-xs font-semibold text-emerald-800">Waktu</p>
                  <p className="font-mono text-xl font-bold text-emerald-950 mt-1">
                    {activeExam.durationMinutes}m
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70">
                  <p className="text-xs font-semibold text-amber-800">KKM</p>
                  <p className="font-mono text-xl font-bold text-amber-950 mt-1">
                    {activeExam.passingScore}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 space-y-2 text-xs text-amber-950">
                <p className="font-bold flex items-center gap-1.5 text-amber-900">
                  <ShieldAlert className="w-4 h-4 text-amber-700" />
                  <span>Tata Tertib &amp; Pengawasan Ujian CBT:</span>
                </p>
                <ul className="list-disc list-inside space-y-1 text-[11px] leading-relaxed">
                  <li>Pastikan koneksi internet stabil sebelum menekan tombol mulai.</li>
                  <li>
                    <strong>Sistem Anti-Curang Aktif:</strong> Dilarang berpindah tab browser atau meminimalkan layar. Batas toleransi adalah <strong>3 kali pelanggaran</strong>; melebihi batas ini ujian akan otomatis dikumpulkan.
                  </li>
                  <li>Gunakan tombol <strong>&ldquo;Tandai Ragu-Ragu&rdquo;</strong> berwarna kuning jika Anda belum yakin dengan jawaban.</li>
                  <li>Waktu ujian berjalan mundur dan jawaban tersimpan otomatis saat waktu berakhir.</li>
                </ul>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setScreen('list')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Batal &amp; Kembali</span>
                </button>
                <button
                  type="button"
                  onClick={handleBeginExam}
                  className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold cursor-pointer shadow-md ${theme.actionBtn}`}
                >
                  <Maximize2 className="w-4 h-4 text-amber-200" />
                  <span>Mulai Kerjakan Ujian CBT</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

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

  const displaySubject = normalizeKurikulumMerdekaSubject(exam.subject);
  const examTypeMeta = getExamTypeTheme(exam.examType);

  const shuffledMatchingRight = useMemo(() => {
    if (!question || question.questionType !== 'menjodohkan') return [];
    return getShuffledMatchingOptions(question.matchingPairs, `${exam.id}_${question.id}`);
  }, [exam.id, question]);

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
  const qTheme = getQuestionTypeTheme(question.questionType);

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
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl border-2 border-rose-500">
            <div className="w-14 h-14 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-rose-900">
                Peringatan Pindah Tab!
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Anda terdeteksi meninggalkan layar ujian CBT.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-medium">
              Pelanggaran ke-<strong>{tabSwitches}</strong> dari <strong>3</strong> batas maksimal. Jika mencapai 3 kali, ujian akan otomatis dikumpulkan dan nilai dibekukan.
            </div>
            <button
              type="button"
              onClick={onCloseTabWarning}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold hover:from-emerald-700 hover:to-teal-700 cursor-pointer"
            >
              Saya Mengerti &amp; Kembali Mengerjakan
            </button>
          </div>
        </div>
      )}

      {/* Colorful Exam Room Top Bar */}
      <div className="bg-gradient-to-r from-indigo-700 via-teal-700 to-emerald-700 border border-teal-400/30 rounded-2xl p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${examTypeMeta.badgeClass}`}>
              {examTypeMeta.label}
            </span>
            <p className="text-xs text-teal-100 font-medium">
              {displaySubject} · {studentName} ({studentClass})
            </p>
          </div>
          <h2 className="font-display text-lg font-bold text-white">{exam.title}</h2>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <p className="text-[11px] text-teal-100">Terjawab</p>
            <p className="font-mono tabular-nums text-sm font-bold text-white">
              {answeredCount} / {questions.length}
            </p>
          </div>
          <div
            className={`flex items-center gap-2.5 px-4 py-2 rounded-xl border ${
              isLowTime
                ? 'bg-rose-600/80 border-rose-300 text-white'
                : 'bg-white/15 border-white/25 text-amber-200'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <div className="text-right">
              <p className="text-[10px] opacity-90 leading-none">Sisa Waktu</p>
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
        <div className={`lg:col-span-8 border rounded-2xl p-6 space-y-5 shadow-xs ${qTheme.card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/70 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2.5 py-1 rounded-lg font-mono tabular-nums font-bold text-xs ${qTheme.numberBadge}`}>
                Soal {currentQuestionIdx + 1} / {questions.length}
              </span>
              <span className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] ${qTheme.chip}`}>
                {LMS_QUESTION_TYPE_LABELS[question.questionType]}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                Bobot: {question.points} poin
              </span>
              <button
                type="button"
                onClick={() => onToggleFlag(question.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                  isFlagged
                    ? 'bg-amber-200 border-amber-400 text-amber-950'
                    : 'bg-white border-amber-300 text-amber-900 hover:bg-amber-50'
                }`}
                title="Tandai jika Anda ragu-ragu dengan jawaban soal ini"
              >
                <Flag
                  className={`w-3.5 h-3.5 ${
                    isFlagged ? 'fill-amber-600 text-amber-700' : 'text-amber-600'
                  }`}
                />
                <span>{isFlagged ? 'Ragu-Ragu' : 'Tandai Ragu'}</span>
              </button>
            </div>
          </div>

          {/* Question Text */}
          <p className="text-base font-medium text-slate-900 leading-relaxed whitespace-pre-line">
            {question.questionText}
          </p>

          {/* Question Image if present */}
          {question.imageUrl && (
            <div className="rounded-xl border border-teal-200 bg-white p-2 max-w-lg">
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
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-all cursor-pointer flex items-center gap-3 ${
                      selected
                        ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white border-indigo-700 font-semibold shadow-sm'
                        : 'bg-white text-slate-900 border-sky-200 hover:bg-sky-50 hover:border-sky-400'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                        selected
                          ? 'bg-white/20 text-amber-200 border border-white/30'
                          : 'bg-sky-100 text-sky-900 border border-sky-200'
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
              <p className="text-xs font-semibold text-violet-900">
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
                      className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-all cursor-pointer flex items-center gap-3 ${
                        isChecked
                          ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white border-violet-700 font-semibold shadow-sm'
                          : 'bg-white text-slate-900 border-violet-200 hover:bg-violet-50 hover:border-violet-400'
                      }`}
                    >
                      {isChecked ? (
                        <CheckSquare className="w-5 h-5 text-amber-200 shrink-0" />
                      ) : (
                        <Square className="w-5 h-5 text-violet-400 shrink-0" />
                      )}
                      <span className="font-mono font-bold text-xs shrink-0">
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
              <p className="text-xs font-semibold text-teal-900">
                Pilih pasangan yang tepat di kolom kanan untuk setiap pernyataan di sebelah kiri:
              </p>
              <div className="space-y-2.5">
                {question.matchingPairs.map((pair, pIdx) => {
                  const currentPairs = Array.isArray(currentAns) ? (currentAns as string[]) : [];
                  const selectedRight = currentPairs[pIdx] || '';

                  return (
                    <div
                      key={pIdx}
                      className="p-3.5 rounded-xl border border-teal-200 bg-white grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                    >
                      <div className="sm:col-span-6 flex items-start gap-2.5 text-sm font-medium text-slate-900">
                        <span className="font-mono text-xs text-teal-700 font-bold mt-0.5 shrink-0">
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
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-semibold ${
                            selectedRight
                              ? 'border-teal-500 bg-teal-50 text-teal-950'
                              : 'border-slate-300 bg-slate-50 text-slate-700'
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
                    className={`px-5 py-4 rounded-xl border text-sm font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                      selected
                        ? optIdx === 0
                          ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-700 shadow-sm'
                          : 'bg-gradient-to-r from-rose-600 to-pink-600 text-white border-rose-700 shadow-sm'
                        : 'bg-white text-slate-900 border-amber-200 hover:bg-amber-50'
                    }`}
                  >
                    {selected && <Check className="w-4 h-4 text-amber-200" />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 5. Isian Singkat */}
          {question.questionType === 'isian_singkat' && (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-rose-900">
                Ketik jawaban singkat Anda:
              </label>
              <input
                type="text"
                maxLength={200}
                value={typeof currentAns === 'string' ? currentAns : ''}
                onChange={(e) => onChangeAnswer(question.id, e.target.value)}
                placeholder="Tulis jawaban di sini..."
                className="w-full px-4 py-3 rounded-xl border border-rose-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-rose-600"
              />
              <p className="text-[11px] text-slate-600">
                Huruf besar maupun huruf kecil tidak membedakan penilaian.
              </p>
            </div>
          )}

          {/* Bottom Bar: Prev / Next / Submit */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-200/70">
            <button
              type="button"
              disabled={currentQuestionIdx === 0}
              onClick={() => onSelectQuestion(currentQuestionIdx - 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Sebelumnya</span>
            </button>

            {currentQuestionIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => onSelectQuestion(currentQuestionIdx + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 text-white text-xs font-bold hover:from-indigo-700 hover:to-blue-700 cursor-pointer shadow-xs"
              >
                <span>Soal Berikutnya</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequestSubmit}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold hover:from-emerald-700 hover:to-teal-700 cursor-pointer disabled:opacity-60 shadow-xs"
              >
                <Send className="w-3.5 h-3.5 text-amber-200" />
                <span>Selesai &amp; Kumpulkan</span>
              </button>
            )}
          </div>
        </div>

        {/* Colorful Question Number Navigator + Submit Panel */}
        <div className="lg:col-span-4 bg-gradient-to-br from-indigo-50/80 via-white to-teal-50/80 border border-indigo-200 rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-indigo-950">
              Navigasi Nomor Soal
            </h3>
            <span className="text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
              {answeredCount}/{questions.length}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const isCurrent = idx === currentQuestionIdx;
              const isAnswered = isLmsQuestionAnswered(q, answers[q.id]);
              const qFlagged = flaggedQuestionIds.has(q.id);

              let badgeStyle = 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50';
              if (isCurrent) {
                badgeStyle = 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white border-indigo-700 ring-2 ring-indigo-300';
              } else if (qFlagged) {
                badgeStyle = 'bg-amber-200 text-amber-950 border-amber-400 font-bold';
              } else if (isAnswered) {
                badgeStyle = 'bg-emerald-500 text-white border-emerald-600';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectQuestion(idx)}
                  className={`h-10 rounded-xl font-mono tabular-nums text-xs font-bold border transition-colors cursor-pointer relative ${badgeStyle}`}
                >
                  <span>{idx + 1}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-emerald-500 border border-emerald-600" />
              Terjawab
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-200 border border-amber-400" />
              Ragu-Ragu
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-white border border-slate-300" />
              Belum
            </span>
          </div>

          <div className="pt-3 border-t border-indigo-200/70 space-y-3">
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
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-950 font-semibold cursor-pointer"
                  >
                    Periksa Lagi
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onConfirmSubmit}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer disabled:opacity-60"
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
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-xs font-bold hover:from-emerald-700 hover:to-teal-700 cursor-pointer disabled:opacity-60 shadow-sm"
              >
                <Send className="w-3.5 h-3.5 text-amber-200" />
                <span>Kumpulkan Jawaban Ujian CBT</span>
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
  const displaySubject = normalizeKurikulumMerdekaSubject(exam.subject);
  const examTypeMeta = getExamTypeTheme(exam.examType);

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
      <div className="bg-gradient-to-br from-white via-emerald-50/40 to-sky-50/50 border border-teal-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-teal-200/70">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${examTypeMeta.badgeClass}`}>
                {examTypeMeta.label}
              </span>
              <p className="text-xs font-bold text-teal-800 uppercase tracking-wide">
                {displaySubject} · {exam.className}
              </p>
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900 mt-1">
              Hasil Ujian CBT: {exam.title}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Peserta: {submission.studentName} · Selesai dikerjakan
            </p>
          </div>

          <div
            className={`px-6 py-4 rounded-2xl text-center shadow-sm ${
              passed
                ? 'bg-gradient-to-br from-emerald-600 to-teal-600 text-white'
                : 'bg-gradient-to-br from-rose-600 to-red-600 text-white'
            }`}
          >
            <p className="text-[11px] font-bold uppercase tracking-wider opacity-90">Nilai Akhir</p>
            <p className="font-mono tabular-nums text-3xl font-extrabold mt-0.5">
              {submission.score}
            </p>
            <p className="text-xs font-bold mt-0.5 text-amber-200">
              {passed ? 'Lulus KKM' : 'Remedial (Di Bawah KKM)'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
          <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/80">
            <p className="font-semibold text-indigo-800">Total Soal</p>
            <p className="font-mono text-lg font-bold text-indigo-950 mt-1">
              {exam.questions.length}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/80">
            <p className="font-semibold text-emerald-800">Jawaban Benar</p>
            <p className="font-mono text-lg font-bold text-emerald-950 mt-1">
              {fullCorrectCount}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/80">
            <p className="font-semibold text-amber-800">Nilai KKM</p>
            <p className="font-mono text-lg font-bold text-amber-950 mt-1">
              {exam.passingScore}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/80">
            <p className="font-semibold text-rose-800">Pelanggaran Tab</p>
            <p className="font-mono text-lg font-bold text-rose-950 mt-1">
              {submission.tabSwitches || 0}x
            </p>
          </div>
        </div>

        {/* Detailed Breakdown */}
        <div className="space-y-4 pt-4 border-t border-teal-200/70">
          <h3 className="font-display text-base font-bold text-slate-900">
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
                  ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                  : res.status === 'partial'
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-rose-100 text-rose-900 border-rose-300';

              const qTheme = getQuestionTypeTheme(q.questionType);

              return (
                <div
                  key={q.id}
                  className={`p-5 rounded-2xl border space-y-3 ${qTheme.card}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-2 border-b border-slate-200/70">
                    <span className="font-mono font-bold text-indigo-900">
                      Nomor {idx + 1} · {LMS_QUESTION_TYPE_LABELS[q.questionType]}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${statusColor}`}>
                        {statusText}
                      </span>
                      <span className="font-mono font-semibold text-slate-700">
                        {res.earnedPoints} / {res.maxPoints} poin
                      </span>
                    </div>
                  </div>

                  <p className="text-sm font-medium text-slate-900 leading-relaxed">
                    {q.questionText}
                  </p>

                  {q.imageUrl && (
                    <div className="rounded-lg border border-teal-200 bg-white p-2 max-w-sm">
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
                        let itemStyle = 'border-slate-200 bg-white text-slate-700';
                        if (isKey) {
                          itemStyle = 'border-emerald-300 bg-emerald-100/80 text-emerald-950 font-semibold';
                        } else if (isStudentChoice && !isKey) {
                          itemStyle = 'border-rose-300 bg-rose-100/80 text-rose-900';
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`p-2.5 rounded-xl border flex items-center justify-between ${itemStyle}`}
                          >
                            <span>
                              {String.fromCharCode(65 + oIdx)}. {opt}
                            </span>
                            <span className="text-[11px] font-semibold">
                              {isKey && !isStudentChoice && '(Kunci Benar)'}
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
                        let itemStyle = 'border-slate-200 bg-white text-slate-700';
                        if (isKey) {
                          itemStyle = 'border-emerald-300 bg-emerald-100/80 text-emerald-950 font-semibold';
                        } else if (isStudentChoice && !isKey) {
                          itemStyle = 'border-rose-300 bg-rose-100/80 text-rose-900';
                        }

                        return (
                          <div
                            key={oIdx}
                            className={`p-2.5 rounded-xl border flex items-center justify-between ${itemStyle}`}
                          >
                            <span>
                              {String.fromCharCode(65 + oIdx)}. {opt}
                            </span>
                            <span className="text-[11px] font-semibold">
                              {isKey && !isStudentChoice && '(Kunci Benar)'}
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
                            className={`p-2.5 rounded-xl border flex items-center justify-between ${
                              matched
                                ? 'border-emerald-300 bg-emerald-100/80 text-emerald-950'
                                : 'border-rose-300 bg-rose-100/80 text-rose-900'
                            }`}
                          >
                            <span>
                              <strong>{pair.left}</strong> &rarr; Jawaban Anda: &ldquo;{picked || 'Tidak dijawab'}&rdquo;
                            </span>
                            <span className="text-[11px] font-semibold">
                              {matched ? 'Benar' : `Kunci: ${pair.right}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Salah / Benar Review */}
                  {q.questionType === 'salah_benar' && (
                    <div className="text-xs space-y-1 bg-white/80 p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-700">
                        Jawaban Anda:{' '}
                        <strong>{ans === 0 ? 'Benar' : ans === 1 ? 'Salah' : 'Tidak dijawab'}</strong>
                      </p>
                      <p className="text-emerald-800 font-bold">
                        Kunci Jawaban yang Benar: {q.correctAnswer === 0 ? 'Benar' : 'Salah'}
                      </p>
                    </div>
                  )}

                  {/* Isian Singkat Review */}
                  {q.questionType === 'isian_singkat' && (
                    <div className="text-xs space-y-1 bg-white/80 p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-700">
                        Jawaban Anda: <strong>&ldquo;{typeof ans === 'string' ? ans : '-'}&rdquo;</strong>
                      </p>
                      <p className="text-emerald-800 font-bold">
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
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-teal-600 text-white text-xs font-bold hover:from-indigo-700 hover:to-teal-700 cursor-pointer shadow-sm"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Selesai &amp; Kembali ke Daftar CBT</span>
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
  const [syncError, setSyncError] = useState<string | null>(null);

  const displaySubject = normalizeKurikulumMerdekaSubject(exam.subject);
  const examTypeMeta = getExamTypeTheme(exam.examType);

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

  const itemAnalysis = useMemo(
    () => calculateExamItemAnalysis(exam.questions, submissions),
    [exam.questions, submissions]
  );

  const handleSyncGrades = async () => {
    if (!firebaseUser) return;
    setSyncingGrades(true);
    setSyncSuccess(null);
    setSyncError(null);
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
      setSyncError(err instanceof Error ? err.message : 'Gagal menyinkronkan nilai ke Buku Nilai.');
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
        <div className="p-4 rounded-xl border border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50 text-emerald-950 flex items-center justify-between text-sm font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            <span>{syncSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncSuccess(null)}
            className="text-emerald-800 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {syncError && (
        <div className="p-4 rounded-xl border border-rose-300 bg-rose-50 text-rose-900 flex items-center justify-between text-sm font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-rose-600" />
            <span>{syncError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncError(null)}
            className="text-rose-700 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-gradient-to-br from-white via-sky-50/40 to-emerald-50/40 border border-teal-200 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-teal-200/70">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${examTypeMeta.badgeClass}`}>
                {examTypeMeta.label}
              </span>
              <p className="text-xs font-semibold text-teal-800">
                {displaySubject} · {exam.className} · KKM {exam.passingScore} · Durasi {exam.durationMinutes}m
              </p>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
              Rekap &amp; Pemantauan CBT: {exam.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportLmsExamResultsToExcel(exam, submissions, classStudents)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
              title="Unduh rekap nilai & analisis butir soal ke file Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              <span>Ekspor Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-300 bg-sky-50 text-xs font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
              title="Cetak rekap nilai ujian CBT"
            >
              <Printer className="w-3.5 h-3.5 text-sky-700" />
              <span>Cetak Hasil</span>
            </button>

            <button
              type="button"
              disabled={syncingGrades || submissions.length === 0}
              onClick={handleSyncGrades}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-bold hover:from-indigo-700 hover:to-violet-700 cursor-pointer disabled:opacity-50 shadow-xs"
              title="Kirim nilai otomatis ke Buku Nilai Madrasah (Collection grades)"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-amber-200 ${syncingGrades ? 'animate-spin' : ''}`} />
              <span>{syncingGrades ? 'Menyinkronkan...' : 'Sinkronkan ke Buku Nilai'}</span>
            </button>

            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali</span>
            </button>
          </div>
        </div>

        {/* Colorful Live Proctoring Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/80">
            <p className="text-[11px] font-semibold text-indigo-800">Selesai / Total Siswa</p>
            <p className="font-mono tabular-nums text-xl font-bold text-indigo-950 mt-1">
              {stats.count} / {classStudents.length || stats.count}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/80">
            <p className="text-[11px] font-semibold text-emerald-800">Rata-rata Kelas</p>
            <p className="font-mono tabular-nums text-xl font-bold text-emerald-950 mt-1">
              {stats.count > 0 ? stats.avg : '-'}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50/80">
            <p className="text-[11px] font-semibold text-teal-800">Lulus KKM ({exam.passingScore})</p>
            <p className="font-mono tabular-nums text-xl font-bold text-teal-950 mt-1">
              {stats.passed}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-violet-200 bg-violet-50/80">
            <p className="text-[11px] font-semibold text-violet-800">Tertinggi / Terendah</p>
            <p className="font-mono tabular-nums text-lg font-bold text-violet-950 mt-1">
              {stats.count > 0 ? `${stats.highest} / ${stats.lowest}` : '-'}
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/80 col-span-2 md:col-span-1">
            <p className="text-[11px] font-semibold text-amber-800">Belum Mengerjakan</p>
            <p className="font-mono tabular-nums text-xl font-bold text-amber-950 mt-1">
              {unsubmittedStudents.length}
            </p>
          </div>
        </div>

        {/* Colorful Sub-tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-teal-200/70 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('grades')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'grades'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-50'
            }`}
          >
            Rekap Nilai Siswa ({submissions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('item_analysis')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'item_analysis'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white text-indigo-900 border border-indigo-200 hover:bg-indigo-50'
            }`}
          >
            Analisis Butir Soal ({exam.questions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('unsubmitted')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'unsubmitted'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-white text-amber-900 border border-amber-200 hover:bg-amber-50'
            }`}
          >
            Siswa Belum Mengerjakan ({unsubmittedStudents.length})
          </button>
        </div>

        {/* Tab 1: Rekap Nilai Siswa */}
        {activeTab === 'grades' && (
          <div className="overflow-x-auto border border-emerald-200 rounded-xl bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 text-xs font-bold text-emerald-950">
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4 text-center">Nilai Akhir</th>
                  <th className="py-3 px-4">Ketuntasan</th>
                  <th className="py-3 px-4 text-center">Pelanggaran Tab</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-100 text-sm">
                {submissions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Belum ada siswa yang mengumpulkan ujian CBT ini.
                    </td>
                  </tr>
                ) : (
                  submissions.map((sub) => {
                    const passed = sub.score >= exam.passingScore;
                    const isConfirming = confirmResetSubId === sub.id;
                    const tabCount = sub.tabSwitches || 0;

                    return (
                      <tr key={sub.id} className="hover:bg-emerald-50/40">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {sub.studentName}
                        </td>
                        <td className="py-3 px-4 text-center font-mono tabular-nums font-bold text-slate-900">
                          {sub.score}
                        </td>
                        <td className="py-3 px-4 text-xs font-bold">
                          <span
                            className={`px-2.5 py-0.5 rounded-md ${
                              passed
                                ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                : 'bg-rose-100 text-rose-900 border border-rose-300'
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
                            <span className="font-mono text-xs font-semibold text-emerald-700">Aman (0)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => onAskReset(null)}
                                className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 cursor-pointer"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                onClick={() => void onConfirmReset(sub.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white font-semibold cursor-pointer"
                              >
                                Ya, Reset
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onAskReset(sub.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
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
            <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/70 text-xs text-indigo-950">
              Tingkat Kesukaran dihitung dari persentase jawaban benar: <strong>&ge; 75%</strong> (Mudah), <strong>30% &ndash; 74%</strong> (Sedang), <strong>&lt; 30%</strong> (Sukar).
            </div>

            <div className="overflow-x-auto border border-indigo-200 rounded-xl bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-indigo-200 bg-gradient-to-r from-indigo-50 to-sky-50 text-xs font-bold text-indigo-950">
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
                <tbody className="divide-y divide-indigo-100 text-sm">
                  {itemAnalysis.map((item) => {
                    const diffBadge =
                      item.difficultyRating === 'Mudah'
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        : item.difficultyRating === 'Sedang'
                        ? 'bg-sky-100 text-sky-900 border-sky-300'
                        : 'bg-rose-100 text-rose-900 border-rose-300';

                    return (
                      <tr key={item.questionId} className="hover:bg-indigo-50/35">
                        <td className="py-3 px-4 font-mono font-bold text-xs text-indigo-800">
                          {item.questionIndex}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold text-slate-700">
                          {LMS_QUESTION_TYPE_SHORT[item.questionType]}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-900 max-w-xs truncate">
                          {item.questionText}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs text-slate-700">
                          {item.points}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs font-bold text-emerald-700">
                          {item.correctCount}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs font-bold text-rose-700">
                          {item.wrongCount}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs font-bold text-slate-900">
                          {item.correctPercentage}%
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${diffBadge}`}>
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
          <div className="overflow-x-auto border border-amber-200 rounded-xl bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 text-xs font-bold text-amber-950">
                  <th className="py-3 px-4">No</th>
                  <th className="py-3 px-4">NISN</th>
                  <th className="py-3 px-4">Nama Siswa</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100 text-sm">
                {unsubmittedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-emerald-700 font-bold">
                      Semua siswa di kelas ini telah menyelesaikan Ujian CBT!
                    </td>
                  </tr>
                ) : (
                  unsubmittedStudents.map((st, idx) => (
                    <tr key={st.id} className="hover:bg-amber-50/40">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{idx + 1}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-900">
                        {st.nisn || '-'}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{st.fullName}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{st.className}</td>
                      <td className="py-3 px-4 text-right">
                        <span className="px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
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
