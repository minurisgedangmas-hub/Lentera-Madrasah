import { Check, Palette, X } from 'lucide-react';

export type AppTheme = 'emerald' | 'navy' | 'amber' | 'teal' | 'purple' | 'slate';

export interface ThemeConfig {
  id: AppTheme;
  name: string;
  badge: string;
  primaryHex: string;
  primaryHoverHex: string;
  sidebarHex: string;
  sidebarSurfaceHex: string;
  sidebarActiveHex: string;
  sidebarBorderHex: string;
  sidebarFooterHex: string;
  accentHex: string;
  pageBgHex: string;
  headerBgHex: string;
  previewColor: string;
}

export const THEME_CONFIGS: Record<AppTheme, ThemeConfig> = {
  emerald: {
    id: 'emerald',
    name: 'Hijau Emerald Madrasah',
    badge: 'Klasik Kemenag',
    primaryHex: '#064E3B',
    primaryHoverHex: '#04392B',
    sidebarHex: '#062C21',
    sidebarSurfaceHex: '#0B3C2E',
    sidebarActiveHex: '#0F533F',
    sidebarBorderHex: '#144D3C',
    sidebarFooterHex: '#04231A',
    accentHex: '#F3D88B',
    pageBgHex: '#F1F0EA',
    headerBgHex: '#FAF9F5',
    previewColor: '#064E3B',
  },
  navy: {
    id: 'navy',
    name: 'Biru Navy Profesional',
    badge: 'Modern Akademik',
    primaryHex: '#1E3A8A',
    primaryHoverHex: '#172554',
    sidebarHex: '#0F172A',
    sidebarSurfaceHex: '#1E293B',
    sidebarActiveHex: '#1E3A8A',
    sidebarBorderHex: '#334155',
    sidebarFooterHex: '#090F1E',
    accentHex: '#93C5FD',
    pageBgHex: '#EEF2F8',
    headerBgHex: '#F8FAFC',
    previewColor: '#1E3A8A',
  },
  amber: {
    id: 'amber',
    name: 'Emas Hangat Nusantara',
    badge: 'Hangat & Elegan',
    primaryHex: '#9A3412',
    primaryHoverHex: '#7C2D12',
    sidebarHex: '#3B1806',
    sidebarSurfaceHex: '#55240B',
    sidebarActiveHex: '#7C2D12',
    sidebarBorderHex: '#6E3213',
    sidebarFooterHex: '#291004',
    accentHex: '#FDE68A',
    pageBgHex: '#FAF4EB',
    headerBgHex: '#FFFBF5',
    previewColor: '#B45309',
  },
  teal: {
    id: 'teal',
    name: 'Teal Samudera',
    badge: 'Segar & Bersih',
    primaryHex: '#0F766E',
    primaryHoverHex: '#115E59',
    sidebarHex: '#042F2E',
    sidebarSurfaceHex: '#0B4644',
    sidebarActiveHex: '#0F766E',
    sidebarBorderHex: '#135D59',
    sidebarFooterHex: '#022221',
    accentHex: '#99F6E4',
    pageBgHex: '#ECF6F4',
    headerBgHex: '#F7FCFB',
    previewColor: '#0F766E',
  },
  purple: {
    id: 'purple',
    name: 'Ungu Royal Madrasah',
    badge: 'Berwibawa & Unik',
    primaryHex: '#5B21B6',
    primaryHoverHex: '#4C1D95',
    sidebarHex: '#1E1035',
    sidebarSurfaceHex: '#2E1852',
    sidebarActiveHex: '#4C1D95',
    sidebarBorderHex: '#3F236D',
    sidebarFooterHex: '#140926',
    accentHex: '#DDD6FE',
    pageBgHex: '#F4F1FA',
    headerBgHex: '#FBF9FF',
    previewColor: '#6D28D9',
  },
  slate: {
    id: 'slate',
    name: 'Slate Minimalis',
    badge: 'Netral Modern',
    primaryHex: '#334155',
    primaryHoverHex: '#1E293B',
    sidebarHex: '#111827',
    sidebarSurfaceHex: '#1F2937',
    sidebarActiveHex: '#374151',
    sidebarBorderHex: '#374151',
    sidebarFooterHex: '#0B0F19',
    accentHex: '#E2E8F0',
    pageBgHex: '#F1F5F9',
    headerBgHex: '#F8FAFC',
    previewColor: '#334155',
  },
};

const THEME_STORAGE_KEY = 'lentera_madrasah_theme_v1';

export function getSavedTheme(): AppTheme {
  if (typeof window === 'undefined') return 'emerald';
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && raw in THEME_CONFIGS) {
      return raw as AppTheme;
    }
  } catch {
    // Ignore storage error
  }
  return 'emerald';
}

export function setSavedTheme(theme: AppTheme) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage error
  }
}

export function applyThemeToDocument(theme: AppTheme) {
  if (typeof document === 'undefined') return;
  const cfg = THEME_CONFIGS[theme] || THEME_CONFIGS.emerald;
  const root = document.documentElement;
  root.setAttribute('data-app-theme', cfg.id);
  root.style.setProperty('--theme-primary', cfg.primaryHex);
  root.style.setProperty('--theme-primary-hover', cfg.primaryHoverHex);
  root.style.setProperty('--theme-sidebar-bg', cfg.sidebarHex);
  root.style.setProperty('--theme-sidebar-surface', cfg.sidebarSurfaceHex);
  root.style.setProperty('--theme-sidebar-active', cfg.sidebarActiveHex);
  root.style.setProperty('--theme-sidebar-border', cfg.sidebarBorderHex);
  root.style.setProperty('--theme-sidebar-footer', cfg.sidebarFooterHex);
  root.style.setProperty('--theme-accent', cfg.accentHex);
  root.style.setProperty('--theme-page-bg', cfg.pageBgHex);
  root.style.setProperty('--theme-header-bg', cfg.headerBgHex);
}

export function ThemeSelectorModal({
  isOpen,
  onClose,
  currentTheme,
  onSelectTheme,
}: {
  isOpen: boolean;
  onClose: () => void;
  currentTheme: AppTheme;
  onSelectTheme: (t: AppTheme) => void;
}) {
  if (!isOpen) return null;

  const activeCfg = THEME_CONFIGS[currentTheme] || THEME_CONFIGS.emerald;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#FCFBF8] border border-[#DDD9CE] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EAE6DB] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-sm"
              style={{ backgroundColor: activeCfg.primaryHex }}
            >
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Pilih Tema Aplikasi</h2>
              <p className="text-[11px] text-slate-500">Tema aktif: {activeCfg.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pilihan tema"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          Sesuaikan nuansa warna sidebar, latar halaman, dan tombol utama Lentera Madrasah sesuai identitas lembaga Anda.
        </p>

        <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
          {(Object.values(THEME_CONFIGS) as ThemeConfig[]).map((t) => {
            const active = currentTheme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onSelectTheme(t.id);
                }}
                className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all cursor-pointer text-left ${
                  active
                    ? 'bg-white shadow-sm'
                    : 'border-[#DDD9CE] bg-white hover:bg-[#F5F3EC]'
                }`}
                style={
                  active
                    ? {
                        borderColor: t.primaryHex,
                        boxShadow: `0 0 0 1px ${t.primaryHex}`,
                      }
                    : undefined
                }
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center -space-x-1.5 shrink-0">
                    <span
                      className="w-7 h-7 rounded-full border-2 border-white shadow-sm"
                      style={{ backgroundColor: t.sidebarHex }}
                    />
                    <span
                      className="w-5 h-5 rounded-full border-2 border-white shadow-sm"
                      style={{ backgroundColor: t.accentHex }}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{t.name}</p>
                    <span className="inline-block text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded mt-0.5">
                      {t.badge}
                    </span>
                  </div>
                </div>
                {active && (
                  <div
                    className="w-6 h-6 rounded-full text-white flex items-center justify-center shrink-0"
                    style={{ backgroundColor: t.primaryHex }}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="pt-1 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-xl text-[#FAF8F2] text-xs font-semibold cursor-pointer transition-opacity hover:opacity-95"
            style={{ backgroundColor: activeCfg.primaryHex }}
          >
            Selesai &amp; Terapkan Tema
          </button>
        </div>
      </div>
    </div>
  );
}
