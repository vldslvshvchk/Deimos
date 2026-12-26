import { useState } from 'react';
import { ArrowUpCircle, Check, Copy, ExternalLink, X } from 'lucide-react';
import type { Dict } from '../i18n';
import type { UpdateCheckResult } from '../types';

interface UpdateBannerProps {
  update: UpdateCheckResult;
  t: Dict;
  onDismiss: () => void;
}

export function UpdateBanner({ update, t, onDismiss }: UpdateBannerProps) {
  const [copied, setCopied] = useState(false);

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(update.updateCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="mb-6 rounded-xl border border-accent/35 bg-accent-soft p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <ArrowUpCircle className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.updateAvailableTitle}
              </span>
              <span className="rounded bg-surface px-2 py-0.5 font-mono text-xs text-slate-700 dark:text-slate-200">
                v{update.currentVersion} → v{update.latestVersion}
              </span>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label={t.updateDismiss}
              title={t.updateDismiss}
              className="rounded-md p-1 text-slate-500 transition hover:bg-surface/80 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-slate-200">
              {update.updateCommand}
            </code>
            <button
              type="button"
              onClick={() => void copyCommand()}
              className="btn-primary shrink-0 px-3 py-1.5 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t.copied : t.updateCopyCmd}
            </button>
            {update.releaseUrl && (
              <a
                href={update.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t.updateReleaseNotes}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
