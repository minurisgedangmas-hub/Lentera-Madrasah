import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Pin,
  Plus,
  Presentation,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { LIMITS } from '../lib/validation';
import {
  DRIVE_LINK_CATEGORIES,
  deleteDriveLink,
  getSafeHref,
  isValidHttpUrl,
  normalizeDriveUrl,
  saveDriveLink,
  toggleDriveLinkPin,
} from '../services/driveLinkService';
import { DriveLinkCategory, DriveLinkRecord } from '../types/school';

interface DriveLinksViewProps {
  links: DriveLinkRecord[];
  madrasahName?: string;
}

type CategoryFilter = 'semua' | 'pinned' | DriveLinkCategory;

function detectDriveItemType(url: string): {
  label: string;
  Icon: typeof FolderOpen;
  iconBg: string;
} {
  const lower = (url || '').toLowerCase();
  if (lower.includes('/folders/') || lower.includes('drive/u/')) {
    return {
      label: 'Folder Drive',
      Icon: FolderOpen,
      iconBg: 'bg-[#ECF6F1] text-[#064E3B]',
    };
  }
  if (lower.includes('spreadsheets') || lower.includes('docs.google.com/forms')) {
    return {
      label: lower.includes('/forms') ? 'Formulir' : 'Spreadsheet',
      Icon: FileSpreadsheet,
      iconBg: 'bg-[#ECF6F1] text-[#0F6E43]',
    };
  }
  if (lower.includes('presentation')) {
    return {
      label: 'Presentasi',
      Icon: Presentation,
      iconBg: 'bg-[#FEF7E8] text-[#9A6306]',
    };
  }
  if (lower.includes('document') || lower.includes('/file/d/')) {
    return {
      label: lower.includes('document') ? 'Dokumen' : 'File Drive',
      Icon: FileText,
      iconBg: 'bg-[#EEF4FA] text-[#1D4E89]',
    };
  }
  return {
    label: 'Penyimpanan',
    Icon: HardDrive,
    iconBg: 'bg-[#F5F3EC] text-[#064E3B]',
  };
}

function getHostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Tautan file';
  }
}

interface DriveLinkFormState {
  id?: string;
  title: string;
  url: string;
  category: DriveLinkCategory;
  notes: string;
  isPinned: boolean;
}

function createDefaultForm(): DriveLinkFormState {
  return {
    title: '',
    url: '',
    category: 'Arsip Madrasah',
    notes: '',
    isPinned: false,
  };
}

export function DriveLinksView({ links }: DriveLinksViewProps) {
  const { firebaseUser, profile } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('semua');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<DriveLinkFormState>(createDefaultForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const stats = useMemo(() => {
    const categories = new Set<string>();
    let pinned = 0;
    for (const item of links) {
      categories.add(item.category);
      if (item.isPinned) pinned += 1;
    }
    return {
      total: links.length,
      pinned,
      categories: categories.size,
    };
  }, [links]);

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = links.filter((item) => {
      if (categoryFilter === 'pinned' && !item.isPinned) return false;
      if (
        categoryFilter !== 'semua' &&
        categoryFilter !== 'pinned' &&
        item.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const aMs = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const bMs = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return bMs - aMs;
    });
  }, [links, searchQuery, categoryFilter]);

  const openCreateModal = () => {
    setForm(createDefaultForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: DriveLinkRecord) => {
    setForm({
      id: item.id,
      title: item.title,
      url: item.url,
      category: item.category,
      notes: item.notes || '',
      isPinned: Boolean(item.isPinned),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    if (form.title.trim().length < 2) {
      setFormError('Nama folder atau file wajib diisi (minimal 2 karakter).');
      return;
    }
    const normalized = normalizeDriveUrl(form.url);
    if (!isValidHttpUrl(normalized)) {
      setFormError('Link belum valid. Tempel link Google Drive lengkap (https://drive.google.com/...).');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await saveDriveLink(
        {
          id: form.id,
          title: form.title,
          url: normalized,
          category: form.category,
          notes: form.notes,
          isPinned: form.isPinned,
        },
        firebaseUser.uid,
        profile?.displayName || firebaseUser.displayName || 'Admin'
      );
      setModalOpen(false);
      setFeedback({
        type: 'success',
        message: form.id ? 'Link Drive berhasil diperbarui.' : 'Link Drive berhasil disimpan.',
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan link Drive.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (item: DriveLinkRecord) => {
    setBusyIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await toggleDriveLinkPin(item.id, !item.isPinned);
      setFeedback({
        type: 'success',
        message: !item.isPinned
          ? `"${item.title}" disematkan di paling atas.`
          : `Sematan "${item.title}" dilepas.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memperbarui sematan.',
      });
    } finally {
      setBusyIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleDelete = async (item: DriveLinkRecord) => {
    setBusyIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await deleteDriveLink(item.id);
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        message: `Link "${item.title}" berhasil dihapus.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menghapus link Drive.',
      });
    } finally {
      setBusyIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleCopyUrl = async (item: DriveLinkRecord) => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.id);
      setFeedback({
        type: 'success',
        message: 'Link Drive disalin ke clipboard.',
      });
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === item.id ? null : curr));
      }, 2000);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Gagal menyalin link di peramban ini.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Executive Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-[#062C21] bg-madrasah-lattice-dark border border-[#144D3C] text-[#F8F6F0] p-5 sm:p-6 shadow-xs">
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-[#F3D88B] text-xs font-semibold tracking-wide uppercase">
              <HardDrive className="w-4 h-4" />
              <span>Arsip &amp; Penyimpanan File</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Link Google Drive
            </h1>
            <p className="text-sm text-[#CDE4DB]">
              Simpan tautan folder dan dokumen penting madrasah. Sekali klik langsung menuju
              penyimpanan file Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="self-start sm:self-auto inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#D4A74A] hover:bg-[#E0B65C] text-[#062C21] text-xs sm:text-sm font-bold transition-colors shadow-xs shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Link</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Toast */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
            aria-label="Tutup pesan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Directory Surface */}
      <section className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl overflow-hidden">
        {/* Compact Summary + Search + Category Strip */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#EAE6DB] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm font-medium text-slate-600">
              <span className="font-mono tabular-nums font-bold text-slate-900">{stats.total}</span>{' '}
              link tersimpan
              <span aria-hidden="true" className="mx-1.5 text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums font-bold text-[#064E3B]">
                {stats.pinned}
              </span>{' '}
              disematkan
              <span aria-hidden="true" className="mx-1.5 text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums font-bold text-slate-900">
                {stats.categories}
              </span>{' '}
              kategori
            </p>
            <div className="relative w-full sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari folder, file, atau kategori..."
                className="w-full h-10 pl-9 pr-8 rounded-xl border border-[#DDD9CE] bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/15 focus:border-[#064E3B]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F2EFE8] overflow-x-auto">
            <button
              type="button"
              onClick={() => setCategoryFilter('semua')}
              className={`shrink-0 min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                categoryFilter === 'semua'
                  ? 'bg-white text-[#064E3B] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('pinned')}
              className={`shrink-0 inline-flex items-center gap-1 min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                categoryFilter === 'pinned'
                  ? 'bg-white text-[#064E3B] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Pin className="w-3 h-3" />
              <span>Disematkan</span>
            </button>
            {DRIVE_LINK_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`shrink-0 min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-white text-[#064E3B] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Empty State */}
        {filteredLinks.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F5F3EC] border border-[#DDD9CE] flex items-center justify-center text-[#064E3B]">
              <FolderOpen className="w-6 h-6" />
            </div>
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              {links.length === 0
                ? 'Belum ada link Drive tersimpan'
                : 'Tidak ada link yang sesuai filter'}
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              {links.length === 0
                ? 'Simpan link folder EMIS, BOS, Arsip Surat, atau dokumentasi madrasah agar bisa dibuka hanya dengan sekali klik.'
                : 'Coba ubah kata kunci pencarian atau pilih kategori lain.'}
            </p>
            {links.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Simpan Link Pertama</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EAE6DB]">
            {filteredLinks.map((item) => {
              const { label: typeLabel, Icon, iconBg } = detectDriveItemType(item.url);
              const safeHref = getSafeHref(item.url);
              const isBusy = Boolean(busyIds[item.id]);
              const isDeleting = confirmDeleteId === item.id;
              return (
                <article
                  key={item.id}
                  className={`px-4 sm:px-5 py-4 transition-colors flex flex-col sm:flex-row sm:items-center gap-3.5 ${
                    item.isPinned ? 'bg-[#F8FBF9]/70 hover:bg-[#F2F8F5]' : 'bg-[#FCFBF8] hover:bg-[#F7F4EC]'
                  }`}
                >
                  {/* Primary One-Click Link Area */}
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-start gap-3.5 flex-1 min-w-0 focus:outline-none"
                  >
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${iconBg}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <h3 className="text-[15px] font-semibold text-slate-900 group-hover:text-[#064E3B] transition-colors truncate">
                          {item.title}
                        </h3>
                        {item.isPinned && (
                          <Pin className="w-3.5 h-3.5 text-[#B4770E] shrink-0" aria-label="Disematkan" />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-medium text-slate-700">{item.category}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span>{typeLabel}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="truncate">{getHostnameLabel(item.url)}</span>
                      </p>
                      {item.notes && (
                        <p className="text-xs text-slate-500 line-clamp-2 pt-0.5 leading-relaxed">
                          {item.notes}
                        </p>
                      )}
                    </div>
                  </a>

                  {/* Actions: One-Click Buka + Management Icons */}
                  <div className="flex items-center justify-between sm:justify-end gap-2 pl-[58px] sm:pl-0 shrink-0">
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <span>Buka File</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTogglePin(item)}
                        className={`h-9 w-9 inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                          item.isPinned
                            ? 'text-[#B4770E] bg-[#FEF7E8] hover:bg-[#FCEEC9]'
                            : 'text-slate-400 hover:bg-[#EAE6DB]/70 hover:text-slate-700'
                        }`}
                        title={item.isPinned ? 'Lepas sematan' : 'Sematkan di atas'}
                        aria-label={item.isPinned ? 'Lepas sematan' : 'Sematkan di atas'}
                      >
                        <Pin className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(item)}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-[#EAE6DB]/70 hover:text-[#064E3B] transition-colors cursor-pointer"
                        title="Salin link"
                        aria-label="Salin link"
                      >
                        {copiedId === item.id ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-[#EAE6DB]/70 hover:text-[#064E3B] transition-colors cursor-pointer"
                        title="Edit link"
                        aria-label="Edit link"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      {isDeleting ? (
                        <div className="inline-flex items-center gap-1 ml-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(item)}
                            className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                          title="Hapus link"
                          aria-label="Hapus link"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-link-modal-title"
        >
          <div className="w-full max-w-lg bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 bg-[#062C21] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#F3D88B]" />
                <h2 id="drive-link-modal-title" className="text-base font-semibold">
                  {form.id ? 'Edit Link Google Drive' : 'Simpan Link Google Drive'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-white/75 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto">
              {formError && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="drive-link-title"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nama Folder / File <span className="text-rose-600">*</span>
                </label>
                <input
                  id="drive-link-title"
                  type="text"
                  required
                  maxLength={LIMITS.DRIVE_LINK_TITLE_MAX}
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Contoh: Arsip LPJ BOS 2026"
                  className="w-full h-11 px-3 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                />
              </div>

              <div>
                <label
                  htmlFor="drive-link-url"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Link Google Drive <span className="text-rose-600">*</span>
                </label>
                <input
                  id="drive-link-url"
                  type="text"
                  inputMode="url"
                  required
                  maxLength={LIMITS.DRIVE_LINK_URL_MAX}
                  value={form.url}
                  onChange={(e) => setForm((prev) => ({ ...prev, url: e.target.value }))}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full h-11 px-3 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                />
              </div>

              <div>
                <label
                  htmlFor="drive-link-category"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Kategori
                </label>
                <select
                  id="drive-link-category"
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      category: e.target.value as DriveLinkCategory,
                    }))
                  }
                  className="w-full h-11 px-3 rounded-xl border border-[#D4CFC2] bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                >
                  {DRIVE_LINK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="drive-link-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Keterangan Singkat (Opsional)
                </label>
                <textarea
                  id="drive-link-notes"
                  rows={2}
                  maxLength={LIMITS.DRIVE_LINK_NOTES_MAX}
                  value={form.notes}
                  onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Contoh: Berisi scan kwitansi dan bukti fisik triwulan 1–4"
                  className="w-full px-3 py-2 rounded-xl border border-[#D4CFC2] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#064E3B]/20 focus:border-[#064E3B]"
                />
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-[#DDD9CE] bg-[#F5F3EC] px-3.5 py-3 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-slate-900">Sematkan di paling atas</p>
                  <p className="text-[11px] text-slate-500">
                    Agar folder penting selalu mudah dijangkau sekali klik
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={form.isPinned}
                  onChange={(e) => setForm((prev) => ({ ...prev, isPinned: e.target.checked }))}
                  className="w-4 h-4 accent-[#064E3B] cursor-pointer"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE6DB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-[#D4CFC2] bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#08634B] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Menyimpan...' : form.id ? 'Simpan Perubahan' : 'Simpan Link'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
