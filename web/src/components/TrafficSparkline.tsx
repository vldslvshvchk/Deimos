import type { SpeedPoint } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatSpeed(bps: number): string {
  return `${formatBytes(bps)}/s`;
}

export function formatAgo(iso: string | null, neverLabel: string): string {
  if (!iso) return neverLabel;
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export function TrafficSparkline({
  points,
  width = 132,
  height = 34,
}: {
  points: SpeedPoint[];
  width?: number;
  height?: number;
}) {
  const safe = points.length >= 2 ? points : [{ t: 0, downBps: 0, upBps: 0 }, { t: 1, downBps: 0, upBps: 0 }];
  let maxVal = 1024; // minimum 1 KB/s scale so idle stays flat
  for (const p of safe) {
    if (p.downBps > maxVal) maxVal = p.downBps;
    if (p.upBps > maxVal) maxVal = p.upBps;
  }

  const buildPath = (key: 'downBps' | 'upBps') => {
    const step = width / Math.max(1, safe.length - 1);
    return safe
      .map((p, idx) => {
        const x = (idx * step).toFixed(1);
        const y = (height - 2 - (p[key] / maxVal) * (height - 4)).toFixed(1);
        return `${idx === 0 ? 'M' : 'L'}${x},${y}`;
      })
      .join(' ');
  };

  const downLine = buildPath('downBps');
  const upLine = buildPath('upBps');
  const downArea = `${downLine} L${width},${height} L0,${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible rounded bg-canvas/80 px-0.5 py-0.5"
      aria-hidden="true"
    >
      <path d={downArea} fill="rgba(16, 185, 129, 0.14)" />
      <path d={downLine} fill="none" stroke="#10b981" strokeWidth="1.5" strokeLinejoin="round" />
      <path d={upLine} fill="none" stroke="#6366f1" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}
