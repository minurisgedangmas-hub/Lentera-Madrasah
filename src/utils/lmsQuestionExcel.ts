import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { clampString } from '../lib/validation';
import {
  LmsAnswerValue,
  LmsExamRecord,
  LmsExamSubmissionRecord,
  LmsMatchingPair,
  LmsQuestion,
  LmsQuestionType,
  StudentRecord,
} from '../types/school';
import {
  compressExcelImageToDataUrl,
  fetchPresetImageForExcel,
  LMS_PRESET_IMAGES,
  matchPresetImageByBytes,
  resolveLmsPresetImageSrc,
} from './lmsQuestionMedia';

export const LMS_QUESTION_TYPE_LABELS: Record<LmsQuestionType, string> = {
  pg: 'Pilihan Ganda',
  pg_kompleks: 'PG Kompleks',
  menjodohkan: 'Menjodohkan',
  salah_benar: 'Salah / Benar',
  isian_singkat: 'Isian Singkat',
};

export const LMS_QUESTION_TYPE_SHORT: Record<LmsQuestionType, string> = {
  pg: 'PG',
  pg_kompleks: 'PG Kompleks',
  menjodohkan: 'Menjodohkan',
  salah_benar: 'Salah/Benar',
  isian_singkat: 'Isian Singkat',
};

export const MAX_LMS_QUESTIONS = 100;
export const MAX_UPLOAD_FILE_BYTES = 8 * 1024 * 1024; // 8 MB (mendukung gambar tempel di Excel)

export interface NormalizedLmsQuestion extends LmsQuestion {
  questionType: LmsQuestionType;
  imageUrl?: string;
  correctAnswers: number[];
  matchingPairs: LmsMatchingPair[];
  acceptedAnswers: string[];
}

function sanitizeImageValue(rawUrl: unknown): string | undefined {
  const rawImage = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!rawImage) return undefined;
  if (rawImage.startsWith('data:image/')) {
    return rawImage.length <= 140000 ? rawImage : undefined;
  }
  return clampString(rawImage, 500);
}

export function normalizeLmsQuestion(q: LmsQuestion): NormalizedLmsQuestion {
  const questionType: LmsQuestionType = q.questionType || 'pg';
  const points = Math.max(1, Math.min(100, Number(q.points) || 10));
  const imageUrl = sanitizeImageValue(q.imageUrl);

  if (questionType === 'salah_benar') {
    const options =
      Array.isArray(q.options) && q.options.length === 2
        ? q.options.map((o) => clampString(o, 60) || 'Pilihan')
        : ['Benar', 'Salah'];
    const correctAnswer = q.correctAnswer === 1 ? 1 : 0;
    return {
      id: q.id,
      questionType,
      imageUrl,
      questionText: q.questionText || '',
      options,
      correctAnswer,
      correctAnswers: [],
      matchingPairs: [],
      acceptedAnswers: [],
      points,
    };
  }

  if (questionType === 'pg_kompleks') {
    const options = Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['', '', '', ''];
    const rawCorrect = Array.isArray(q.correctAnswers) ? q.correctAnswers : [];
    const correctAnswers = Array.from(
      new Set(
        rawCorrect
          .map((n) => Math.trunc(Number(n)))
          .filter((n) => Number.isFinite(n) && n >= 0 && n < options.length)
      )
    ).sort((a, b) => a - b);
    return {
      id: q.id,
      questionType,
      imageUrl,
      questionText: q.questionText || '',
      options,
      correctAnswer: correctAnswers[0] ?? 0,
      correctAnswers,
      matchingPairs: [],
      acceptedAnswers: [],
      points,
    };
  }

  if (questionType === 'menjodohkan') {
    const matchingPairs = Array.isArray(q.matchingPairs)
      ? q.matchingPairs.map((p) => ({
          left: String(p.left || ''),
          right: String(p.right || ''),
        }))
      : [];
    return {
      id: q.id,
      questionType,
      imageUrl,
      questionText: q.questionText || '',
      options: [],
      correctAnswer: 0,
      correctAnswers: [],
      matchingPairs,
      acceptedAnswers: [],
      points,
    };
  }

  if (questionType === 'isian_singkat') {
    const acceptedAnswers = Array.isArray(q.acceptedAnswers)
      ? q.acceptedAnswers.map((a) => String(a || '').trim()).filter(Boolean)
      : [];
    return {
      id: q.id,
      questionType,
      imageUrl,
      questionText: q.questionText || '',
      options: [],
      correctAnswer: 0,
      correctAnswers: [],
      matchingPairs: [],
      acceptedAnswers,
      points,
    };
  }

  // Default: PG
  const options = Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['', '', '', ''];
  const correctAnswer = Math.max(0, Math.min(options.length - 1, Number(q.correctAnswer) || 0));
  return {
    id: q.id,
    questionType: 'pg',
    imageUrl,
    questionText: q.questionText || '',
    options,
    correctAnswer,
    correctAnswers: [],
    matchingPairs: [],
    acceptedAnswers: [],
    points,
  };
}

export function normalizeShortAnswerText(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isLmsQuestionAnswered(
  q: LmsQuestion,
  ans: LmsAnswerValue | undefined
): boolean {
  if (ans === undefined || ans === null) return false;
  const nq = normalizeLmsQuestion(q);

  switch (nq.questionType) {
    case 'pg':
    case 'salah_benar':
      return typeof ans === 'number' && Number.isFinite(ans) && ans >= 0 && ans < nq.options.length;
    case 'pg_kompleks':
      return Array.isArray(ans) && ans.length > 0;
    case 'menjodohkan':
      return (
        Array.isArray(ans) &&
        nq.matchingPairs.length > 0 &&
        ans.some((val) => typeof val === 'string' && val.trim().length > 0)
      );
    case 'isian_singkat':
      return typeof ans === 'string' && ans.trim().length > 0;
    default:
      return false;
  }
}

export interface GradedQuestionResult {
  earnedPoints: number;
  maxPoints: number;
  status: 'correct' | 'partial' | 'wrong';
}

export function gradeLmsQuestion(
  q: LmsQuestion,
  ans: LmsAnswerValue | undefined
): GradedQuestionResult {
  const nq = normalizeLmsQuestion(q);
  const maxPoints = nq.points;

  if (ans === undefined || ans === null) {
    return { earnedPoints: 0, maxPoints, status: 'wrong' };
  }

  if (nq.questionType === 'pg' || nq.questionType === 'salah_benar') {
    const picked = typeof ans === 'number' ? ans : -1;
    const ok = picked === nq.correctAnswer;
    return {
      earnedPoints: ok ? maxPoints : 0,
      maxPoints,
      status: ok ? 'correct' : 'wrong',
    };
  }

  if (nq.questionType === 'pg_kompleks') {
    const selectedArr = Array.isArray(ans)
      ? Array.from(new Set(ans.map((v) => Number(v)).filter((n) => Number.isFinite(n))))
      : [];
    const correctSet = new Set(nq.correctAnswers);
    if (correctSet.size === 0 || selectedArr.length === 0) {
      return { earnedPoints: 0, maxPoints, status: 'wrong' };
    }
    let rightHits = 0;
    let wrongHits = 0;
    for (const idx of selectedArr) {
      if (correctSet.has(idx)) rightHits += 1;
      else wrongHits += 1;
    }
    const isExact = rightHits === correctSet.size && wrongHits === 0;
    if (isExact) {
      return { earnedPoints: maxPoints, maxPoints, status: 'correct' };
    }
    const ratio = Math.max(0, (rightHits - wrongHits) / correctSet.size);
    const earnedPoints = Math.round(ratio * maxPoints * 100) / 100;
    return {
      earnedPoints,
      maxPoints,
      status: earnedPoints > 0 ? 'partial' : 'wrong',
    };
  }

  if (nq.questionType === 'menjodohkan') {
    const pairs = nq.matchingPairs;
    if (pairs.length === 0 || !Array.isArray(ans)) {
      return { earnedPoints: 0, maxPoints, status: 'wrong' };
    }
    let matched = 0;
    for (let i = 0; i < pairs.length; i++) {
      const rawItem = ans[i];
      const pickedRight = typeof rawItem === 'string' ? rawItem.trim() : '';
      if (pickedRight && pickedRight === pairs[i].right.trim()) {
        matched += 1;
      }
    }
    if (matched === pairs.length) {
      return { earnedPoints: maxPoints, maxPoints, status: 'correct' };
    }
    const earnedPoints = Math.round((matched / pairs.length) * maxPoints * 100) / 100;
    return {
      earnedPoints,
      maxPoints,
      status: earnedPoints > 0 ? 'partial' : 'wrong',
    };
  }

  if (nq.questionType === 'isian_singkat') {
    const studentText = typeof ans === 'string' ? normalizeShortAnswerText(ans) : '';
    if (!studentText) {
      return { earnedPoints: 0, maxPoints, status: 'wrong' };
    }
    const ok = nq.acceptedAnswers.some(
      (key) => normalizeShortAnswerText(key) === studentText
    );
    return {
      earnedPoints: ok ? maxPoints : 0,
      maxPoints,
      status: ok ? 'correct' : 'wrong',
    };
  }

  return { earnedPoints: 0, maxPoints, status: 'wrong' };
}

// Deterministic shuffle so matching right-side choices stay stable during an exam attempt
export function getShuffledMatchingOptions(
  pairs: LmsMatchingPair[],
  seedString: string
): string[] {
  const items = Array.from(
    new Set(pairs.map((p) => p.right.trim()).filter(Boolean))
  );
  if (items.length <= 1) return items;

  let seed = 0;
  for (let i = 0; i < seedString.length; i++) {
    seed = (seed * 31 + seedString.charCodeAt(i)) >>> 0;
  }

  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }

  const rawOrder = pairs.map((p) => p.right.trim());
  if (copy.length >= 2 && copy.every((val, idx) => val === rawOrder[idx])) {
    const first = copy.shift()!;
    copy.push(first);
  }
  return copy;
}

// Helper to reliably resolve built-in presets, Google Drive, and HTTPS image URLs
export function resolveQuestionImageUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  const presetSrc = resolveLmsPresetImageSrc(trimmed);
  if (presetSrc) return presetSrc;

  // Google Drive format: https://drive.google.com/file/d/FILE_ID/view...
  const driveIdMatch = trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/) || trimmed.match(/id=([a-zA-Z0-9_-]+)/);
  if (driveIdMatch && driveIdMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${driveIdMatch[1]}&sz=w1000`;
  }
  return trimmed;
}

// =============================================================================
// Question Upload & Template Parser (.xlsx, .xls, .csv, .json)
// =============================================================================

export const LMS_QUESTION_EXCEL_HEADERS = [
  'No',
  'Jenis Soal',
  'Pertanyaan',
  'Gambar (Tempel di Sini)',
  'Opsi A',
  'Opsi B',
  'Opsi C',
  'Opsi D',
  'Opsi E',
  'Kunci Jawaban',
  'Pasangan Menjodohkan',
  'Bobot Poin',
] as const;

export interface ParsedUploadedQuestionRow {
  rowNumber: number;
  questionType: LmsQuestionType;
  question?: Omit<LmsQuestion, 'id'>;
  errors: string[];
  isValid: boolean;
}

export interface LmsQuestionUploadResult {
  fileName: string;
  rows: ParsedUploadedQuestionRow[];
  validQuestions: Array<Omit<LmsQuestion, 'id'>>;
  invalidCount: number;
  typeCounts: Record<LmsQuestionType, number>;
  truncatedWarning?: string;
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

type UploadColKey =
  | 'no'
  | 'questionType'
  | 'questionText'
  | 'imageUrl'
  | 'optA'
  | 'optB'
  | 'optC'
  | 'optD'
  | 'optE'
  | 'optF'
  | 'answerKey'
  | 'matchingPairs'
  | 'points';

function mapUploadColumn(norm: string): UploadColKey | null {
  if (!norm) return null;
  if (['no', 'nomor', 'nourut', 'urut'].includes(norm)) return 'no';
  if (
    ['jenis', 'jenissoal', 'tipe', 'tipesoal', 'type', 'questiontype', 'bentuksoal'].includes(
      norm
    )
  ) {
    return 'questionType';
  }
  if (
    ['pertanyaan', 'soal', 'tekssoal', 'question', 'questiontext', 'pernyataan'].includes(
      norm
    )
  ) {
    return 'questionText';
  }
  if (
    [
      'gambartempeldisini',
      'linkgambar',
      'urlgambar',
      'gambar',
      'image',
      'imageurl',
      'foto',
      'ilustrasi',
    ].includes(norm) ||
    norm.includes('gambar')
  ) {
    return 'imageUrl';
  }
  if (['opsia', 'pilihana', 'a', 'optiona', 'jawabana'].includes(norm)) return 'optA';
  if (['opsib', 'pilihanb', 'b', 'optionb', 'jawabanb'].includes(norm)) return 'optB';
  if (['opsic', 'pilihanc', 'c', 'optionc', 'jawabanc'].includes(norm)) return 'optC';
  if (['opsid', 'pilihand', 'd', 'optiond', 'jawaband'].includes(norm)) return 'optD';
  if (['opsie', 'pilihane', 'e', 'optione', 'jawabane'].includes(norm)) return 'optE';
  if (['opsif', 'pilihanf', 'f', 'optionf', 'jawabanf'].includes(norm)) return 'optF';
  if (
    [
      'kunci',
      'kuncijawaban',
      'jawaban',
      'jawabanbenar',
      'correctanswer',
      'answer',
      'key',
    ].includes(norm)
  ) {
    return 'answerKey';
  }
  if (
    [
      'pasangan',
      'pasanganmenjodohkan',
      'menjodohkan',
      'matching',
      'matchingpairs',
      'pairs',
    ].includes(norm)
  ) {
    return 'matchingPairs';
  }
  if (['bobot', 'bobotpoin', 'poin', 'skor', 'nilai', 'points', 'score'].includes(norm)) {
    return 'points';
  }
  return null;
}

function parseQuestionTypeAlias(raw: string): LmsQuestionType {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[_/\\-]+/g, ' ')
    .replace(/\s+/g, ' ');

  if (!cleaned) return 'pg';
  if (
    cleaned === 'pg' ||
    cleaned === 'pilihan ganda' ||
    cleaned === 'mcq' ||
    cleaned === 'multiple choice'
  ) {
    return 'pg';
  }
  if (
    cleaned === 'pg kompleks' ||
    cleaned === 'pgk' ||
    cleaned === 'pilihan ganda kompleks' ||
    cleaned === 'kompleks' ||
    cleaned === 'multiple response'
  ) {
    return 'pg_kompleks';
  }
  if (
    cleaned === 'menjodohkan' ||
    cleaned === 'jodoh' ||
    cleaned === 'matching' ||
    cleaned === 'pasangan'
  ) {
    return 'menjodohkan';
  }
  if (
    cleaned === 'salah benar' ||
    cleaned === 'benar salah' ||
    cleaned === 'bs' ||
    cleaned === 'sb' ||
    cleaned === 'true false' ||
    cleaned === 'tf'
  ) {
    return 'salah_benar';
  }
  if (
    cleaned === 'isian singkat' ||
    cleaned === 'isian' ||
    cleaned === 'short answer' ||
    cleaned === 'essay singkat' ||
    cleaned === 'esai singkat'
  ) {
    return 'isian_singkat';
  }
  return 'pg';
}

function parseSingleOptionKey(rawKey: string, options: string[]): number {
  const trimmed = rawKey.trim();
  if (!trimmed) return -1;

  const upper = trimmed.toUpperCase();
  if (/^[A-F]$/.test(upper)) {
    const idx = upper.charCodeAt(0) - 65;
    return idx < options.length ? idx : -1;
  }
  if (/^[1-6]$/.test(upper)) {
    const idx = Number(upper) - 1;
    return idx >= 0 && idx < options.length ? idx : -1;
  }
  const textIdx = options.findIndex(
    (o) => o.trim().toLowerCase() === trimmed.toLowerCase()
  );
  return textIdx;
}

function parseMultipleOptionKeys(rawKey: string, options: string[]): number[] {
  const tokens = rawKey
    .split(/[,;|/\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const indices: number[] = [];
  for (const tok of tokens) {
    const idx = parseSingleOptionKey(tok, options);
    if (idx >= 0) indices.push(idx);
  }
  return Array.from(new Set(indices)).sort((a, b) => a - b);
}

function parseTrueFalseKey(rawKey: string): number {
  const lower = rawKey.trim().toLowerCase();
  if (['benar', 'b', 'true', 't', 'ya', 'y', '1', 'a', 'betul'].includes(lower)) {
    return 0;
  }
  if (['salah', 's', 'false', 'f', 'tidak', '0', '2'].includes(lower)) {
    return 1;
  }
  return -1;
}

function parseMatchingPairsText(raw: string): LmsMatchingPair[] {
  const chunks = raw
    .split(/\r?\n|\s*\|\s*|\s*;\s*/)
    .map((c) => c.trim())
    .filter(Boolean);

  const pairs: LmsMatchingPair[] = [];
  for (const chunk of chunks) {
    const sepMatch = chunk.match(/^(.+?)(?:\s*(?:->|=>|=|:|—)\s*)(.+)$/);
    if (sepMatch) {
      const left = clampString(sepMatch[1].trim(), 200);
      const right = clampString(sepMatch[2].trim(), 200);
      if (left && right) {
        pairs.push({ left, right });
      }
    }
  }
  return pairs.slice(0, 8);
}

function parseAcceptedAnswersText(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[|;]/)
        .map((s) => clampString(s.trim(), 160))
        .filter(Boolean)
    )
  ).slice(0, 10);
}

function validateStructuredQuestion(
  rowNumber: number,
  rawType: string,
  questionTextRaw: string,
  imageUrlRaw: string,
  optionsRaw: string[],
  answerKeyRaw: string,
  matchingRaw: string,
  pointsRaw: unknown
): ParsedUploadedQuestionRow {
  const questionType = parseQuestionTypeAlias(rawType);
  const questionText = clampString(questionTextRaw.trim(), 1000);
  const parsedPoints = Math.max(1, Math.min(100, Math.round(Number(pointsRaw) || 10)));
  const cleanImageUrl = sanitizeImageValue(imageUrlRaw) || '';
  const errors: string[] = [];

  if (!questionText) {
    errors.push('Teks pertanyaan kosong.');
  }

  if (questionType === 'pg') {
    const options = optionsRaw.map((o) => clampString(o.trim(), 200)).filter(Boolean);
    if (options.length < 2) {
      errors.push('Soal PG minimal memiliki 2 opsi jawaban.');
    }
    const keyIdx = parseSingleOptionKey(answerKeyRaw, options);
    if (keyIdx < 0) {
      errors.push('Kunci jawaban PG harus berupa huruf A–E sesuai opsi yang terisi.');
    }
    if (errors.length > 0) {
      return { rowNumber, questionType, errors, isValid: false };
    }
    return {
      rowNumber,
      questionType,
      isValid: true,
      errors: [],
      question: {
        questionType: 'pg',
        questionText,
        imageUrl: cleanImageUrl || undefined,
        options,
        correctAnswer: keyIdx,
        points: parsedPoints,
      },
    };
  }

  if (questionType === 'pg_kompleks') {
    const options = optionsRaw.map((o) => clampString(o.trim(), 200)).filter(Boolean);
    if (options.length < 2) {
      errors.push('Soal PG Kompleks minimal memiliki 2 opsi jawaban.');
    }
    const keys = parseMultipleOptionKeys(answerKeyRaw, options);
    if (keys.length === 0) {
      errors.push('Kunci PG Kompleks wajib diisi (contoh: A,C atau A;B;D).');
    }
    if (errors.length > 0) {
      return { rowNumber, questionType, errors, isValid: false };
    }
    return {
      rowNumber,
      questionType,
      isValid: true,
      errors: [],
      question: {
        questionType: 'pg_kompleks',
        questionText,
        imageUrl: cleanImageUrl || undefined,
        options,
        correctAnswer: keys[0],
        correctAnswers: keys,
        points: parsedPoints,
      },
    };
  }

  if (questionType === 'salah_benar') {
    const keyIdx = parseTrueFalseKey(answerKeyRaw);
    if (keyIdx < 0) {
      errors.push('Kunci Salah/Benar harus diisi "Benar" atau "Salah".');
    }
    if (errors.length > 0) {
      return { rowNumber, questionType, errors, isValid: false };
    }
    return {
      rowNumber,
      questionType,
      isValid: true,
      errors: [],
      question: {
        questionType: 'salah_benar',
        questionText,
        imageUrl: cleanImageUrl || undefined,
        options: ['Benar', 'Salah'],
        correctAnswer: keyIdx,
        points: parsedPoints,
      },
    };
  }

  if (questionType === 'menjodohkan') {
    let pairs = parseMatchingPairsText(matchingRaw || answerKeyRaw);
    if (pairs.length < 2) {
      const fromOptions = parseMatchingPairsText(optionsRaw.filter(Boolean).join('\n'));
      if (fromOptions.length >= 2) {
        pairs = fromOptions;
      }
    }
    if (pairs.length < 2) {
      errors.push(
        'Soal Menjodohkan minimal memiliki 2 pasangan (format: Pernyataan = Pasangan | Pernyataan 2 = Pasangan 2).'
      );
    }
    if (errors.length > 0) {
      return { rowNumber, questionType, errors, isValid: false };
    }
    return {
      rowNumber,
      questionType,
      isValid: true,
      errors: [],
      question: {
        questionType: 'menjodohkan',
        questionText: questionText || 'Pasangkan pernyataan di kiri dengan jawaban yang sesuai di kanan.',
        imageUrl: cleanImageUrl || undefined,
        options: [],
        correctAnswer: 0,
        matchingPairs: pairs,
        points: parsedPoints,
      },
    };
  }

  // isian_singkat
  const accepted = parseAcceptedAnswersText(answerKeyRaw);
  if (accepted.length === 0) {
    errors.push('Kunci jawaban Isian Singkat wajib diisi (pisahkan variasi jawaban dengan |).');
  }
  if (errors.length > 0) {
    return { rowNumber, questionType, errors, isValid: false };
  }
  return {
    rowNumber,
    questionType,
    isValid: true,
    errors: [],
    question: {
      questionType: 'isian_singkat',
      questionText,
      imageUrl: cleanImageUrl || undefined,
      options: [],
      correctAnswer: 0,
      acceptedAnswers: accepted,
      points: parsedPoints,
    },
  };
}

function buildEmptyTypeCounts(): Record<LmsQuestionType, number> {
  return {
    pg: 0,
    pg_kompleks: 0,
    menjodohkan: 0,
    salah_benar: 0,
    isian_singkat: 0,
  };
}

export async function parseLmsQuestionsFile(file: File): Promise<LmsQuestionUploadResult> {
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error('Ukuran file maksimal 8 MB.');
  }

  const lowerName = file.name.toLowerCase();
  const typeCounts = buildEmptyTypeCounts();

  // JSON upload
  if (lowerName.endsWith('.json')) {
    const text = await file.text();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text);
    } catch {
      throw new Error('Format file JSON tidak valid.');
    }

    const rawItems = Array.isArray(parsedJson)
      ? parsedJson
      : typeof parsedJson === 'object' &&
        parsedJson !== null &&
        'questions' in parsedJson &&
        Array.isArray((parsedJson as { questions: unknown[] }).questions)
      ? (parsedJson as { questions: unknown[] }).questions
      : null;

    if (!rawItems) {
      throw new Error('File JSON harus berupa array soal atau objek dengan properti "questions".');
    }

    const sliced = rawItems.slice(0, MAX_LMS_QUESTIONS);
    const rows: ParsedUploadedQuestionRow[] = [];
    const validQuestions: Array<Omit<LmsQuestion, 'id'>> = [];

    sliced.forEach((rawItem, idx) => {
      const obj = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<
        string,
        unknown
      >;
      const qTypeRaw = String(obj.questionType || obj.jenis || obj.type || 'pg');
      const qText = String(obj.questionText || obj.pertanyaan || obj.soal || '');
      const imgRaw = String(obj.imageUrl || obj.gambar || obj.linkGambar || obj.image || '');
      const opts = Array.isArray(obj.options)
        ? obj.options.map((o) => String(o ?? ''))
        : [
            String(obj.opsiA || obj.optA || ''),
            String(obj.opsiB || obj.optB || ''),
            String(obj.opsiC || obj.optC || ''),
            String(obj.opsiD || obj.optD || ''),
            String(obj.opsiE || obj.optE || ''),
          ];

      const qType = parseQuestionTypeAlias(qTypeRaw);
      let keyStr = String(obj.answerKey || obj.kunci || '');
      let matchingStr = '';

      if (qType === 'pg') {
        if (typeof obj.correctAnswer === 'number') {
          keyStr = String.fromCharCode(65 + obj.correctAnswer);
        }
      } else if (qType === 'pg_kompleks') {
        if (Array.isArray(obj.correctAnswers)) {
          keyStr = obj.correctAnswers
            .map((n) => String.fromCharCode(65 + Number(n)))
            .join(',');
        }
      } else if (qType === 'salah_benar') {
        if (typeof obj.correctAnswer === 'number') {
          keyStr = obj.correctAnswer === 1 ? 'Salah' : 'Benar';
        }
      } else if (qType === 'menjodohkan') {
        if (Array.isArray(obj.matchingPairs)) {
          matchingStr = obj.matchingPairs
            .map((p) => {
              const pair = p as { left?: string; right?: string };
              return `${pair.left || ''} = ${pair.right || ''}`;
            })
            .join(' | ');
        } else {
          matchingStr = String(obj.pasangan || obj.matchingPairs || '');
        }
      } else if (qType === 'isian_singkat') {
        if (Array.isArray(obj.acceptedAnswers)) {
          keyStr = obj.acceptedAnswers.map((a) => String(a)).join('|');
        }
      }

      const rowRes = validateStructuredQuestion(
        idx + 1,
        qTypeRaw,
        qText,
        imgRaw,
        opts,
        keyStr,
        matchingStr,
        obj.points ?? obj.bobot
      );
      rows.push(rowRes);
      if (rowRes.isValid && rowRes.question) {
        validQuestions.push(rowRes.question);
        typeCounts[rowRes.questionType] += 1;
      }
    });

    return {
      fileName: file.name,
      rows,
      validQuestions,
      invalidCount: rows.filter((r) => !r.isValid).length,
      typeCounts,
      truncatedWarning:
        rawItems.length > MAX_LMS_QUESTIONS
          ? `File memiliki ${rawItems.length} soal; hanya ${MAX_LMS_QUESTIONS} soal pertama yang diproses.`
          : undefined,
    };
  }

  const buffer = await file.arrayBuffer();

  // Modern .xlsx upload using ExcelJS (supports embedded pasted images) with SheetJS fallback
  if (lowerName.endsWith('.xlsx')) {
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);

      const sheet =
        workbook.worksheets.find((ws) => !ws.name.toLowerCase().includes('panduan')) ||
        workbook.worksheets[0];

      if (sheet) {
        const rowValuesMap = new Map<number, Map<number, string>>();
        sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
          const cols = new Map<number, string>();
          row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
            const valText =
              typeof cell.text === 'string'
                ? cell.text.trim()
                : String(cell.value ?? '').trim();
            if (valText) {
              cols.set(colNumber, valText);
            }
          });
          if (cols.size > 0) {
            rowValuesMap.set(rowNumber, cols);
          }
        });

        let headerRowNum = -1;
        let colMap = new Map<number, UploadColKey>();
        let imageColNumber = -1;

        for (let r = 1; r <= Math.min(6, sheet.rowCount || 6); r++) {
          const rowCells = rowValuesMap.get(r);
          if (!rowCells) continue;
          const candidateMap = new Map<number, UploadColKey>();
          rowCells.forEach((cellVal, colNumber) => {
            const mapped = mapUploadColumn(normalizeHeader(cellVal));
            if (mapped && !Array.from(candidateMap.values()).includes(mapped)) {
              candidateMap.set(colNumber, mapped);
            }
          });
          if (candidateMap.size >= 2 && Array.from(candidateMap.values()).includes('questionText')) {
            headerRowNum = r;
            colMap = candidateMap;
            for (const [colIdx, key] of candidateMap.entries()) {
              if (key === 'imageUrl') {
                imageColNumber = colIdx;
                break;
              }
            }
            break;
          }
        }

        if (headerRowNum > 0) {
          const rowEmbeddedImageMap = new Map<number, { value: string; priority: number }>();
          const embeddedImages = sheet.getImages() || [];

          for (const imgEntry of embeddedImages) {
            try {
              const range = imgEntry.range as {
                tl?: { row?: number; nativeRow?: number; col?: number; nativeCol?: number };
                br?: { row?: number; nativeRow?: number; col?: number; nativeCol?: number };
              };
              const tlRow0 =
                typeof range?.tl?.row === 'number'
                  ? range.tl.row
                  : Number(range?.tl?.nativeRow ?? -1);
              const brRow0 =
                typeof range?.br?.row === 'number'
                  ? range.br.row
                  : typeof range?.br?.nativeRow === 'number'
                  ? range.br.nativeRow
                  : tlRow0;
              if (tlRow0 < 0) continue;

              const centerRow0 = (tlRow0 + brRow0) / 2;
              const targetRow1Based = Math.floor(centerRow0) + 1;
              if (targetRow1Based <= headerRowNum) continue;

              const tlCol0 =
                typeof range?.tl?.col === 'number'
                  ? range.tl.col
                  : Number(range?.tl?.nativeCol ?? 0);
              const brCol0 =
                typeof range?.br?.col === 'number'
                  ? range.br.col
                  : typeof range?.br?.nativeCol === 'number'
                  ? range.br.nativeCol
                  : tlCol0;
              const targetCol1Based = Math.floor((tlCol0 + brCol0) / 2) + 1;

              const imgData = workbook.getImage(Number(imgEntry.imageId));
              if (!imgData || !imgData.buffer) continue;

              const rawBuf = imgData.buffer as Uint8Array | ArrayBuffer;
              const bytes = rawBuf instanceof Uint8Array ? rawBuf : new Uint8Array(rawBuf);
              if (bytes.byteLength < 32) continue;

              const matchedPreset = await matchPresetImageByBytes(bytes);
              const resolvedImgVal =
                matchedPreset || (await compressExcelImageToDataUrl(bytes, imgData.extension));

              const priority = imageColNumber > 0 && targetCol1Based === imageColNumber ? 2 : 1;
              const prev = rowEmbeddedImageMap.get(targetRow1Based);
              if (!prev || priority > prev.priority) {
                rowEmbeddedImageMap.set(targetRow1Based, { value: resolvedImgVal, priority });
              }
            } catch (imgErr) {
              console.warn('Gambar pada baris Excel dilewati:', imgErr);
            }
          }

          const maxCandidateRow = Math.max(
            sheet.rowCount || 0,
            ...Array.from(rowValuesMap.keys()),
            ...Array.from(rowEmbeddedImageMap.keys())
          );

          const activeRowNumbers: number[] = [];
          for (let r = headerRowNum + 1; r <= maxCandidateRow; r++) {
            const cells = rowValuesMap.get(r);
            const hasText = Boolean(cells && cells.size > 0);
            const hasImg = rowEmbeddedImageMap.has(r);
            if (hasText || hasImg) {
              activeRowNumbers.push(r);
            }
          }

          if (activeRowNumbers.length > 0) {
            const limitedRowNums = activeRowNumbers.slice(0, MAX_LMS_QUESTIONS);
            const rows: ParsedUploadedQuestionRow[] = [];
            const validQuestions: Array<Omit<LmsQuestion, 'id'>> = [];

            for (const rowNum of limitedRowNums) {
              const rowCells = rowValuesMap.get(rowNum) || new Map<number, string>();
              const getCol = (key: UploadColKey): string => {
                for (const [colIdx, mappedKey] of colMap.entries()) {
                  if (mappedKey === key) {
                    return rowCells.get(colIdx) || '';
                  }
                }
                return '';
              };

              const rawType = getCol('questionType');
              const qText = getCol('questionText');
              const embeddedImg = rowEmbeddedImageMap.get(rowNum)?.value || '';
              const textImgUrl = getCol('imageUrl');
              const imgUrl = embeddedImg || textImgUrl;

              const optionsRaw = [
                getCol('optA'),
                getCol('optB'),
                getCol('optC'),
                getCol('optD'),
                getCol('optE'),
                getCol('optF'),
              ];
              const answerKeyRaw = getCol('answerKey');
              const matchingRaw = getCol('matchingPairs');
              const pointsRaw = getCol('points');

              const rowRes = validateStructuredQuestion(
                rowNum,
                rawType,
                qText,
                imgUrl,
                optionsRaw,
                answerKeyRaw,
                matchingRaw,
                pointsRaw
              );
              rows.push(rowRes);
              if (rowRes.isValid && rowRes.question) {
                validQuestions.push(rowRes.question);
                typeCounts[rowRes.questionType] += 1;
              }
            }

            if (validQuestions.length > 0 || rows.length > 0) {
              return {
                fileName: file.name,
                rows,
                validQuestions,
                invalidCount: rows.filter((r) => !r.isValid).length,
                typeCounts,
                truncatedWarning:
                  activeRowNumbers.length > MAX_LMS_QUESTIONS
                    ? `File memiliki ${activeRowNumbers.length} baris soal; hanya ${MAX_LMS_QUESTIONS} soal pertama yang diproses.`
                    : undefined,
              };
            }
          }
        }
      }
    } catch (excelJsErr) {
      console.warn('ExcelJS load/parse fallback to SheetJS triggered:', excelJsErr);
    }
  }

  // Legacy Excel (.xls) or CSV fallback via SheetJS
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: false, cellHTML: false });
  const sheetName =
    workbook.SheetNames.find((n) => !n.toLowerCase().includes('panduan')) ||
    workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('File Excel/CSV tidak memiliki lembar kerja (sheet).');
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    throw new Error('Lembar kerja kosong.');
  }

  let headerRowIdx = -1;
  let colMap = new Map<number, UploadColKey>();

  for (let r = 0; r < Math.min(5, matrix.length); r++) {
    const row = matrix[r] || [];
    const candidateMap = new Map<number, UploadColKey>();
    row.forEach((cell, cIdx) => {
      const mapped = mapUploadColumn(normalizeHeader(cell));
      if (mapped && !Array.from(candidateMap.values()).includes(mapped)) {
        candidateMap.set(cIdx, mapped);
      }
    });
    if (candidateMap.size >= 2 && Array.from(candidateMap.values()).includes('questionText')) {
      headerRowIdx = r;
      colMap = candidateMap;
      break;
    }
  }

  if (headerRowIdx < 0) {
    throw new Error(
      'Header kolom tidak dikenali. Gunakan tombol "Download Template Excel" untuk melihat format kolom yang didukung.'
    );
  }

  const dataRows = matrix.slice(headerRowIdx + 1).filter((row) =>
    (row || []).some((cell) => String(cell ?? '').trim().length > 0)
  );

  if (dataRows.length === 0) {
    throw new Error('Tidak ditemukan baris soal di bawah baris header.');
  }

  const limitedRows = dataRows.slice(0, MAX_LMS_QUESTIONS);
  const rows: ParsedUploadedQuestionRow[] = [];
  const validQuestions: Array<Omit<LmsQuestion, 'id'>> = [];

  limitedRows.forEach((row, idx) => {
    const getCol = (key: UploadColKey): string => {
      for (const [colIdx, mappedKey] of colMap.entries()) {
        if (mappedKey === key) {
          return String(row[colIdx] ?? '').trim();
        }
      }
      return '';
    };

    const rawType = getCol('questionType');
    const qText = getCol('questionText');
    const imgUrl = getCol('imageUrl');
    const optionsRaw = [
      getCol('optA'),
      getCol('optB'),
      getCol('optC'),
      getCol('optD'),
      getCol('optE'),
      getCol('optF'),
    ];
    const answerKeyRaw = getCol('answerKey');
    const matchingRaw = getCol('matchingPairs');
    const pointsRaw = getCol('points');

    const rowRes = validateStructuredQuestion(
      headerRowIdx + 2 + idx,
      rawType,
      qText,
      imgUrl,
      optionsRaw,
      answerKeyRaw,
      matchingRaw,
      pointsRaw
    );
    rows.push(rowRes);
    if (rowRes.isValid && rowRes.question) {
      validQuestions.push(rowRes.question);
      typeCounts[rowRes.questionType] += 1;
    }
  });

  return {
    fileName: file.name,
    rows,
    validQuestions,
    invalidCount: rows.filter((r) => !r.isValid).length,
    typeCounts,
    truncatedWarning:
      dataRows.length > MAX_LMS_QUESTIONS
        ? `File memiliki ${dataRows.length} baris soal; hanya ${MAX_LMS_QUESTIONS} soal pertama yang diproses.`
        : undefined,
  };
}

export async function downloadLmsQuestionTemplate(): Promise<void> {
  const sampleItems: Array<{
    presetId: string;
    rowValues: (string | number)[];
  }> = [
    {
      presetId: 'preset:wudhu',
      rowValues: [
        1,
        'PG',
        'Perhatikan gambar tahapan wudhu di samping! Manakah urutan langkah ke-2 saat berwudhu?',
        '',
        'Membasuh kedua kaki',
        'Membasuh seluruh wajah',
        'Mengusap kepala',
        'Membasuh telinga',
        '',
        'B',
        '',
        15,
      ],
    },
    {
      presetId: 'preset:sholat',
      rowValues: [
        2,
        'PG Kompleks',
        'Amati ilustrasi gerakan shalat pada gambar! Pilih DUA gerakan yang tampak beserta bacaannya.',
        '',
        'Ruku dengan membaca Subhana rabbiyal adzim',
        'Duduk tasyahud akhir',
        'Sujud dengan membaca Subhana rabbiyal a\'la',
        'Salam ke kanan dan ke kiri',
        '',
        'A,C',
        '',
        20,
      ],
    },
    {
      presetId: 'preset:ekosistem',
      rowValues: [
        3,
        'Menjodohkan',
        'Berdasarkan gambar ekosistem & fotosintesis di samping, pasangkan bagian tumbuhan dengan fungsinya!',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        'Akar = Menyerap air & mineral | Daun = Tempat fotosintesis | Cahaya Matahari = Sumber energi',
        20,
      ],
    },
    {
      presetId: 'preset:pecahan',
      rowValues: [
        4,
        'Salah/Benar',
        'Perhatikan gambar pecahan & bangun ruang! Lingkaran warna merah menunjukkan nilai pecahan 1/4.',
        '',
        '',
        '',
        '',
        '',
        '',
        'Salah',
        '',
        15,
      ],
    },
    {
      presetId: 'preset:jam',
      rowValues: [
        5,
        'PG',
        'Amati gambar alat ukur di samping! Manakah alat yang dipakai untuk mengukur berat/massa benda?',
        '',
        'Jam dinding analog',
        'Penggaris kayu cm',
        'Timbangan neraca',
        'Termometer ruangan',
        '',
        'C',
        '',
        15,
      ],
    },
    {
      presetId: 'preset:peta',
      rowValues: [
        6,
        'Isian Singkat',
        'Berdasarkan peta kepulauan Indonesia pada gambar, pulau besar di sebelah barat Pulau Jawa adalah Pulau ...',
        '',
        '',
        '',
        '',
        '',
        '',
        'Sumatera|Sumatra|Pulau Sumatera',
        '',
        15,
      ],
    },
  ];

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Lentera Madrasah LMS';
  wb.created = new Date();

  const wsTemplate = wb.addWorksheet('Template Soal', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  wsTemplate.columns = [
    { key: 'no', width: 6 },
    { key: 'jenis', width: 16 },
    { key: 'pertanyaan', width: 42 },
    { key: 'gambar', width: 26 },
    { key: 'opsiA', width: 18 },
    { key: 'opsiB', width: 18 },
    { key: 'opsiC', width: 18 },
    { key: 'opsiD', width: 18 },
    { key: 'opsiE', width: 14 },
    { key: 'kunci', width: 18 },
    { key: 'pasangan', width: 40 },
    { key: 'poin', width: 12 },
  ];

  const headerRow = wsTemplate.addRow([...LMS_QUESTION_EXCEL_HEADERS]);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF064E3B' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF04392B' } },
      bottom: { style: 'thin', color: { argb: 'FF04392B' } },
      left: { style: 'thin', color: { argb: 'FF04392B' } },
      right: { style: 'thin', color: { argb: 'FF04392B' } },
    };
  });

  for (let i = 0; i < sampleItems.length; i++) {
    const sample = sampleItems[i];
    const row = wsTemplate.addRow(sample.rowValues);
    row.height = 96;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { size: 10, color: { argb: 'FF111C18' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 || colNumber === 12 ? 'center' : 'left',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD8D4C8' } },
        bottom: { style: 'thin', color: { argb: 'FFD8D4C8' } },
        left: { style: 'thin', color: { argb: 'FFD8D4C8' } },
        right: { style: 'thin', color: { argb: 'FFD8D4C8' } },
      };
    });

    try {
      const imgPayload = await fetchPresetImageForExcel(sample.presetId);
      if (imgPayload) {
        const imageId = wb.addImage({
          base64: imgPayload.base64,
          extension: imgPayload.extension,
        });
        // Row index 0 is header; sample item i sits on 0-based row (i + 1), column D is index 3
        wsTemplate.addImage(imageId, {
          tl: { col: 3 + 0.08, row: i + 1 + 0.08 },
          ext: { width: 158, height: 112 },
          editAs: 'oneCell',
        });
      }
    } catch (err) {
      console.warn(`Gagal menyematkan gambar preset ${sample.presetId} ke Excel:`, err);
    }
  }

  const wsGuide = wb.addWorksheet('Panduan Pengisian');
  wsGuide.columns = [{ key: 'kolom', width: 24 }, { key: 'keterangan', width: 84 }];

  const guideRows = [
    ['Kolom / Tipe Soal', 'Panduan Pengisian & Cara Menempel Gambar Langsung di Excel'],
    [
      'Gambar (Tempel di Sini)',
      'Langsung tempel/sisipkan gambar (Insert Picture atau Copy-Paste gambar) di kolom D sejajar dengan baris soal! Contoh pada sheet "Template Soal" sudah dilengkapi 6 gambar yang ditempel langsung. Saat file .xlsx diunggah, sistem otomatis membaca gambar di setiap baris.',
    ],
    [
      'Link Gambar Alternatif',
      'Jika tidak menempel file gambar di Excel, kolom D juga tetap bisa diisi tautan Google Drive publik atau link gambar https://... secara manual.',
    ],
    ['PG', 'Isi Opsi A–E (minimal 2). Kunci Jawaban diisi huruf tunggal, misal: A, B, C, atau D.'],
    ['PG Kompleks', 'Isi Opsi A–E. Kunci Jawaban diisi beberapa huruf dipisah koma, misal: A,C atau A,B,D.'],
    [
      'Menjodohkan',
      'Isi kolom Pasangan Menjodohkan dengan format: Kiri 1 = Kanan 1 | Kiri 2 = Kanan 2 | Kiri 3 = Kanan 3.',
    ],
    ['Salah/Benar', 'Tulis pernyataan di Pertanyaan. Kunci Jawaban diisi Benar atau Salah.'],
    [
      'Isian Singkat',
      'Kunci Jawaban diisi jawaban singkat. Jika ada variasi jawaban benar, pisahkan dengan tanda | (contoh: 6|enam).',
    ],
    ...LMS_PRESET_IMAGES.map((img) => [img.id, `${img.title} (${img.subject}) — ${img.description}`]),
  ];

  guideRows.forEach((r, idx) => {
    const row = wsGuide.addRow(r);
    row.height = idx === 0 ? 28 : 34;
    row.eachCell((cell) => {
      if (idx === 0) {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
      } else {
        cell.font = { size: 10, color: { argb: 'FF111C18' } };
      }
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD8D4C8' } },
        bottom: { style: 'thin', color: { argb: 'FFD8D4C8' } },
        left: { style: 'thin', color: { argb: 'FFD8D4C8' } },
        right: { style: 'thin', color: { argb: 'FFD8D4C8' } },
      };
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Template_Upload_Soal_LMS_MI.xlsx';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// =============================================================================
// Item Analysis (Analisis Butir Soal) & Excel Exam Results Export
// =============================================================================

export interface LmsItemAnalysis {
  questionIndex: number;
  questionId: string;
  questionType: LmsQuestionType;
  questionText: string;
  imageUrl?: string;
  points: number;
  totalAttempts: number;
  correctCount: number;
  partialCount: number;
  wrongCount: number;
  correctPercentage: number;
  difficultyRating: 'Mudah' | 'Sedang' | 'Sukar';
  distractorCounts: Record<string, number>;
}

export function calculateExamItemAnalysis(
  questions: LmsQuestion[],
  submissions: LmsExamSubmissionRecord[]
): LmsItemAnalysis[] {
  return questions.map((q, idx) => {
    const nq = normalizeLmsQuestion(q);
    const totalAttempts = submissions.length;
    let correctCount = 0;
    let partialCount = 0;
    let wrongCount = 0;
    const distractorCounts: Record<string, number> = {};

    for (const sub of submissions) {
      const ans = sub.answers?.[q.id];
      const graded = gradeLmsQuestion(nq, ans);
      if (graded.status === 'correct') {
        correctCount += 1;
      } else if (graded.status === 'partial') {
        partialCount += 1;
      } else {
        wrongCount += 1;
      }

      // Option frequency analysis for PG
      if (nq.questionType === 'pg' && typeof ans === 'number' && ans >= 0 && ans < nq.options.length) {
        const letter = String.fromCharCode(65 + ans);
        distractorCounts[letter] = (distractorCounts[letter] || 0) + 1;
      } else if (nq.questionType === 'salah_benar' && typeof ans === 'number') {
        const label = ans === 0 ? 'Benar' : 'Salah';
        distractorCounts[label] = (distractorCounts[label] || 0) + 1;
      }
    }

    const correctRatio = totalAttempts > 0 ? (correctCount + partialCount * 0.5) / totalAttempts : 0;
    const correctPercentage = Math.round(correctRatio * 100);

    let difficultyRating: 'Mudah' | 'Sedang' | 'Sukar' = 'Sedang';
    if (correctPercentage >= 75) difficultyRating = 'Mudah';
    else if (correctPercentage < 30) difficultyRating = 'Sukar';

    return {
      questionIndex: idx + 1,
      questionId: q.id,
      questionType: nq.questionType,
      questionText: nq.questionText,
      imageUrl: nq.imageUrl,
      points: nq.points,
      totalAttempts,
      correctCount,
      partialCount,
      wrongCount,
      correctPercentage,
      difficultyRating,
      distractorCounts,
    };
  });
}

export function exportLmsExamResultsToExcel(
  exam: LmsExamRecord,
  submissions: LmsExamSubmissionRecord[],
  allClassStudents: StudentRecord[] = []
) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Rekap Nilai Siswa
  const studentMap = new Map(allClassStudents.map((s) => [s.id, s]));
  const rowsStudent: Array<(string | number)[]> = [];

  // If we have class students list, show all including those who have not yet submitted
  const processedStudentIds = new Set<string>();

  submissions.forEach((sub, idx) => {
    processedStudentIds.add(sub.studentId);
    const st = studentMap.get(sub.studentId);
    const nisn = st?.nisn || '-';
    const statusPass = sub.score >= exam.passingScore ? 'LULUS' : 'REMIDI';
    rowsStudent.push([
      idx + 1,
      nisn,
      sub.studentName,
      exam.className,
      sub.score,
      exam.passingScore,
      statusPass,
      sub.tabSwitches || 0,
      sub.submittedAt ? new Date(sub.submittedAt.seconds * 1000).toLocaleString('id-ID') : 'Selesai',
    ]);
  });

  // Students not submitted yet
  let unsubmittedIdx = rowsStudent.length;
  allClassStudents.forEach((st) => {
    if (!processedStudentIds.has(st.id)) {
      unsubmittedIdx += 1;
      rowsStudent.push([
        unsubmittedIdx,
        st.nisn || '-',
        st.fullName,
        st.className,
        0,
        exam.passingScore,
        'BELUM MENGERJAKAN',
        0,
        '-',
      ]);
    }
  });

  const headerMeta = [
    ['REKAPITULASI HASIL UJIAN LMS MADRASAH'],
    [`Judul Ujian: ${exam.title}`],
    [`Mata Pelajaran: ${exam.subject} | Kelas: ${exam.className}`],
    [`KKM / Nilai Kelulusan: ${exam.passingScore} | Durasi: ${exam.durationMinutes} Menit`],
    [`Tanggal Unduh: ${new Date().toLocaleDateString('id-ID')}`],
    [],
    [
      'No',
      'NISN',
      'Nama Siswa',
      'Kelas',
      'Nilai Akhir',
      'KKM',
      'Status Kelulusan',
      'Pelanggaran Layar (Pindah Tab)',
      'Waktu Submit',
    ],
  ];

  const wsRekap = XLSX.utils.aoa_to_sheet([...headerMeta, ...rowsStudent]);
  wsRekap['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 30 },
    { wch: 14 },
    { wch: 12 },
    { wch: 8 },
    { wch: 20 },
    { wch: 26 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRekap, 'Daftar Nilai');

  // Sheet 2: Analisis Butir Soal
  const itemAnalysis = calculateExamItemAnalysis(exam.questions, submissions);
  const rowsAnalysis: Array<(string | number)[]> = itemAnalysis.map((item) => [
    item.questionIndex,
    LMS_QUESTION_TYPE_SHORT[item.questionType] || item.questionType,
    item.questionText.slice(0, 80),
    item.points,
    item.totalAttempts,
    item.correctCount,
    item.partialCount,
    item.wrongCount,
    `${item.correctPercentage}%`,
    item.difficultyRating,
  ]);

  const wsAnalysis = XLSX.utils.aoa_to_sheet([
    ['ANALISIS BUTIR SOAL UJIAN LMS'],
    [`Ujian: ${exam.title} (${exam.subject})`],
    [`Jumlah Peserta Mengerjakan: ${submissions.length} Siswa`],
    [],
    [
      'No Soal',
      'Tipe Soal',
      'Ringkasan Pertanyaan',
      'Bobot Poin',
      'Total Menjawab',
      'Jumlah Benar',
      'Jumlah Sebagian',
      'Jumlah Salah',
      '% Benar',
      'Tingkat Kesukaran',
    ],
    ...rowsAnalysis,
  ]);
  wsAnalysis['!cols'] = [
    { wch: 8 },
    { wch: 16 },
    { wch: 45 },
    { wch: 12 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsAnalysis, 'Analisis Butir Soal');

  const safeFileName = `Rekap_Nilai_${exam.title.replace(/[^a-zA-Z0-9_-]/g, '_')}_${exam.className.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;
  XLSX.writeFile(wb, safeFileName);
}
