import { Monitor, Moon, Sun } from 'lucide-react';
import type { Dict } from '../i18n';
import type { ThemeMode } from '../types';

interface ThemeToggleProps {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
  t: Dict;
  showLabels?: boolean;
  fullWidth?: boolean;
}

export function ThemeToggle({
  mode,
  onChange,
  t,
  showLabels = false,
  fullWidth = false,
}: ThemeToggleProps) {
  const items: Array<{ id: ThemeMode; label: string; icon: React.ReactNode }> = [
    { id: 'light', label: t.themeLight, icon: <Sun className="h-3.5 w-3.5" /> },
    { id: 'auto', label: t.themeAuto, icon: <Monitor className="h-3.5 w-3.5" /> },
    { id: 'dark', label: t.themeDark, icon: <Moon className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      role="group"
      aria-label={t.themeLabel}
      className={`inline-flex items-center gap-0.5 rounded-lg border border-line bg-elevated p-0.5 ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {items.map((item) => {
        const active = mode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            title={item.label}
            aria-label={item.label}
            aria-pressed={active}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              fullWidth ? 'flex-1' : ''
            } ${
              active
                ? 'bg-surface text-slate-900 shadow-sm dark:bg-canvas dark:text-white'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {item.icon}
            {showLabels && <span>{item.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
