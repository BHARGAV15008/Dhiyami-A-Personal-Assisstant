interface SkeletonLoaderProps {
  /** Number of rows or cards to render while loading. */
  count?: number;
  variant?: 'view' | 'cards' | 'rows';
  label?: string;
}

/**
 * Dimension-locked skeleton placeholders that match final layout heights
 * to prevent cumulative layout shift (CLS) while lazy views or data load.
 */
export function SkeletonLoader({
  count = 3,
  variant = 'view',
  label = 'Loading content',
}: SkeletonLoaderProps) {
  if (variant === 'rows') {
    return (
      <div className="space-y-2.5" aria-busy="true" aria-label={label}>
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="flex h-12 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <div className="space-y-1.5 flex-1">
              <div className="h-3 w-1/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-2.5 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
            <div className="h-6 w-14 shrink-0 animate-pulse rounded-md bg-slate-200 dark:bg-slate-800" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'cards') {
    return (
      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        aria-busy="true"
        aria-label={label}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="h-20 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <div className="h-2.5 w-16 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-3 h-5 w-20 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4" aria-busy="true" aria-label={label}>
      <div className="flex items-center justify-between">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-8 w-28 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-[#10161d]"
          >
            <div className="h-3 w-24 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-3 h-6 w-16 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-4 h-2.5 w-3/4 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        ))}
      </div>
      <div className="h-44 animate-pulse rounded-xl border border-slate-200/80 bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900/50" />
    </div>
  );
}
