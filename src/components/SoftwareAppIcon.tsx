import { useEffect, useState } from 'react';
import type { SoftwareAppBadge } from '../../shared/softwareIcons';

interface ResolvedIconPayload {
  found: boolean;
  slug?: string;
  title?: string;
  hex?: string;
  svgPath?: string;
}

const remoteIconCache = new Map<string, ResolvedIconPayload>();
const inflightLookups = new Map<string, Promise<ResolvedIconPayload>>();

export function getCachedResolvedIcon(query: string): ResolvedIconPayload | undefined {
  return remoteIconCache.get(query.toLowerCase());
}

export function fetchSoftwareIcon(query: string): Promise<ResolvedIconPayload> {
  const key = query.toLowerCase();
  const cached = remoteIconCache.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = inflightLookups.get(key);
  if (existing) return existing;

  const p = fetch(`/api/software/icon?q=${encodeURIComponent(query)}`)
    .then(async (res) => {
      if (!res.ok) return { found: false };
      return (await res.json()) as ResolvedIconPayload;
    })
    .catch(() => ({ found: false }))
    .then((data) => {
      remoteIconCache.set(key, data);
      inflightLookups.delete(key);
      return data;
    });
  inflightLookups.set(key, p);
  return p;
}

interface SoftwareAppIconProps {
  app: SoftwareAppBadge;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
  dark?: boolean;
}

/**
 * Renders the authentic official SVG brand icon (Node.js hexagon, full-color Chrome/Chromium ring,
 * dual-tone Python twin snakes, Postgres/Redis/Docker/Nginx/Vite/esbuild/npm/etc.) or crisp
 * custom vector icons for host hardware & Dhiyami modules — never plain letter codes.
 */
export function SoftwareAppIcon({
  app,
  size = 'sm',
  showLabel = false,
  dark = false,
}: SoftwareAppIconProps) {
  const [resolved, setResolved] = useState<ResolvedIconPayload | null>(() => {
    if (!app.needsLookup || !app.lookupQuery) return null;
    return remoteIconCache.get(app.lookupQuery.toLowerCase()) ?? null;
  });

  useEffect(() => {
    if (!app.needsLookup || !app.lookupQuery) return;
    const key = app.lookupQuery.toLowerCase();
    if (remoteIconCache.has(key)) {
      setResolved(remoteIconCache.get(key) ?? null);
      return;
    }
    let alive = true;
    void fetchSoftwareIcon(app.lookupQuery).then((data) => {
      if (alive && data.found) setResolved(data);
    });
    return () => {
      alive = false;
    };
  }, [app.needsLookup, app.lookupQuery]);

  const effectiveHex = resolved?.found && resolved.hex ? resolved.hex : app.colorHex;
  const effectiveSvgPath = resolved?.found && resolved.svgPath ? resolved.svgPath : app.svgPath;
  const effectiveLabel = resolved?.found && resolved.title ? resolved.title : app.label;

  const boxCls =
    size === 'xs'
      ? 'h-4.5 w-4.5 rounded'
      : size === 'md'
      ? 'h-8 w-8 rounded-lg'
      : 'h-5.5 w-5.5 rounded-md';
  const iconCls =
    size === 'xs' ? 'h-3 w-3' : size === 'md' ? 'h-5 w-5' : 'h-3.5 w-3.5';

  const pythonGradId = `py-grad-${app.id}-${size}`.replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span
        className={`inline-flex shrink-0 items-center justify-center border ${boxCls}`}
        style={{
          backgroundColor: app.multiColor === 'chrome' ? '#ffffff' : `${effectiveHex}1a`,
          borderColor: `${effectiveHex}59`,
        }}
        title={effectiveLabel}
        aria-label={effectiveLabel}
      >
        {app.multiColor === 'chrome' ? (
          <svg viewBox="0 0 24 24" className={iconCls} aria-hidden="true">
            <path d="M12 1.5A10.5 10.5 0 0 1 21.09 6.75H12a5.25 5.25 0 0 0-4.55 2.63L2.91 6.75A10.5 10.5 0 0 1 12 1.5Z" fill="#EA4335" />
            <path d="M21.09 6.75A10.5 10.5 0 0 1 12 22.5l4.55-7.88A5.25 5.25 0 0 0 12 6.75h9.09Z" fill="#FBBC05" />
            <path d="M12 22.5A10.5 10.5 0 0 1 2.91 6.75l4.54 7.87A5.25 5.25 0 0 0 12 17.25c1.1 0 2.13-.34 2.98-.92L12 22.5Z" fill="#34A853" />
            <circle cx="12" cy="12" r="5.1" fill="#FFFFFF" />
            <circle cx="12" cy="12" r="3.9" fill="#4285F4" />
          </svg>
        ) : app.multiColor === 'python' && effectiveSvgPath ? (
          <svg viewBox="0 0 24 24" className={iconCls} aria-hidden="true">
            <defs>
              <linearGradient id={pythonGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#3776AB" />
                <stop offset="50%" stopColor="#3776AB" />
                <stop offset="55%" stopColor="#FFD43B" />
                <stop offset="100%" stopColor="#FFD43B" />
              </linearGradient>
            </defs>
            <path d={effectiveSvgPath} fill={`url(#${pythonGradId})`} />
          </svg>
        ) : effectiveSvgPath ? (
          <svg viewBox="0 0 24 24" className={iconCls} aria-hidden="true">
            <path d={effectiveSvgPath} fill={effectiveHex} />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            className={iconCls}
            fill="none"
            stroke={effectiveHex}
            strokeWidth={2.05}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {(app.strokePaths ?? []).map((d, i) => (
              <path key={i} d={d} />
            ))}
          </svg>
        )}
      </span>
      {showLabel && (
        <span
          className={`truncate text-[10px] font-semibold tracking-tight ${
            dark ? 'text-slate-200' : 'text-slate-700 dark:text-slate-200'
          }`}
        >
          {effectiveLabel}
        </span>
      )}
    </span>
  );
}
