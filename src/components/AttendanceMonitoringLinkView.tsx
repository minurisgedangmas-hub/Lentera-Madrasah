import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { isValidHttpsUrl } from '../lib/validation';

export interface AttendanceMonitoringLinkRecord {
  id: string;
  title: string;
  category: 'Kelas I' | 'Kelas II' | 'Kelas III' | 'Kelas IV' | 'Kelas V' | 'Kelas VI' | 'Madrasah' | 'Lainnya';
  url: string;
  description: string;
  isPinned: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

const STORAGE_KEY = 'lentera_madrasah_attendance_monitoring_links_v1';

export function AttendanceMonitoringLinkView({
  madrasahName,
  isAdmin = false,
}: {
  madrasahName?: string;
  isAdmin?: boolean;
}) {
  const { firebaseUser, profile } = useAuth();

  const [links, setLinks] = useState<AttendanceMonitoringLinkRecord[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'att_link_1',
        title: 'Link Pantau Rekap Absensi Siswa Madrasah (Google Sheets)',
        category: 'Madrasah',
        url: 'https://docs.google.com/spreadsheets/d/sample-attendance-madrasah',
        description: 'Lembar kerja utama rekapitulasi pantau kehadiran siswa MI Nurul Islam Gedangmas.',
        isPinned: true,
        createdBy: 'admin',
        createdByName: 'Administrator',
        createdAt: '2026-12-01',
      },
    ];
  });

  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AttendanceMonitoringLinkRecord['category']>('Madrasah');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCat, setFilterCat] = useState<string>('Semua');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const saveToStorage = (updated: AttendanceMonitoringLinkRecord[]) => {
    setLinks(updated);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !url.trim()) {
      setFeedback({ type: 'error', text: 'Judul dan URL link wajib diisi.' });
      return;
    }
    const cleanUrl = url.trim();
    if (!isValidHttpsUrl(cleanUrl)) {
      setFeedback({ type: 'error', text: 'URL harus diawali dengan https://.' });
      return;
    }

    const newRecord: AttendanceMonitoringLinkRecord = {
      id: `att_link_${Date.now()}`,
      title: title.trim(),
      category,
      url: cleanUrl,
      description: description.trim(),
      isPinned,
      createdBy: firebaseUser?.uid || 'system',
      createdByName: profile?.displayName || 'Operator',
      createdAt: new Date().toISOString().slice(0, 10),
    };

    saveToStorage([newRecord, ...links]);
    setTitle('');
    setUrl('');
    setDescription('');
    setIsPinned(false);
    setFormOpen(false);
    setFeedback({ type: 'success', text: 'Link pantau absensi berhasil ditambahkan.' });
  };

  const handleDelete = (id: string) => {
    const updated = links.filter((l) => l.id !== id);
    saveToStorage(updated);
    setFeedback({ type: 'success', text: 'Link pantau absensi berhasil dihapus.' });
  };

  const handleCopy = async (id: string, targetUrl: string) => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setFeedback({ type: 'error', text: 'Gagal menyalin tautan.' });
    }
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return links.filter((l) => {
      if (filterCat !== 'Semua' && l.category !== filterCat) return false;
      if (!q) return true;
      return l.title.toLowerCase().includes(q) || l.description.toLowerCase().includes(q);
    });
  }, [links, filterCat, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="bg-[#062C21] bg-madrasah-lattice-dark text-[#FAF8F2] rounded-xl p-6 border border-[#144D3C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F3D88B]">
            {madrasahName || 'MI Nurul Islam Gedangmas'} · Pemantauan Kehadiran
          </p>
          <h1 className="font-display text-2xl font-bold text-[#FAF8F2] mt-0.5">
            Link Pantau Absensi Siswa
          </h1>
          <p className="text-xs sm:text-sm text-[#C6DDD4] mt-1 max-w-2xl">
            Simpan dan akses tautan Google Sheets, Google Drive, atau dashboard eksternal untuk memantau rekap absensi dan kehadiran siswa madrasah secara terpadu.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D4A74A] text-[#062C21] text-sm font-semibold hover:bg-[#DFB763] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Link Pantau</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {isAdmin && formOpen && (
        <form onSubmit={handleAddLink} className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-6 space-y-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-[#EAE6DB] pb-3">
            <h2 className="font-display text-base font-bold text-slate-900">Tambah Link Pantau Absensi Baru</h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-900 font-medium"
            >
              Batal
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Link / Keterangan Singkat *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Rekap Absensi Kelas IV A Bulan Desember 2026"
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori Kelas / Ruang</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm"
              >
                {['Madrasah', 'Kelas I', 'Kelas II', 'Kelas III', 'Kelas IV', 'Kelas V', 'Kelas VI', 'Lainnya'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">URL / Link Google Drive / Sheets *</label>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm font-mono"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi Tambahan (Opsional)</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Catatan mengenai link pemantauan ini..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#D4CFC2] bg-white text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="rounded border-[#D4CFC2] text-[#064E3B]"
              />
              <span>Sematkan di bagian atas</span>
            </label>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-sm font-semibold hover:bg-[#04392B] transition-colors cursor-pointer"
            >
              Simpan Link Pantau
            </button>
          </div>
        </form>
      )}

      <div className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul link pantau absensi..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs sm:text-sm text-slate-900"
          />
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E9E6DC] rounded-lg border border-[#D8D3C6]">
          {['Semua', 'Madrasah', 'Kelas I', 'Kelas II', 'Kelas III', 'Kelas IV', 'Kelas V', 'Kelas VI'].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                filterCat === cat ? 'bg-[#064E3B] text-[#FAF8F2]' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.length === 0 ? (
          <div className="md:col-span-2 bg-[#FCFBF8] border border-[#DDD9CE] rounded-xl p-10 text-center">
            <FolderOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-800">Belum ada link pantau absensi</p>
            <p className="text-xs text-slate-500 mt-1">
              {isAdmin ? 'Klik "Tambah Link Pantau" di atas untuk menambahkan tautan Google Drive / Sheets absensi.' : 'Belum ada tautan pemantauan absensi yang dibagikan.'}
            </p>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className={`bg-[#FCFBF8] border rounded-xl p-5 flex flex-col justify-between gap-4 transition-shadow ${
                item.isPinned ? 'border-[#D4A74A] shadow-xs' : 'border-[#DDD9CE]'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-[#E4EFE9] text-[#064E3B]">
                    {item.category}
                  </span>
                  {item.isPinned && (
                    <span className="text-[11px] font-semibold text-amber-800">★ Disematkan</span>
                  )}
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">{item.title}</h3>
                {item.description && (
                  <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>
                )}
                <p className="text-[11px] font-mono text-slate-400 break-all">{item.url}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EFECE2]">
                <div className="flex items-center gap-2">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#064E3B] text-[#FAF8F2] text-xs font-semibold hover:bg-[#04392B] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F3D88B]" />
                    <span>Buka Link Pantau</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, item.url)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#D4CFC2] bg-white text-xs font-medium text-slate-700 hover:bg-[#F5F3EC]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedId === item.id ? 'Tersalin!' : 'Salin'}</span>
                  </button>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                    title="Hapus"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
