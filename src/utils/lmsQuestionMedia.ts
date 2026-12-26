import imgWudhu from '../assets/images/lms_wudhu_fiqih_1796375391240.jpg';
import imgSholat from '../assets/images/lms_sholat_gerakan_1796375392499.jpg';
import imgPecahan from '../assets/images/lms_pecahan_geometri_1796375391056.jpg';
import imgEkosistem from '../assets/images/lms_ekosistem_ipas_1796375391997.jpg';
import imgJam from '../assets/images/lms_jam_pengukuran_1796375390651.jpg';
import imgPeta from '../assets/images/lms_peta_nusantara_1796375393000.jpg';
import { LmsQuestion } from '../types/school';

export interface LmsPresetImage {
  id: string;
  title: string;
  subject: string;
  description: string;
  src: string;
}

export const LMS_PRESET_IMAGES: LmsPresetImage[] = [
  {
    id: 'preset:wudhu',
    title: 'Tata Cara & Urutan Wudhu',
    subject: 'Fikih / PAI',
    description: 'Ilustrasi 4 tahapan berwudhu: membasuh tangan, wajah, lengan, hingga mengusap kepala.',
    src: imgWudhu,
  },
  {
    id: 'preset:sholat',
    title: 'Gerakan Shalat (Berdiri, Ruku, Sujud)',
    subject: 'Fikih / PAI',
    description: 'Peragaan posisi berdiri (qiyam), ruku, dan sujud di atas sajadah dengan tertib.',
    src: imgSholat,
  },
  {
    id: 'preset:pecahan',
    title: 'Diagram Pecahan & Bangun Ruang',
    subject: 'Matematika',
    description: 'Lingkaran pecahan 1/2, 1/4, 3/4 beserta gambar kubus, prisma segitiga, dan tabung.',
    src: imgPecahan,
  },
  {
    id: 'preset:ekosistem',
    title: 'Fotosintesis & Ekosistem Tumbuhan',
    subject: 'IPAS / Sains',
    description: 'Proses penyerapan air oleh akar, sinar matahari, daun hijau, bunga, dan kupu-kupu.',
    src: imgEkosistem,
  },
  {
    id: 'preset:jam',
    title: 'Jam Analog, Penggaris & Timbangan',
    subject: 'Matematika',
    description: 'Media alat ukur waktu (jam), panjang (penggaris cm), dan berat (timbangan neraca).',
    src: imgJam,
  },
  {
    id: 'preset:peta',
    title: 'Peta Kepulauan Nusantara & Kompas',
    subject: 'IPAS / Pendidikan Pancasila',
    description: 'Peta wilayah kepulauan Indonesia lengkap dengan arah mata angin dan nama pulau utama.',
    src: imgPeta,
  },
];

const PRESET_MAP = new Map<string, string>(
  LMS_PRESET_IMAGES.map((item) => [item.id.toLowerCase(), item.src])
);

export function resolveLmsPresetImageSrc(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const key = rawUrl.trim().toLowerCase();
  return PRESET_MAP.get(key) || null;
}

export function isLmsMediaRef(rawUrl?: string): boolean {
  return Boolean(rawUrl && rawUrl.trim().toLowerCase().startsWith('lmsmedia:'));
}

const lmsMediaMemoryCache = new Map<string, string>();
const lmsMediaInflight = new Map<string, Promise<string | null>>();

export function getCachedLmsMediaSync(rawRef?: string): string | null {
  if (!rawRef) return null;
  return lmsMediaMemoryCache.get(rawRef.trim().toLowerCase()) || null;
}

export async function resolveLmsMediaWithCache(
  rawRef: string,
  fetcher: (mediaRef: string) => Promise<string | null>
): Promise<string | null> {
  const key = rawRef.trim().toLowerCase();
  const cached = lmsMediaMemoryCache.get(key);
  if (cached) return cached;

  const inflight = lmsMediaInflight.get(key);
  if (inflight) return inflight;

  const req = fetcher(rawRef)
    .then((result) => {
      if (result) {
        lmsMediaMemoryCache.set(key, result);
      }
      return result;
    })
    .finally(() => {
      lmsMediaInflight.delete(key);
    });

  lmsMediaInflight.set(key, req);
  return req;
}

export async function sha256HexFromBytes(bytes: Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return `${bytes.byteLength}_${bytes[0] ?? 0}_${bytes[bytes.byteLength - 1] ?? 0}`;
  }
  const bufferCopy = bytes.slice().buffer;
  const digest = await crypto.subtle.digest('SHA-256', bufferCopy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

const presetHashToIdCache = new Map<string, string>();
const presetBase64Cache = new Map<string, { base64: string; extension: 'jpeg' | 'png' }>();

export async function fetchPresetImageForExcel(
  presetId: string
): Promise<{ base64: string; extension: 'jpeg' | 'png' } | null> {
  const key = presetId.trim().toLowerCase();
  const cached = presetBase64Cache.get(key);
  if (cached) return cached;

  const src = resolveLmsPresetImageSrc(key);
  if (!src) return null;

  const response = await fetch(src);
  if (!response.ok) return null;
  const arrayBuf = await response.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  const hash = await sha256HexFromBytes(bytes);
  presetHashToIdCache.set(hash, key);

  const ext: 'jpeg' | 'png' = src.toLowerCase().includes('.png') ? 'png' : 'jpeg';
  const payload = {
    base64: `data:image/${ext};base64,${uint8ToBase64(bytes)}`,
    extension: ext,
  };
  presetBase64Cache.set(key, payload);
  return payload;
}

async function ensureAllPresetHashes(): Promise<void> {
  if (presetHashToIdCache.size >= LMS_PRESET_IMAGES.length) return;
  await Promise.all(
    LMS_PRESET_IMAGES.map((item) => fetchPresetImageForExcel(item.id).catch(() => null))
  );
}

export async function matchPresetImageByBytes(bytes: Uint8Array): Promise<string | null> {
  try {
    await ensureAllPresetHashes();
    const hash = await sha256HexFromBytes(bytes);
    return presetHashToIdCache.get(hash) || null;
  } catch {
    return null;
  }
}

export async function compressExcelImageToDataUrl(
  rawBytes: Uint8Array | ArrayBuffer,
  extension?: string
): Promise<string> {
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const lowerExt = String(extension || 'png').toLowerCase();
  const inputMime =
    lowerExt === 'jpg' || lowerExt === 'jpeg'
      ? 'image/jpeg'
      : lowerExt === 'gif'
      ? 'image/gif'
      : lowerExt === 'webp'
      ? 'image/webp'
      : 'image/png';

  const copyBuf = bytes.slice().buffer;
  const blob = new Blob([copyBuf], { type: inputMime });

  // Fast path if already small enough and standard raster format
  if (bytes.byteLength <= 75000 && ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(inputMime)) {
    const directUrl = `data:${inputMime};base64,${uint8ToBase64(bytes)}`;
    if (directUrl.length <= 125000) {
      return directUrl;
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar dari file Excel.'));
      el.src = objectUrl;
    });

    const attempts: Array<{ maxDim: number; quality: number; mime: string }> = [
      { maxDim: 640, quality: 0.8, mime: 'image/webp' },
      { maxDim: 540, quality: 0.72, mime: 'image/jpeg' },
      { maxDim: 440, quality: 0.62, mime: 'image/jpeg' },
      { maxDim: 340, quality: 0.52, mime: 'image/jpeg' },
    ];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas tidak tersedia untuk mengompres gambar Excel.');
    }

    for (const attempt of attempts) {
      const srcW = img.naturalWidth || img.width || 400;
      const srcH = img.naturalHeight || img.height || 300;
      const scale = Math.min(1, attempt.maxDim / Math.max(srcW, srcH));
      canvas.width = Math.max(1, Math.round(srcW * scale));
      canvas.height = Math.max(1, Math.round(srcH * scale));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const outUrl = canvas.toDataURL(attempt.mime, attempt.quality);
      if (outUrl.startsWith('data:image/') && outUrl.length <= 125000) {
        return outUrl;
      }
    }

    const fallbackUrl = canvas.toDataURL('image/jpeg', 0.42);
    if (fallbackUrl.length <= 135000) {
      return fallbackUrl;
    }
    throw new Error('Ukuran gambar terlalu besar setelah dikompres.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface LmsIllustratedTemplatePack {
  id: string;
  title: string;
  subject: string;
  description: string;
  previewImageId: string;
  questions: Array<Omit<LmsQuestion, 'id'>>;
}

export const LMS_ILLUSTRATED_TEMPLATE_PACKS: LmsIllustratedTemplatePack[] = [
  {
    id: 'campuran_mi',
    title: 'Paket Tematik MI Bergambar (6 Ilustrasi)',
    subject: 'Tematik / Lintas Mapel',
    description: 'Berisi 6 soal interaktif (PG, PG Kompleks, Menjodohkan, Salah/Benar, Isian) lengkap dengan seluruh gambar ilustrasi.',
    previewImageId: 'preset:wudhu',
    questions: [
      {
        questionType: 'pg',
        questionText: 'Perhatikan gambar tata cara berwudhu berikut! Manakah urutan gerakan yang ditunjukkan pada langkah ke-2?',
        imageUrl: 'preset:wudhu',
        options: ['Membasuh kedua kaki', 'Membasuh seluruh wajah', 'Mengusap telinga', 'Berkumur-kumur'],
        correctAnswer: 1,
        points: 15,
      },
      {
        questionType: 'pg_kompleks',
        questionText: 'Amati ilustrasi gerakan shalat di bawah ini! Pilih DUA gerakan shalat yang tampak pada gambar beserta bacaan tasbihnya yang tepat.',
        imageUrl: 'preset:sholat',
        options: [
          'Ruku dengan membaca Subhana rabbiyal adzimi wabihamdih',
          'Duduk tasyahud akhir',
          'Sujud dengan membaca Subhana rabbiyal a\'la wabihamdih',
          'Salam ke kanan dan ke kiri',
        ],
        correctAnswer: 0,
        correctAnswers: [0, 2],
        points: 20,
      },
      {
        questionType: 'pg',
        questionText: 'Perhatikan gambar diagram pecahan dan bangun ruang berikut! Lingkaran berwarna merah terbagi menjadi 4 bagian yang menunjukkan nilai pecahan...',
        imageUrl: 'preset:pecahan',
        options: ['1/2 (satu per dua)', '1/4 (satu per empat)', '3/4 (tiga per empat)', '4/5 (empat per lima)'],
        correctAnswer: 2,
        points: 15,
      },
      {
        questionType: 'menjodohkan',
        questionText: 'Berdasarkan diagram fotosintesis dan ekosistem berikut, pasangkan komponen di kiri dengan perannya di kanan!',
        imageUrl: 'preset:ekosistem',
        options: [],
        correctAnswer: 0,
        matchingPairs: [
          { left: 'Akar tumbuhan', right: 'Menyerap air dan mineral dari tanah' },
          { left: 'Daun berklorofil', right: 'Tempat berlangsungnya fotosintesis' },
          { left: 'Cahaya matahari', right: 'Sumber energi utama pembuat makanan' },
        ],
        points: 20,
      },
      {
        questionType: 'salah_benar',
        questionText: 'Perhatikan gambar alat ukur berikut! Timbangan neraca pada sisi kanan gambar digunakan untuk mengukur panjang benda dalam satuan sentimeter.',
        imageUrl: 'preset:jam',
        options: ['Benar', 'Salah'],
        correctAnswer: 1,
        points: 15,
      },
      {
        questionType: 'isian_singkat',
        questionText: 'Berdasarkan peta kepulauan Indonesia di atas, pulau besar yang terletak di sebelah barat Pulau Jawa dan berbatasan langsung dengan Selat Sunda adalah Pulau ...',
        imageUrl: 'preset:peta',
        options: [],
        correctAnswer: 0,
        acceptedAnswers: ['Sumatera', 'Sumatra', 'Pulau Sumatera', 'Pulau Sumatra'],
        points: 15,
      },
    ],
  },
  {
    id: 'fikih_ibadah',
    title: 'Paket Fikih Ibadah Bergambar',
    subject: 'Fikih',
    description: 'Latihan soal Wudhu & Shalat dilengkapi gambar peragaan agar siswa lebih mudah memahami urutan dan gerakan ibadah.',
    previewImageId: 'preset:sholat',
    questions: [
      {
        questionType: 'pg',
        questionText: 'Amati gambar tahapan wudhu di bawah ini! Anggota tubuh yang dibasuh pada langkah nomor 3 adalah...',
        imageUrl: 'preset:wudhu',
        options: [
          'Kedua lengan hingga siku',
          'Sebagian rambut kepala',
          'Kedua telapak kaki',
          'Kedua daun telinga',
        ],
        correctAnswer: 0,
        points: 25,
      },
      {
        questionType: 'salah_benar',
        questionText: 'Berdasarkan gambar gerakan wudhu, membasuh wajah dilakukan sebelum membasuh kedua lengan sampai siku.',
        imageUrl: 'preset:wudhu',
        options: ['Benar', 'Salah'],
        correctAnswer: 0,
        points: 25,
      },
      {
        questionType: 'menjodohkan',
        questionText: 'Perhatikan gambar tiga posisi shalat berikut! Pasangkan gerakan shalat dengan bacaan dzikir yang sesuai.',
        imageUrl: 'preset:sholat',
        options: [],
        correctAnswer: 0,
        matchingPairs: [
          { left: 'Ruku (membungkuk)', right: 'Subhana rabbiyal adzim' },
          { left: 'Sujud di atas sajadah', right: 'Subhana rabbiyal a\'la' },
          { left: 'Qiyam (berdiri tegak)', right: 'Membaca Surah Al-Fatihah' },
        ],
        points: 25,
      },
      {
        questionType: 'isian_singkat',
        questionText: 'Perhatikan gambar gerakan shalat ke-3 (paling kanan). Gerakan meletakkan dahi, hidung, kedua telapak tangan, lutut, dan ujung jari kaki ke sajadah disebut ...',
        imageUrl: 'preset:sholat',
        options: [],
        correctAnswer: 0,
        acceptedAnswers: ['sujud', 'gerakan sujud'],
        points: 25,
      },
    ],
  },
  {
    id: 'matematika_sains',
    title: 'Paket Matematika & IPAS Bergambar',
    subject: 'Matematika / IPAS',
    description: 'Kumpulan soal pecahan, bangun ruang, alat ukur, dan fotosintesis dengan diagram visual.',
    previewImageId: 'preset:pecahan',
    questions: [
      {
        questionType: 'pg_kompleks',
        questionText: 'Perhatikan diagram bangun ruang di sebelah kanan! Manakah bangun ruang yang termasuk dalam gambar tersebut? (Pilih 2 jawaban benar)',
        imageUrl: 'preset:pecahan',
        options: ['Kubus (Cube)', 'Bola', 'Tabung (Cylinder)', 'Kerucut'],
        correctAnswer: 0,
        correctAnswers: [0, 2],
        points: 25,
      },
      {
        questionType: 'menjodohkan',
        questionText: 'Perhatikan gambar alat ukur berikut! Pasangkan gambar alat ukur dengan satuan besaran yang tepat.',
        imageUrl: 'preset:jam',
        options: [],
        correctAnswer: 0,
        matchingPairs: [
          { left: 'Jam analog', right: 'Jam / Menit / Detik (Waktu)' },
          { left: 'Penggaris kayu', right: 'Sentimeter / cm (Panjang)' },
          { left: 'Timbangan neraca', right: 'Gram / Kilogram (Massa)' },
        ],
        points: 25,
      },
      {
        questionType: 'pg',
        questionText: 'Berdasarkan diagram proses fotosintesis di bawah ini, gas yang dilepaskan tumbuhan ke udara sehingga bermanfaat bagi pernapasan makhluk hidup adalah...',
        imageUrl: 'preset:ekosistem',
        options: ['Karbon dioksida (CO2)', 'Oksigen (O2)', 'Nitrogen', 'Uap belerang'],
        correctAnswer: 1,
        points: 25,
      },
      {
        questionType: 'isian_singkat',
        questionText: 'Amati diagram pecahan! Jika satu lingkaran utuh dibagi menjadi 4 bagian sama besar dan diambil 1 bagian, maka nilainya ditulis sebagai pecahan ...',
        imageUrl: 'preset:pecahan',
        options: [],
        correctAnswer: 0,
        acceptedAnswers: ['1/4', 'seperempat', 'satu per empat'],
        points: 25,
      },
    ],
  },
];
